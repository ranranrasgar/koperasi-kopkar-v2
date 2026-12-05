import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';
import {
    ajukanPencairanSukarela,
    cairkanPencairanSukarela,
    putuskanPencairanSukarela,
    ringkasSukarelaAnggota,
} from '../src/anggota/pencairan-sukarela.ts';
import { bacaTemplat, bersihkanTemplat, BIDANG_TEMPLAT, isiTemplat } from '../src/anggota/templat-notif.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test.after(() => pool.end());

test('pencairan sukarela online: aturan min/maks, saldo tersedia, setujui -> cair otomatis SMPK & jurnal, tolak', async () => {
    await inTx(async (db) => {
        // Cari anggota aktif yang punya saldo sukarela >= 500.000 dan nomor rekening.
        const a = (await db.query<{ id: string; kode_agt: string; saldo: string }>(
            `SELECT a.id, a.kode_agt, SUM(s.rp_setoran - s.rp_pengambilan)::text AS saldo
               FROM anggota a
               JOIN simpanan s ON s.anggota_id = a.id
               JOIN jenis_simpanan j ON j.id = s.jenis_simpanan_id AND j.kode_simpanan = '03'
              WHERE a.aktif = true AND COALESCE(NULLIF(trim(a.bank_no_rek), ''), '') <> ''
              GROUP BY a.id, a.kode_agt
             HAVING SUM(s.rp_setoran - s.rp_pengambilan) >= 500000
              ORDER BY a.id LIMIT 1`)).rows[0];
        assert.ok(a, 'perlu minimal 1 anggota aktif bersaldo sukarela >= 500.000 dan punya rekening');
        const anggotaId = Number(a.id);
        const kasId = (await db.query<{ id: string }>("SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'")).rows[0].id;

        // Atur min 100.000 dan maks 300.000 di master jenis_simpanan (03).
        await db.query("UPDATE jenis_simpanan SET min_pencairan = 100000, maks_pencairan = 300000 WHERE kode_simpanan = '03'");

        const r1 = await ajukanPencairanSukarela(db, anggotaId, { jumlah: 50000 });
        assert.equal(r1.ok, false);
        assert.match(r1.error, /Minimal pencairan/);

        const r2 = await ajukanPencairanSukarela(db, anggotaId, { jumlah: 400000 });
        assert.equal(r2.ok, false);
        assert.match(r2.error, /Maksimal pencairan/);

        // Pengajuan sah 200.000
        const r3 = await ajukanPencairanSukarela(db, anggotaId, { jumlah: 200000, keterangan: 'Kebutuhan mendadak' });
        assert.equal(r3.ok, true);
        const info = await ringkasSukarelaAnggota(db, anggotaId);
        assert.equal(info.sedangDiajukan, 200000);
        assert.equal(info.tersedia, info.saldo - 200000);

        // Admin setujui -> siap_cair
        const kep = await putuskanPencairanSukarela(db, r3.id, { setuju: true, opr: 'admin-uji' });
        assert.equal(kep.status, 'siap_cair');

        // Admin cairkan -> otomatis buat SMPK + jurnal seimbang
        const cair = await cairkanPencairanSukarela(db, r3.id, { tanggal: '2026-12-05', kasPerkiraanId: kasId, opr: 'admin-uji' });
        assert.match(cair.noBukti, /^SMPK-2612-\d+$/);

        const jr = (await db.query<{ d: string; k: string; n: number }>(
            'SELECT SUM(debit_jurnalumum)::text d, SUM(kredit_jurnalumum)::text k, COUNT(*)::int n FROM jurnal_umum WHERE nomor_bukti = $1',
            [cair.noBukti])).rows[0];
        assert.equal(jr.n, 2);
        assert.equal(Number(jr.d), 200000);
        assert.equal(Number(jr.k), 200000);

        // Pengajuan kedua ditolak dengan alasan
        const r4 = await ajukanPencairanSukarela(db, anggotaId, { jumlah: 150000 });
        assert.equal(r4.ok, true);
        const tolak = await putuskanPencairanSukarela(db, r4.id, { setuju: false, alasanTolak: 'Kuota harian penuh', opr: 'admin-uji' });
        assert.equal(tolak.status, 'ditolak');
        assert.equal(tolak.alasanTolak, 'Kuota harian penuh');
    });
});

test('templat notifikasi pencairan sukarela tersedia dan tervalidasi', async () => {
    const t = await bacaTemplat(pool);
    assert.ok(t['pencairan_sukarela_disetujui.judul']);
    assert.ok(t['pencairan_sukarela_ditolak.isi']);
    assert.ok(t['pencairan_sukarela_cair.isi']);
    const b = BIDANG_TEMPLAT.find((x) => x.kunci === 'pencairan_sukarela_cair.isi')!;
    const cleaned = bersihkanTemplat(b, 'Dana {jumlah} sudah cair ke {rekening} tgl {tanggal} ({no_bukti}).');
    assert.equal(
        isiTemplat(cleaned, { jumlah: 'Rp 200.000', rekening: 'OCBC 123', tanggal: '5 Des 2026', no_bukti: 'SMPK-2612-1' }),
        'Dana Rp 200.000 sudah cair ke OCBC 123 tgl 5 Des 2026 (SMPK-2612-1).',
    );
});
