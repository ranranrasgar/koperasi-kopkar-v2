// Perbaikan data akuntansi & pinjaman OCBC Januari 2026 dan BRI November 2026.
// Aman dijalankan berulang (idempoten): hanya mengubah baris yang belum diperbaiki, lalu memverifikasi hasil.
// Ikut dijalankan otomatis oleh update-vps.sh dan bisa dijalankan manual dengan:
//
//   npm run perbaikan:ocbc-bri-2026

import pg from 'pg';
import { pgUrl } from './pg-alat.mjs';

const url = pgUrl();
if (!url) { console.error('PG_URL tidak diset dan tidak ada di frontend/.env.local'); process.exit(1); }

const c = new pg.Client({ connectionString: url });
await c.connect();

const adaTabel = async (nama) => (await c.query(`SELECT to_regclass($1) IS NOT NULL AS ada`, [`public.${nama}`])).rows[0].ada;
const adaKolom = async (tbl, kol) => (await c.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`, [tbl, kol])).rowCount > 0;

try {
    await c.query('BEGIN');

    const { rows: [akBank] } = await c.query(`SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'`);
    const ocbcId = akBank?.id;

    // 1. Hapus 2 duplikat 0-rincian OCBC 13-14 Jan 2026 (Diana Fatrisia CR-0126-21545 & Maimanah CR-0126-21559) beserta jurnal susulannya.
    for (const noPinj of ['CR-0126-21545', 'CR-0126-21559']) {
        const { rows: [p] } = await c.query(
            `SELECT id FROM pinjaman_tunai pt
              WHERE pt.no_pinjaman = $1
                AND NOT EXISTS (SELECT 1 FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = pt.id AND r.debit_pokok <> 0)`,
            [noPinj]);
        if (p) {
            await c.query(`DELETE FROM jurnal_umum WHERE nomor_bukti = $1 OR (sumber_tipe = 'pinjaman_tunai' AND sumber_id = $2)`, [noPinj, p.id]);
            if (await adaTabel('pinjaman_agunan')) await c.query(`DELETE FROM pinjaman_agunan WHERE pinjaman_tunai_id = $1`, [p.id]);
            if (await adaTabel('pinjaman_penutupan')) await c.query(`DELETE FROM pinjaman_penutupan WHERE pinjaman_tunai_id = $1`, [p.id]);
            await c.query(`DELETE FROM pinjaman_tunai_rincian_tagih WHERE pinjaman_tunai_id = $1`, [p.id]);
            await c.query(`DELETE FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1`, [p.id]);
            await c.query(`DELETE FROM pinjaman_tunai WHERE id = $1`, [p.id]);
            console.log(`  [FIX] Hapus duplikat 0-rincian ${noPinj} (id=${p.id})`);
        } else {
            const jDel = await c.query(`DELETE FROM jurnal_umum WHERE nomor_bukti = $1`, [noPinj]);
            if (jDel.rowCount) console.log(`  [FIX] Hapus sisa jurnal ${noPinj} (${jDel.rowCount} baris)`);
        }
    }

    // 2. Hapus jurnal manual ganda JU/260114/001 (Suratmi Asih 14 Jan 2026 Rp 2.100.000, duplikat dari ANGS-CR-0126-157901).
    const juDup = await c.query(`DELETE FROM jurnal_umum WHERE nomor_bukti = 'JU/260114/001' AND tanggal_jurnalumum = '2026-01-14'`);
    if (juDup.rowCount) console.log(`  [FIX] Hapus jurnal ganda JU/260114/001 (${juDup.rowCount} baris)`);

    // 3. Pindahkan tanggal BTLA-2611-176064 (Sairiyah) dari 2026-11-08 ke 2026-01-30 agar pembatalan sebulan dengan aslinya (Rp 250.000).
    const rBtl = await c.query(
        `UPDATE pinjaman_tunai_rincian SET tanggal_angsuran = '2026-01-30'
          WHERE no_bukti = 'BTLA-2611-176064' AND tanggal_angsuran <> '2026-01-30'`);
    const jBtl = await c.query(
        `UPDATE jurnal_umum SET tanggal_jurnalumum = '2026-01-30', tahun = '260130'
          WHERE nomor_bukti = 'BTLA-2611-176064' AND (tanggal_jurnalumum <> '2026-01-30' OR tahun IS DISTINCT FROM '260130')`);
    if (await adaTabel('transaksi_koreksi')) {
        await c.query(
            `UPDATE transaksi_koreksi
                SET data_baru = jsonb_set(data_baru, '{tanggal}', '"2026-01-30"'::jsonb)
              WHERE no_bukti_pembalik = 'BTLA-2611-176064' AND data_baru->>'tanggal' <> '2026-01-30'`);
    }
    if (await adaKolom('pinjaman_tunai_rincian', 'sumber_proses')) {
        await c.query(`UPDATE pinjaman_tunai_rincian SET sumber_proses = 'sistem_batal' WHERE no_bukti = 'BTLA-2611-176064' AND sumber_proses <> 'sistem_batal'`);
        await c.query(`UPDATE jurnal_umum SET sumber_proses = 'sistem_batal' WHERE nomor_bukti = 'BTLA-2611-176064' AND sumber_proses <> 'sistem_batal'`);
    }
    if (rBtl.rowCount || jBtl.rowCount) {
        console.log(`  [FIX] Pindah tanggal BTLA-2611-176064 ke 2026-01-30 (rincian=${rBtl.rowCount}, jurnal=${jBtl.rowCount})`);
    }

    // 4. Selaraskan kas_perkiraan_id rincian agar sama dengan jurnal 1.1.01.41 Bank OCBC NISP pada 5 kwitansi Nov 2026.
    if (ocbcId) {
        const kasFix = await c.query(
            `UPDATE pinjaman_tunai_rincian SET kas_perkiraan_id = $1
              WHERE no_bukti = ANY($2::text[]) AND kas_perkiraan_id IS DISTINCT FROM $1`,
            [ocbcId, ['ANGS-CR-1126-176531', 'ANGS-CR-1126-176532', 'ANGS-CR-1126-178292', 'ANGS-CR-1126-178293', 'ANGS-CR-1126-178294']]);
        if (kasFix.rowCount) console.log(`  [FIX] Selaraskan kas_perkiraan_id -> ${ocbcId} (1.1.01.41) pada ${kasFix.rowCount} rincian`);
    }

    // 5. Rapikan loncatan angsuran Rina Susanti CR-0823-16018 (18 -> 20..41 menjadi 19..40).
    const { rows: [rina] } = await c.query(`SELECT id, jml_cicilan, lama_angsuran FROM pinjaman_tunai WHERE no_pinjaman = 'CR-0823-16018'`);
    if (rina) {
        const { rowCount: adaKe41 } = await c.query(
            `SELECT 1 FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND angsuran_ke = 41`, [rina.id]);
        if (adaKe41 > 0) {
            const uPtr = await c.query(
                `UPDATE pinjaman_tunai_rincian SET angsuran_ke = angsuran_ke - 1
                  WHERE pinjaman_tunai_id = $1 AND angsuran_ke BETWEEN 20 AND 41`, [rina.id]);
            await c.query(
                `UPDATE pinjaman_tunai SET jml_cicilan = 40, sisa_cicilan = GREATEST(lama_angsuran - 40, 0) WHERE id = $1`, [rina.id]);
            await c.query(
                `UPDATE pinjaman_tunai_rincian_tagih t
                    SET tgl_bayar = r.tanggal_angsuran, no_bukti = r.no_bukti, bayar_pokok = r.debit_pokok, bayar_bunga = r.debit_bunga
                   FROM pinjaman_tunai_rincian r
                  WHERE t.pinjaman_tunai_id = $1 AND r.pinjaman_tunai_id = $1
                    AND t.angsuran_ke BETWEEN 19 AND 40 AND r.angsuran_ke = t.angsuran_ke`, [rina.id]);
            await c.query(
                `UPDATE pinjaman_tunai_rincian_tagih
                    SET tgl_bayar = NULL, bayar_pokok = 0, bayar_bunga = 0, no_bukti = ''
                  WHERE pinjaman_tunai_id = $1 AND angsuran_ke = 41 AND COALESCE(no_bukti, '') <> ''`, [rina.id]);
            if (await adaTabel('potongan_gaji_pinjaman')) {
                await c.query(
                    `UPDATE potongan_gaji_pinjaman SET angsuran_ke = 40
                      WHERE pinjaman_id = $1 AND no_bukti = 'ANGS-CR-1126-178308' AND angsuran_ke <> 40`, [rina.id]);
            }
            console.log(`  [FIX] Rapikan cicilan Rina Susanti CR-0823-16018 (${uPtr.rowCount} baris rincian, jml_cicilan=40)`);
        }
    }

    // 6. Tautkan 23 pembayaran manual BRI (ANGS-CR-1126-178292..178314) ke potongan_gaji 2026-11 dan tutup status periode -> 'diposting'.
    if (await adaTabel('potongan_gaji') && ocbcId) {
        const { rows: [pg] } = await c.query(`SELECT id, status FROM potongan_gaji WHERE periode = '2026-11'`);
        if (pg) {
            const taut = await c.query(`
                UPDATE potongan_gaji_pinjaman pgp
                   SET no_bukti = r.no_bukti
                  FROM pinjaman_tunai_rincian r, potongan_gaji_anggota pga
                 WHERE pgp.potongan_gaji_id = $1 AND pgp.grup = 'BANK / PIHAK LAIN' AND pgp.jenis = 'tunai' AND pgp.no_bukti IS NULL
                   AND pga.potongan_gaji_id = pgp.potongan_gaji_id AND pga.anggota_id = pgp.anggota_id AND pga.dipotong = true
                   AND r.pinjaman_tunai_id = pgp.pinjaman_id
                   AND r.no_bukti BETWEEN 'ANGS-CR-1126-178292' AND 'ANGS-CR-1126-178314'`, [pg.id]);
            const { rows: [rekapBank] } = await c.query(`
                SELECT COUNT(*)::int AS transaksi, COALESCE(SUM(r.debit_pokok + r.debit_bunga), 0) AS jumlah
                  FROM potongan_gaji_pinjaman pgp
                  JOIN pinjaman_tunai_rincian r ON r.no_bukti = pgp.no_bukti
                 WHERE pgp.potongan_gaji_id = $1 AND pgp.grup = 'BANK / PIHAK LAIN'`, [pg.id]);
            if (rekapBank.transaksi > 0) {
                const postBank = await c.query(`
                    INSERT INTO potongan_gaji_posting (potongan_gaji_id, bagian, tgl_posting, kas_perkiraan_id, transaksi, jumlah, diposting_oleh, diposting_pada)
                    VALUES ($1, 'bank', '2026-11-30', $2, $3, $4, 'rohimah', now())
                    ON CONFLICT (potongan_gaji_id, bagian) DO NOTHING`,
                    [pg.id, ocbcId, rekapBank.transaksi, rekapBank.jumlah]);
                const uSt = await c.query(`UPDATE potongan_gaji SET status = 'diposting' WHERE id = $1 AND status <> 'diposting'`, [pg.id]);
                if (taut.rowCount || postBank.rowCount || uSt.rowCount) {
                    console.log(`  [FIX] Potongan gaji 2026-11 bagian bank: taut=${taut.rowCount}, posting=${postBank.rowCount}, status=${uSt.rowCount}`);
                }
            }
        }
    }

    await c.query('COMMIT');

    // Verifikasi akhir.
    const { rows: [cek] } = await c.query(`
        SELECT (SELECT COUNT(*)::int FROM pinjaman_tunai WHERE no_pinjaman IN ('CR-0126-21545', 'CR-0126-21559')) AS dup_cair,
               (SELECT COUNT(*)::int FROM jurnal_umum WHERE nomor_bukti IN ('CR-0126-21545', 'CR-0126-21559', 'JU/260114/001')) AS dup_jurnal,
               (SELECT COUNT(*)::int FROM jurnal_umum WHERE nomor_bukti = 'BTLA-2611-176064' AND tanggal_jurnalumum = '2026-01-30') AS btl_ok,
               (SELECT COUNT(*)::int FROM pinjaman_tunai_rincian r
                 WHERE r.tanggal_angsuran >= '2026-01-01' AND r.kas_perkiraan_id IS NOT NULL
                   AND EXISTS (SELECT 1 FROM jurnal_umum j WHERE j.nomor_bukti = r.no_bukti)
                   AND NOT EXISTS (SELECT 1 FROM jurnal_umum j JOIN perkiraan k ON k.kode_perkiraan = j.kode_perkiraan WHERE j.nomor_bukti = r.no_bukti AND k.id = r.kas_perkiraan_id)) AS kas_beda`);
    console.log('Verifikasi perbaikan OCBC/BRI 2026:', cek);
    if (cek.dup_cair !== 0 || cek.dup_jurnal !== 0 || cek.btl_ok === 0 || cek.kas_beda !== 0) {
        console.error('PERINGATAN: Verifikasi perbaikan tidak sesuai target:', cek);
        process.exit(1);
    }
} catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('Gagal menjalankan perbaikan OCBC/BRI 2026:', err);
    process.exit(1);
} finally {
    await c.end();
}
