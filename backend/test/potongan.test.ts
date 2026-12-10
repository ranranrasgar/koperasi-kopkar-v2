import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';
import { bayarAngsuran, cairkanPinjaman } from '../src/posting/pinjaman.ts';
import { generatePotongan, peringatanPotongan, postingPotongan } from '../src/posting/potongan.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test.after(() => pool.end());

test('peringatanPotongan mendeteksi bank habis tenor bersaldo dan pinjaman sudah dibayar di bulan sama; postingPotongan melewatinya', async () => {
    const a = (await pool.query('SELECT id, kode_agt FROM anggota WHERE aktif AND rp_grade >= 2000000 ORDER BY id LIMIT 1')).rows[0];
    await inTx(async (db) => {
        const kas = (await db.query("SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'")).rows[0].id;
        // 1. Pinjaman bank penuh tenor (lama = 2, cicilan = 2) tetapi saldo pokok masih tersisa Rp 400.000
        const bank = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C22', tglPinjaman: '2031-09-10', pokok: 1000000, lama: 2, kasPerkiraanId: kas, opr: 'uji' });
        await bayarAngsuran(db, { noPinjaman: bank.noPinjaman, tanggal: '2031-10-10', kasPerkiraanId: kas, opr: 'uji', override: { pokok: 300000, jasa: 10000 } });
        await bayarAngsuran(db, { noPinjaman: bank.noPinjaman, tanggal: '2031-10-10', kasPerkiraanId: kas, opr: 'uji', override: { pokok: 300000, jasa: 10000 } });

        // 2. Pinjaman koperasi masuk draf potongan 2031-11, lalu dibayar manual sebelum posting potongan.
        const kop = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2031-10-10', pokok: 1000000, lama: 6, kasPerkiraanId: kas, opr: 'uji' });
        await generatePotongan(db, '2031-11', 'uji');
        const pgId = (await db.query<{ id: string }>("SELECT id FROM potongan_gaji WHERE periode = '2031-11'")).rows[0].id;
        // Sisakan hanya anggota uji dan pinjaman kop agar posting terisolasi dan cepat.
        await db.query('DELETE FROM potongan_gaji_pinjaman WHERE potongan_gaji_id = $1 AND no_pinjaman <> $2', [pgId, kop.noPinjaman]);
        await db.query('DELETE FROM potongan_gaji_anggota WHERE potongan_gaji_id = $1 AND anggota_id <> $2', [pgId, a.id]);

        await bayarAngsuran(db, { noPinjaman: kop.noPinjaman, tanggal: '2031-11-05', kasPerkiraanId: kas, opr: 'uji' });

        const w = await peringatanPotongan(db, '2031-11');
        assert.ok(w.bankHabisBersaldo.some((b) => b.noPinjaman === bank.noPinjaman && b.sisa === 400000), 'bank habis tenor bersaldo harus terdeteksi');
        assert.ok(w.sudahBayarBulanIni.some((s) => s.noPinjaman === kop.noPinjaman && s.angsuranKe === 1), 'angsuran sudah dibayar di bulan sama harus terdeteksi');

        const hasil = await postingPotongan(db, { periode: '2031-11', tanggal: '2031-11-28', kasPerkiraanId: kas, opr: 'uji', bagian: ['koperasi'] });
        assert.equal(hasil.dilewati?.some((d) => d.noPinjaman === kop.noPinjaman && d.angsuranKe === 1 && d.cicilanSekarang === 1), true);
        assert.equal((await db.query('SELECT no_bukti FROM potongan_gaji_pinjaman WHERE potongan_gaji_id = $1 AND no_pinjaman = $2', [pgId, kop.noPinjaman])).rows[0].no_bukti, null);

        // Pinjaman kedua belum dibayar manual -> diposting potongan dengan sumber_proses 'sistem_potongan', sementara pencairan & angsuran manual -> 'manual'.
        const kop2 = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2031-10-15', pokok: 1000000, lama: 6, kasPerkiraanId: kas, opr: 'uji' });
        assert.equal((await db.query('SELECT sumber_proses FROM pinjaman_tunai WHERE no_pinjaman = $1', [kop2.noPinjaman])).rows[0].sumber_proses, 'manual');
        const kop2Id = (await db.query('SELECT id FROM pinjaman_tunai WHERE no_pinjaman = $1', [kop2.noPinjaman])).rows[0].id;
        await db.query(`INSERT INTO potongan_gaji_pinjaman (potongan_gaji_id, anggota_id, jenis, pinjaman_id, no_pinjaman, grup, angsuran_ke, pokok, jasa)
                        VALUES ($1, $2, 'tunai', $3, $4, 'KOPERASI', 1, 166667, 10000)`, [pgId, a.id, kop2Id, kop2.noPinjaman]);
        await db.query("DELETE FROM potongan_gaji_posting WHERE potongan_gaji_id = $1 AND bagian = 'koperasi'", [pgId]);
        await db.query("UPDATE potongan_gaji SET status = 'draf' WHERE id = $1", [pgId]);
        await postingPotongan(db, { periode: '2031-11', tanggal: '2031-11-28', kasPerkiraanId: kas, opr: 'uji', bagian: ['koperasi'] });
        const buktiPot = (await db.query('SELECT no_bukti FROM potongan_gaji_pinjaman WHERE potongan_gaji_id = $1 AND no_pinjaman = $2', [pgId, kop2.noPinjaman])).rows[0].no_bukti;
        assert.ok(buktiPot);
        assert.equal((await db.query('SELECT sumber_proses FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [buktiPot])).rows[0].sumber_proses, 'sistem_potongan');
        assert.equal((await db.query('SELECT DISTINCT sumber_proses FROM jurnal_umum WHERE nomor_bukti = $1', [buktiPot])).rows[0].sumber_proses, 'sistem_potongan');
    });
});
