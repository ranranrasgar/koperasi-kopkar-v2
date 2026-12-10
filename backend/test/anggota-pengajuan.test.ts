import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';
import { ajukanPinjaman, jenisBelumLunas, jenisKreditUntuk, pengajuanSaya, type IsianPengajuan } from '../src/anggota/pengajuan.ts';
import { estimasiAngsuran } from '../src/anggota/pengajuan-hitung.ts';
import { sqlLunasTunai, sqlSisaTagihan } from '../src/pinjaman-sisa.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test.after(() => pool.end());

const HARI = '2026-10-23';
const isian = (x: Partial<IsianPengajuan> = {}): IsianPengajuan =>
    ({ kodeKredit: 'C07', lama: 5, besar: 1_000_000, tglRealisasi: HARI, keterangan: 'uji', ...x });

/** Anggota aktif non staff / staff tanpa pengajuan menunggu, dengan plafon. */
const ambil = async (db: Db, staff: boolean) => Number((await db.query(
    `SELECT a.id FROM anggota a WHERE a.aktif AND trim(a.status_staff) ${staff ? "= 'Staff'" : "<> 'Staff'"} AND a.rp_grade > 0
       AND NOT EXISTS (SELECT 1 FROM pengajuan_pinjaman p WHERE p.anggota_id = a.id AND p.status = 'P') ORDER BY a.id LIMIT 1`)).rows[0].id);

test('estimasi angsuran = jadwal mesin posting (pinjaman CR-0826-22883: 5 juta, 5 kali, jasa 2%, adm 1%)', () => {
    const e = estimasiAngsuran({ persenBunga: '2.000000', perAngsuran: true, persenAdm: '1.000000', persenProvisi: '0' }, 5_000_000, 5)!;
    assert.deepEqual(e, { pokok: 1_000_000, jasa: 100_000, biaya: 50_000, pertama: 1_150_000, berikutnya: 1_100_000, totalJasa: 500_000 });
    assert.equal(estimasiAngsuran({ persenBunga: '2', perAngsuran: true, persenAdm: '0', persenProvisi: '0' }, 0, 5), null);
});

test('jenis kredit: non staff hanya produk non staff, staff hanya produk staff', async () => {
    await inTx(async (db) => {
        const non = await jenisKreditUntuk(db, await ambil(db, false)), st = await jenisKreditUntuk(db, await ambil(db, true));
        assert.ok(non.length > 0 && non.every((j) => !j.kunciStaff));
        assert.ok(st.length > 0 && st.every((j) => j.kunciStaff));
    });
});

test('pengajuan: aturan dicek di server, persen dari jenis kredit', async () => {
    await inTx(async (db) => {
        const id = await ambil(db, false);
        const grade = Number((await db.query('SELECT rp_grade FROM anggota WHERE id = $1', [id])).rows[0].rp_grade);
        const tolak = async (x: Partial<IsianPengajuan>, pesan: RegExp) => {
            const r = await ajukanPinjaman(db, id, isian(x), HARI);
            assert.equal(r.ok, false, JSON.stringify(x));
            if (!r.ok) assert.match(r.error, pesan);
        };
        await tolak({ kodeKredit: 'C08' }, /hanya untuk staff/);
        await tolak({ kodeKredit: 'TIDAK-ADA' }, /Pilih jenis/);
        await tolak({ kodeKredit: 'C01', besar: grade + 1, lama: 12 }, /melebihi grade/);
        await tolak({ lama: 0 }, /Lama pinjaman harus/);
        await tolak({ lama: 6 }, /tidak boleh lebih dari 5 bulan/);
        await tolak({ besar: 0 }, /Besar pinjaman harus/);
        await tolak({ besar: 1.5 }, /Besar pinjaman harus/);
        await tolak({ tglRealisasi: '2026-10-22' }, /sebelum hari ini/);
        await tolak({ tglRealisasi: '2026-02-30' }, /tidak sah/);
        await tolak({ tglRealisasi: '2027-12-01' }, /satu tahun/);
        await tolak({ keterangan: 'x'.repeat(101) }, /100 karakter/);

        const ok = await ajukanPinjaman(db, id, isian({ keterangan: '  renovasi   rumah ' }), HARI);
        assert.equal(ok.ok, true);
        const row = (await db.query(`SELECT pp.*, jk.bunga_kredit, jk.persen_adm jk_adm FROM pengajuan_pinjaman pp
            JOIN jenis_kredit jk ON jk.id = pp.jenis_kredit_id WHERE pp.id = $1`, [ok.ok && ok.id])).rows[0];
        assert.equal(row.status, 'P');
        assert.equal(row.anggota_id, String(id));
        assert.equal(row.kd_kredit, 'C07');
        assert.equal(row.persen_bunga, row.bunga_kredit);
        assert.equal(row.persen_adm, row.jk_adm);
        assert.equal(row.keterangan, 'renovasi rumah');
        assert.equal(row.rp_pinjaman_pokok, '1000000.0000');
        assert.ok(Number(row.id) > 17327, 'id dari sequence identity, di atas id lama');

        await tolak({}, /masih menunggu keputusan/);
        assert.equal((await pengajuanSaya(db, id))[0].status, 'P');
    });
});

test('kunci sisa: pinjaman KOPERASI lunas bila pokok + jasa kontrak terbayar; sisa receh tidak mengunci', async () => {
    await inTx(async (db) => {
        // Pinjaman KOPERASI yang sudah lunas menurut aturan baru (sisa tagihan receh); jenisnya dijadikan kunci_jika_sisa di transaksi ini.
        const p = (await db.query(`SELECT pt.id, pt.anggota_id, pt.jenis_kredit_id, jk.kode_kredit
            FROM pinjaman_tunai pt JOIN jenis_kredit jk ON jk.id = pt.jenis_kredit_id AND jk.group_pinjaman = 'KOPERASI'
            JOIN anggota a ON a.id = pt.anggota_id
           WHERE a.aktif AND jk.hide = false AND jk.kunci_hanya_untuk_staff = CASE WHEN trim(a.status_staff) = 'Staff' THEN 1 ELSE 0 END
             AND jk.kunci_jika_melebihi_grade = 0 AND pt.jml_cicilan = pt.lama_angsuran AND ${sqlLunasTunai('pt')}
             AND ${sqlSisaTagihan('pt')} BETWEEN -100 AND 100
             AND NOT EXISTS (SELECT 1 FROM pinjaman_penutupan tp WHERE tp.pinjaman_tunai_id = pt.id)
             AND NOT EXISTS (SELECT 1 FROM pinjaman_tunai p2 WHERE p2.anggota_id = pt.anggota_id AND p2.jenis_kredit_id = pt.jenis_kredit_id
                              AND p2.id <> pt.id AND NOT ${sqlLunasTunai('p2')})
          LIMIT 1`)).rows[0];
        assert.ok(p, 'ada pinjaman KOPERASI lunas');
        await db.query('UPDATE jenis_kredit SET kunci_jika_sisa = 1 WHERE id = $1', [p.jenis_kredit_id]);
        await db.query("DELETE FROM pengajuan_pinjaman WHERE anggota_id = $1 AND status = 'P'", [p.anggota_id]);
        const anggota = Number(p.anggota_id);
        const x = isian({ kodeKredit: p.kode_kredit, lama: 1 });

        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), false, 'lunas: tidak ditandai di form');
        assert.equal((await ajukanPinjaman(db, anggota, x, HARI)).ok, true, 'lunas tidak mengunci');
        // Disetujui tetapi belum dicairkan juga mengunci; setelah dicairkan/dibatalkan (menunggu_cair false) terbuka lagi.
        await db.query("UPDATE pengajuan_pinjaman SET status = 'Y', menunggu_cair = true WHERE anggota_id = $1 AND status = 'P'", [anggota]);
        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), true, 'disetujui belum cair: ditandai');
        const tunggu = await ajukanPinjaman(db, anggota, x, HARI);
        assert.equal(tunggu.ok, false, 'disetujui belum cair: ditolak');
        if (!tunggu.ok) assert.match(tunggu.error, /menunggu pencairan/);
        await db.query('UPDATE pengajuan_pinjaman SET menunggu_cair = false WHERE anggota_id = $1 AND menunggu_cair', [anggota]);
        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), false, 'sudah cair: terbuka');
        await db.query("DELETE FROM pengajuan_pinjaman WHERE anggota_id = $1 AND status = 'P'", [anggota]);

        // Jasa kontrak kurang dibayar Rp 1 jt walau cicilan penuh: belum lunas, mengunci (keputusan pengguna 16 November 2026).
        await db.query(`UPDATE pinjaman_tunai_rincian SET debit_bunga = debit_bunga - 1000000 WHERE id = (
            SELECT id FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND angsuran_ke > 0 ORDER BY id DESC LIMIT 1)`, [p.id]);
        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), true, 'sisa jasa: ditandai di form');
        const r = await ajukanPinjaman(db, anggota, x, HARI);
        assert.equal(r.ok, false);
        if (!r.ok) assert.match(r.error, /Selesaikan dulu tagihan/);
        // Ditutup lewat Tutup Pinjaman: lunas lagi.
        await db.query(`INSERT INTO pinjaman_penutupan (pinjaman_tunai_id, no_pinjaman, cicilan_sebelum, sisa_buku, alasan, oleh)
            SELECT id, no_pinjaman, jml_cicilan, 0, 'uji', 'uji' FROM pinjaman_tunai WHERE id = $1`, [p.id]);
        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), false, 'ditutup: tidak ditandai');
    });
});

test('kunci sisa pinjaman bank: aturan lama, cicilan penuh lunas walau saldo buku tersisa', async () => {
    await inTx(async (db) => {
        const p = (await db.query(`SELECT pt.id, pt.anggota_id, pt.jenis_kredit_id FROM pinjaman_tunai pt
            JOIN jenis_kredit jk ON jk.id = pt.jenis_kredit_id AND jk.group_pinjaman = 'BANK / PIHAK LAIN'
           WHERE pt.jml_cicilan >= pt.lama_angsuran
             AND (SELECT SUM(kredit_pokok - debit_pokok) FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = pt.id) > 100000
             AND NOT EXISTS (SELECT 1 FROM pinjaman_penutupan tp WHERE tp.pinjaman_tunai_id = pt.id)
             AND NOT EXISTS (SELECT 1 FROM pinjaman_tunai p2 WHERE p2.anggota_id = pt.anggota_id AND p2.jenis_kredit_id = pt.jenis_kredit_id
                              AND p2.id <> pt.id AND NOT ${sqlLunasTunai('p2')})
          LIMIT 1`)).rows[0];
        assert.ok(p, 'ada pinjaman bank cicilan penuh bersaldo buku');
        const anggota = Number(p.anggota_id);
        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), false, 'cicilan penuh: tidak ditandai');
        await db.query('UPDATE pinjaman_tunai SET jml_cicilan = 0 WHERE id = $1', [p.id]);
        assert.equal((await jenisBelumLunas(db, anggota)).has(String(p.jenis_kredit_id)), true, 'sisa pokok besar: ditandai');
    });
});

test('estimasi angsuran anuitas (MJS Sejahtera: 50jt, 24 bln, 1%/bln, adm 1%)', () => {
    const e = estimasiAngsuran({ persenBunga: '1.000000', perAngsuran: false, anuitas: true, persenAdm: '1.000000', persenProvisi: '0' }, 50_000_000, 24)!;
    assert.equal(e.anuitas, true);
    assert.equal(e.berikutnya, 2_353_674);
    assert.equal(e.pertama, 2_353_674);
    assert.equal(e.biaya, 500_000);
    assert.equal(e.jasa, 500_000);
    assert.equal(e.pokok, 1_853_674);
});

test('pengajuan beragunan (ANUITAS + pakai_agunan) validasi data agunan dan simpan ke pinjaman_agunan', async () => {
    await inTx(async (db) => {
        const id = await ambil(db, false);
        await db.query(
            `INSERT INTO jenis_kredit (kode_kredit, nama_kredit, group_pinjaman, jenis_pinjaman, bunga_per, bunga_kredit,
                persen_adm, persen_provisi, mak_cicilan, jatuh_tempo, hide, kunci_hanya_untuk_staff, kunci_jika_melebihi_grade,
                kunci_jika_sisa, hitung_shu, maks_plafond, min_plafond, pakai_agunan, type_angsuran)
             VALUES ('UJI_MJS', 'Uji MJS Sejahtera', 'KOPERASI', 'Pinjaman Uang', 'ANUITAS', 1, 1, 0, 60, 10, false, 0, 0, 1, 1, 100000000, 50000000, true, 'BULANAN')`,
        );

        const gagalKosong = await ajukanPinjaman(db, id, {
            kodeKredit: 'UJI_MJS', lama: 24, besar: 50_000_000, tglRealisasi: HARI, keterangan: 'uji agunan',
        }, HARI);
        assert.equal(gagalKosong.ok, false);
        if (!gagalKosong.ok) assert.match(gagalKosong.error, /penghasilan dan agunan/);

        const ok = await ajukanPinjaman(db, id, {
            kodeKredit: 'UJI_MJS', lama: 24, besar: 50_000_000, tglRealisasi: HARI, keterangan: 'renovasi rumah',
            agunan: {
                tujuan: 'renovasi',
                rencanaPenggunaan: 'Renovasi atap',
                penghasilanBersih: 10_000_000,
                kewajibanLain: 500_000,
                jenisSertifikat: 'SHM',
                noSertifikat: 'SHM-00991',
                atasNama: 'Anggota Uji',
                hubunganPemilik: 'anggota',
                alamatAgunan: 'Jl. Melati No. 10',
                nilaiPasarEstimasi: 150_000_000,
            },
        }, HARI);
        assert.equal(ok.ok, true);
        if (ok.ok) {
            const ag = (await db.query('SELECT * FROM pinjaman_agunan WHERE pengajuan_id = $1', [ok.id])).rows[0];
            assert.ok(ag, 'baris pinjaman_agunan terbentuk');
            assert.equal(ag.tahap, 'verifikasi');
            assert.equal(ag.jenis_sertifikat, 'SHM');
            assert.equal(Number(ag.nilai_maks_ltv), 90_000_000);
            assert.equal(Number(ag.dsr_persen), 28.54);
        }
    });
});
