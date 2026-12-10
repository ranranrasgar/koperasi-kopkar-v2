import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';
import { toUnits } from '../src/posting/money.ts';
import { barisJurnalAngsuran, cairkanPinjaman, bayarAngsuran, rencanaAngsuran } from '../src/posting/pinjaman.ts';
import { lunasiDipercepat, ubahStatusRoya } from '../src/posting/pelunasan-dipercepat.ts';
import { batalPinjaman } from '../src/posting/koreksi.ts';
import { sqlLunasTunai } from '../src/pinjaman-sisa.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test.after(() => pool.end());

test('paritas: jurnal angsuran dari nilai rincian = jurnal produksi', async () => {
    const rows = (await pool.query(`SELECT r.no_bukti, r.debit_pokok, r.debit_bunga, r.rp_adm, r.rp_provisi, kp.kode_perkiraan kas,
            k1.kode_perkiraan kredit, k2.kode_perkiraan jasa, k3.kode_perkiraan adm, k4.kode_perkiraan provisi
        FROM pinjaman_tunai_rincian r
        JOIN pinjaman_tunai p ON p.id = r.pinjaman_tunai_id JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id
        JOIN perkiraan kp ON kp.id = r.kas_perkiraan_id
        JOIN perkiraan k1 ON k1.id = jk.coa_kredit_id JOIN perkiraan k2 ON k2.id = jk.coa_jasa_id
        JOIN perkiraan k3 ON k3.id = jk.coa_adm_id JOIN perkiraan k4 ON k4.id = jk.coa_provisi_id
        WHERE r.no_bukti LIKE 'ANGS-CR-%' AND r.tanggal_angsuran >= '2026-04-01' ORDER BY r.id DESC LIMIT 300`)).rows;
    let cocok = 0; const selisih: string[] = [];
    for (const r of rows) {
        const lines = barisJurnalAngsuran({ pokok: toUnits(r.debit_pokok), jasa: toUnits(r.debit_bunga), adm: toUnits(r.rp_adm), provisi: toUnits(r.rp_provisi) },
            { kas: r.kas, kredit: r.kredit, jasa: r.jasa, adm: r.adm, provisi: r.provisi });
        const mesin = lines.filter((l) => Number(l.debit ?? 0) + Number(l.kredit ?? 0) !== 0).map((l) => `${l.kodePerkiraan}:${Number(l.debit ?? 0)}/${Number(l.kredit ?? 0)}`).sort();
        const prod = (await pool.query(`SELECT kode_perkiraan k, debit_jurnalumum d, kredit_jurnalumum c FROM jurnal_umum WHERE nomor_bukti = $1`, [r.no_bukti])).rows
            .map((j) => `${j.k}:${Number(j.d)}/${Number(j.c)}`).sort();
        if (JSON.stringify(mesin) === JSON.stringify(prod)) cocok++; else selisih.push(`${r.no_bukti}\n    mesin ${mesin}\n    prod  ${prod}`);
    }
    console.log(`jurnal angsuran cocok ${cocok} dari ${rows.length}`);
    for (const s of selisih.slice(0, 5)) console.log('  ', s);
    assert.ok(cocok / rows.length > 0.97, `${selisih.length} selisih`);
});

test('alur penuh: cairkan lalu bayar semua angsuran; saldo nol dan jurnal seimbang', async () => {
    const a = (await pool.query(`SELECT kode_agt FROM anggota WHERE rp_grade >= 1000000 ORDER BY id LIMIT 1`)).rows[0]; // jenis C01 mengunci grade: anggota harus berplafon cukup
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        const c = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2026-10-22', pokok: 1000000, lama: 6, kasPerkiraanId: kas, opr: 'uji' });
        assert.match(c.noPinjaman, /^CR-1026-\d+$/);
        assert.equal(c.jasaTotal, '90000.0000');
        assert.equal(c.jadwal.length, 6);
        assert.equal(c.jadwal[0].tanggal, '2026-11-10');
        let total = 0n;
        for (let ke = 1; ke <= 6; ke++) {
            const r = await bayarAngsuran(db, { noPinjaman: c.noPinjaman, tanggal: '2026-11-10', kasPerkiraanId: kas, opr: 'uji' });
            assert.equal(r.ke, ke);
            assert.equal(r.adm, ke === 1 ? '10000.0000' : '0.0000');
            total += toUnits(r.pokok);
            assert.equal(r.lunas, ke === 6);
        }
        assert.equal(total, toUnits(1000000)); // angsuran terakhir menyerap sisa: pokok pas
        const s = (await db.query(`SELECT SUM(kredit_pokok-debit_pokok) p, SUM(kredit_bunga-debit_bunga) b FROM pinjaman_tunai_rincian WHERE no_pinjaman=$1`, [c.noPinjaman])).rows[0];
        assert.equal(Number(s.p), 0); assert.equal(Number(s.b), 0);
        const j = (await db.query(`SELECT SUM(debit_jurnalumum) d, SUM(kredit_jurnalumum) k FROM jurnal_umum WHERE nomor_bukti = $1 OR nomor_bukti LIKE 'ANGS-CR-1126-%'`, [c.noPinjaman])).rows[0];
        assert.equal(j.d, j.k);
        const tagih = (await db.query(`SELECT COUNT(*) FILTER (WHERE tgl_bayar IS NOT NULL) n FROM pinjaman_tunai_rincian_tagih WHERE no_pinjaman=$1`, [c.noPinjaman])).rows[0];
        assert.equal(Number(tagih.n), 6);
        await db.query('SAVEPOINT x');
        await assert.rejects(bayarAngsuran(db, { noPinjaman: c.noPinjaman, tanggal: '2026-11-10', kasPerkiraanId: kas, opr: 'uji' }), /sudah lunas/);
        await db.query('ROLLBACK TO x');
    });
});

test('pinjaman bank: jasa di bawah jadwal dari kasir wajib beralasan; potongan gaji (bukan kasir) tidak', async () => {
    const a = (await pool.query(`SELECT kode_agt FROM anggota WHERE rp_grade >= 1000000 ORDER BY id LIMIT 1`)).rows[0];
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        // C22 = MOTOR FIF (BANK / PIHAK LAIN), aturan lama.
        const c = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C22', tglPinjaman: '2026-10-22', pokok: 1000000, lama: 6, kasPerkiraanId: kas, opr: 'uji' });
        const dasar = { noPinjaman: c.noPinjaman, tanggal: '2026-11-10', kasPerkiraanId: kas, opr: 'uji' };
        // Kasir mengisi jasa 0 tanpa alasan: ditolak, tidak ada yang tersimpan.
        await db.query('SAVEPOINT x');
        await assert.rejects(bayarAngsuran(db, { ...dasar, dariKasir: true, override: { jasa: 0 } }), /isi alasan jasa tidak ditagih/);
        await db.query('ROLLBACK TO x');
        await assert.rejects(bayarAngsuran(db, { ...dasar, dariKasir: true, alasanJasa: 'pendek', override: { jasa: 0 } }), /minimal 10/);
        await db.query('ROLLBACK TO x');
        // Dengan alasan: tersimpan, alasan masuk keterangan angsuran.
        const r = await bayarAngsuran(db, { ...dasar, dariKasir: true, alasanJasa: '  pelunasan   dipercepat, jasa dibebaskan ', override: { jasa: 0 } });
        assert.equal(r.jasa, '0.0000');
        const d = (await db.query('SELECT deskripsi FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [r.noBukti])).rows[0].deskripsi;
        assert.equal(d, 'Setoran ke 1 (jasa tidak ditagih: pelunasan dipercepat, jasa dibebaskan)');
        // Jasa sesuai jadwal dari kasir: tanpa alasan, keterangan biasa.
        const r2 = await bayarAngsuran(db, { ...dasar, dariKasir: true });
        assert.equal((await db.query('SELECT deskripsi FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [r2.noBukti])).rows[0].deskripsi, 'Setoran ke 2');
        // Bukan dari kasir (Potongan Gaji memakai nominal jadwal tagih): tidak diperiksa.
        const r3 = await bayarAngsuran(db, { ...dasar, override: { jasa: 0 } });
        assert.equal((await db.query('SELECT deskripsi FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [r3.noBukti])).rows[0].deskripsi, 'Setoran ke 3');
        // Angsuran terakhir bank tidak wajib melunasi jasa; lunas mengikuti cicilan penuh.
        for (let k = 4; k < 6; k++) await bayarAngsuran(db, dasar);
        const akhir = await bayarAngsuran(db, { ...dasar, override: { jasa: 0 } });
        assert.equal(akhir.lunas, true);
        await assert.rejects(bayarAngsuran(db, dasar), /sudah lunas/);
    });
});

test('pinjaman KOPERASI: jasa kurang tetap tertagih, angsuran terakhir wajib melunasi pokok + jasa kontrak', async () => {
    const a = (await pool.query(`SELECT kode_agt FROM anggota WHERE rp_grade >= 1000000 ORDER BY id LIMIT 1`)).rows[0];
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        // C01 1,5% per angsuran: pokok 900.000, jasa 13.500 x 3 = 40.500.
        const c = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2026-10-22', pokok: 900000, lama: 3, kasPerkiraanId: kas, opr: 'uji' });
        const dasar = { noPinjaman: c.noPinjaman, tanggal: '2026-11-10', kasPerkiraanId: kas, opr: 'uji' };
        // Angsuran 1: jasa 0 tanpa alasan diterima, ditandai, dan sisa jasa tetap tertagih.
        const r1 = await bayarAngsuran(db, { ...dasar, dariKasir: true, override: { jasa: 0 } });
        assert.equal(r1.sisaJasa, '40500.0000');
        assert.equal((await db.query('SELECT deskripsi FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [r1.noBukti])).rows[0].deskripsi,
            'Setoran ke 1 (jasa kurang, tetap tertagih)');
        // Angsuran 2: pokok dan jasa diubah bebas (pokok kecil, jasa besar).
        const r2 = await bayarAngsuran(db, { ...dasar, dariKasir: true, pokokManual: true, override: { pokok: 100000, jasa: 30000 } });
        assert.equal(r2.lunas, false);
        assert.deepEqual([r2.sisaPokok, r2.sisaJasa], ['500000.0000', '10500.0000']);
        // Angsuran 3 (terakhir): bawaannya pas sisa pokok + sisa jasa; kurang dari itu ditolak.
        const rencana = await rencanaAngsuran(db, c.noPinjaman);
        assert.deepEqual(rencana && [rencana.ke, rencana.pokok, rencana.jasa, rencana.akhir], [3, '500000.0000', '10500.0000', true]);
        await db.query('SAVEPOINT x');
        await assert.rejects(bayarAngsuran(db, { ...dasar, dariKasir: true, override: { jasa: 0 } }), /angsuran terakhir: pokok \+ jasa harus melunasi sisa tagihan Rp 510\.500/);
        await db.query('ROLLBACK TO x');
        // Pembagian pokok/jasa boleh lain asal totalnya pas.
        const r3 = await bayarAngsuran(db, { ...dasar, dariKasir: true, pokokManual: true, override: { pokok: 500000, jasa: 10500 } });
        assert.equal(r3.lunas, true);
        assert.equal(await rencanaAngsuran(db, c.noPinjaman), null);
        await assert.rejects(bayarAngsuran(db, dasar), /sudah lunas/);
        const total = (await db.query('SELECT SUM(debit_pokok + debit_bunga)::float t FROM pinjaman_tunai_rincian WHERE no_pinjaman = $1', [c.noPinjaman])).rows[0].t;
        assert.equal(total, 940500, 'total bayar = pokok + jasa kontrak');
        const lunas = (await db.query(`SELECT ${sqlLunasTunai('p')} l FROM pinjaman_tunai p WHERE p.no_pinjaman = $1`, [c.noPinjaman])).rows[0].l;
        assert.equal(lunas, true, 'Daftar Pinjaman: lunas');
    });
});

test('pinjaman KOPERASI lama: cicilan penuh tetapi jasa kurang = belum lunas, terima satu pelunasan sisa', async () => {
    const a = (await pool.query(`SELECT kode_agt FROM anggota WHERE rp_grade >= 1000000 ORDER BY id LIMIT 1`)).rows[0];
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        const c = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2026-10-22', pokok: 900000, lama: 3, kasPerkiraanId: kas, opr: 'uji' });
        const dasar = { noPinjaman: c.noPinjaman, tanggal: '2026-11-10', kasPerkiraanId: kas, opr: 'uji' };
        for (let k = 0; k < 2; k++) await bayarAngsuran(db, dasar);
        // Data desktop: angsuran terakhir tercatat dengan jasa 0 dan cicilan penuh.
        await bayarAngsuran(db, { ...dasar, override: { jasa: 13500 } });
        await db.query(`UPDATE pinjaman_tunai_rincian SET debit_bunga = 0 WHERE no_pinjaman = $1 AND angsuran_ke = 3`, [c.noPinjaman]);
        const lunas = async () => (await db.query(`SELECT ${sqlLunasTunai('p')} l FROM pinjaman_tunai p WHERE p.no_pinjaman = $1`, [c.noPinjaman])).rows[0].l;
        assert.equal(await lunas(), false, 'jasa kurang Rp 13.500: belum lunas');
        const rencana = await rencanaAngsuran(db, c.noPinjaman);
        assert.deepEqual(rencana && [rencana.ke, rencana.pokok, rencana.jasa], [4, '0.0000', '13500.0000']);
        const r = await bayarAngsuran(db, { ...dasar, dariKasir: true });
        assert.equal(r.lunas, true);
        assert.match((await db.query('SELECT deskripsi FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [r.noBukti])).rows[0].deskripsi, /^Pelunasan sisa ke 4/);
        assert.equal(await lunas(), true);
        assert.equal((await db.query('SELECT sisa_cicilan FROM pinjaman_tunai WHERE no_pinjaman = $1', [c.noPinjaman])).rows[0].sisa_cicilan, 0);
    });
});

test('pinjaman KOPERASI yang pencairannya dibatalkan tetap lunas (jasa kontrak hilang)', async () => {
    const a = (await pool.query(`SELECT kode_agt FROM anggota WHERE rp_grade >= 1000000 ORDER BY id LIMIT 1`)).rows[0];
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        const c = await cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2026-10-22', pokok: 900000, lama: 3, kasPerkiraanId: kas, opr: 'uji' });
        await batalPinjaman(db, { noBukti: c.noPinjaman, tanggal: '2026-11-10', alasan: 'salah input anggota', opr: 'uji' });
        const l = (await db.query(`SELECT ${sqlLunasTunai('p')} l FROM pinjaman_tunai p WHERE p.no_pinjaman = $1`, [c.noPinjaman])).rows[0].l;
        assert.equal(l, true);
        assert.equal(await rencanaAngsuran(db, c.noPinjaman), null);
    });
});

test('pencairan ditolak: lama melebihi maksimum, anggota tidak ada', async () => {
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        const a = (await db.query(`SELECT kode_agt FROM anggota ORDER BY id LIMIT 1`)).rows[0];
        await db.query('SAVEPOINT x');
        await assert.rejects(cairkanPinjaman(db, { kodeAgt: a.kode_agt, kodeKredit: 'C01', tglPinjaman: '2026-10-22', pokok: 1000000, lama: 13, kasPerkiraanId: kas, opr: 'u' }), /melebihi maksimum/);
        await db.query('ROLLBACK TO x');
        await assert.rejects(cairkanPinjaman(db, { kodeAgt: 'TIDAK-ADA', kodeKredit: 'C01', tglPinjaman: '2026-10-22', pokok: 1000, lama: 1, kasPerkiraanId: kas, opr: 'u' }), /tidak ditemukan/);
    });
});

test('pencairan ANUITAS beragunan: jadwal anuitas, adm 1% dipotong saat cair, jurnal seimbang, dan tautan APHT', async () => {
    await inTx(async (db) => {
        const kas = (await db.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`)).rows[0].id;
        const a = (await db.query(`SELECT id, kode_agt FROM anggota WHERE aktif ORDER BY id LIMIT 1`)).rows[0];
        const ref = (await db.query(`SELECT coa_kredit_id, coa_jasa_id, coa_adm_id, coa_provisi_id FROM jenis_kredit WHERE kode_kredit = 'C01'`)).rows[0];
        const jk = (await db.query(
            `INSERT INTO jenis_kredit (kode_kredit, nama_kredit, group_pinjaman, jenis_pinjaman, bunga_per, bunga_kredit,
                persen_adm, persen_provisi, mak_cicilan, jatuh_tempo, hide, kunci_hanya_untuk_staff, kunci_jika_melebihi_grade,
                kunci_jika_sisa, hitung_shu, maks_plafond, min_plafond, pakai_agunan, coa_kredit_id, coa_jasa_id, coa_adm_id, coa_provisi_id, type_angsuran)
             VALUES ('UJAN', 'Uji MJS Sejahtera', 'KOPERASI', 'Pinjaman Uang', 'ANUITAS', 1, 1, 0, 60, 10, false, 0, 0, 1, 1, 100000000, 50000000, true, $1, $2, $3, $4, 'BULANAN')
             RETURNING id`,
            [ref.coa_kredit_id, ref.coa_jasa_id, ref.coa_adm_id, ref.coa_provisi_id],
        )).rows[0];

        const pp = (await db.query(
            `INSERT INTO pengajuan_pinjaman (tgl_realisasi, kd_anggota, kd_kredit, persen_bunga, lama_angsuran, rp_pinjaman_pokok, status, anggota_id, jenis_kredit_id, menunggu_cair)
             VALUES ('2026-10-22', $1, 'UJAN', 1, 24, 50000000, 'Y', $2, $3, true) RETURNING id`,
            [a.kode_agt, a.id, jk.id],
        )).rows[0];
        await db.query(
            `INSERT INTO pinjaman_agunan (pengajuan_id, tujuan, penghasilan_bersih, kewajiban_lain, jenis_sertifikat, no_sertifikat, atas_nama, hubungan_pemilik, alamat_agunan, tahap)
             VALUES ($1, 'renovasi', 15000000, 0, 'SHM', 'SHM-777', 'Tester', 'anggota', 'Jl. Uji 1', 'siap_cair')`,
            [pp.id],
        );

        const c = await cairkanPinjaman(db, {
            kodeAgt: a.kode_agt,
            kodeKredit: 'UJAN',
            tglPinjaman: '2026-10-22',
            pokok: 50_000_000,
            lama: 24,
            kasPerkiraanId: kas,
            opr: 'uji',
            pengajuanId: Number(pp.id),
            apht: { noApht: 'APHT-99/2026', tglApht: '2026-10-20', notaris: 'Notaris Uji, SH', biayaPengikatan: 1500000, premiAsuransi: 500000 },
        });

        assert.equal(c.jadwal.length, 24);
        assert.equal(c.jadwal[0].pokok, '1853674');
        assert.equal(c.jadwal[0].jasa, '500000');

        const tag1 = (await db.query('SELECT rp_adm, rp_provisi FROM pinjaman_tunai_rincian_tagih WHERE pinjaman_tunai_id = $1 AND angsuran_ke = 1', [c.id])).rows[0];
        assert.equal(Number(tag1.rp_adm), 0);
        assert.equal(Number(tag1.rp_provisi), 0);

        const j = (await db.query('SELECT SUM(debit_jurnalumum) d, SUM(kredit_jurnalumum) k FROM jurnal_umum WHERE nomor_bukti = $1', [c.noPinjaman])).rows[0];
        assert.equal(Number(j.d), 50_000_000);
        assert.equal(Number(j.k), 50_000_000);

        const ag = (await db.query('SELECT pinjaman_tunai_id, tahap, no_apht FROM pinjaman_agunan WHERE pengajuan_id = $1', [pp.id])).rows[0];
        assert.equal(Number(ag.pinjaman_tunai_id), c.id);
        assert.equal(ag.tahap, 'cair');
        assert.equal(ag.no_apht, 'APHT-99/2026');

        const r1 = await rencanaAngsuran(db, c.noPinjaman);
        assert.equal(Number(r1?.pokok), 1853674);
        assert.equal(Number(r1?.jasa), 500000);

        // Pelunasan dipercepat tanpa penalti + proses roya -> selesai
        const lunas = await lunasiDipercepat(db, {
            noPinjaman: c.noPinjaman,
            tanggal: '2026-11-06',
            kasPerkiraanId: kas,
            opr: 'uji',
            biayaRoya: 350000,
        });
        assert.equal(lunas.sisaPokok, 50_000_000);
        assert.equal(lunas.jasaBerjalan, 250_000); // 15 hari * 1% / 30 = 0.5% * 50jt
        const cekLunas = (await db.query(`SELECT ${sqlLunasTunai('p')} AS lunas FROM pinjaman_tunai p WHERE p.id = $1`, [c.id])).rows[0].lunas;
        assert.equal(cekLunas, true);

        await ubahStatusRoya(db, c.id, 'selesai', '2026-11-20', 350000);
        const agAkhir = (await db.query('SELECT status_roya, tgl_roya::text FROM pinjaman_agunan WHERE pinjaman_tunai_id = $1', [c.id])).rows[0];
        assert.equal(agAkhir.status_roya, 'selesai');
        assert.equal(agAkhir.tgl_roya, '2026-11-20');
    });
});
