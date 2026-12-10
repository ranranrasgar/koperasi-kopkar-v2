// Memasang kolom sumber_proses (Manual vs Posting Sistem vs Data Lama Desktop) pada tabel transaksi
// beserta backfill riwayat satu kali (dilindungi sentinel pengaturan_web 'sumber_proses.backfill_v1').
// Aman dijalankan berulang (idempoten).
//
//   npm run sumber-proses:pasang

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { pgUrl } from './pg-alat.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const url = pgUrl();
if (!url) { console.error('PG_URL tidak diset dan tidak ada di frontend/.env.local'); process.exit(1); }

const sqlSkema = fs.readFileSync(path.join(here, 'sumber-proses.sql'), 'utf8');
const c = new pg.Client({ connectionString: url });
await c.connect();

const adaTabel = async (nama) => (await c.query(`SELECT to_regclass($1) IS NOT NULL AS ada`, [`public.${nama}`])).rows[0].ada;

try {
    await c.query('BEGIN');
    await c.query(sqlSkema);

    const sudahBackfill = (await adaTabel('pengaturan_web'))
        && (await c.query(`SELECT 1 FROM pengaturan_web WHERE kunci = 'sumber_proses.backfill_v1'`)).rowCount > 0;

    if (!sudahBackfill) {
        const AWAL_WEB = '2026-10-30';

        // 1) Semua transaksi era web (>= 2026-10-30) ditandai 'manual' lebih dulu sebelum ditimpa penanda proses sistem.
        await c.query(`UPDATE simpanan SET sumber_proses = 'manual' WHERE sumber_proses = 'desktop' AND tgl_transaksi >= $1`, [AWAL_WEB]);
        await c.query(`UPDATE pinjaman_tunai SET sumber_proses = 'manual' WHERE sumber_proses = 'desktop' AND tgl_pinjaman >= $1`, [AWAL_WEB]);
        await c.query(`UPDATE pinjaman_tunai_rincian SET sumber_proses = 'manual' WHERE sumber_proses = 'desktop' AND tanggal_angsuran >= $1`, [AWAL_WEB]);
        await c.query(`UPDATE kpr SET sumber_proses = 'manual' WHERE sumber_proses = 'desktop' AND tgl_pinjaman >= $1`, [AWAL_WEB]);
        await c.query(`UPDATE kpr_rincian SET sumber_proses = 'manual' WHERE sumber_proses = 'desktop' AND tanggal_angsuran >= $1`, [AWAL_WEB]);
        await c.query(`UPDATE jurnal_umum SET sumber_proses = 'manual' WHERE sumber_proses = 'desktop' AND tanggal_jurnalumum >= $1`, [AWAL_WEB]);

        // 2) Potongan Gaji batch (potongan_gaji 2026-10 & 2026-11).
        // Pengecualian eksplisit: 23 kwitansi Bank 2026-11 (ANGS-CR-1126-178292..178314) diinput manual oleh rohimah lalu ditautkan belakangan.
        if (await adaTabel('potongan_gaji')) {
            await c.query(`
                UPDATE simpanan s SET sumber_proses = 'sistem_potongan'
                 WHERE EXISTS (
                     SELECT 1 FROM potongan_gaji pg JOIN potongan_gaji_anggota pga ON pga.potongan_gaji_id = pg.id
                      WHERE pg.status IN ('sebagian', 'diposting')
                        AND s.no_bukti IN (pga.bukti_pokok, pga.bukti_wajib, pga.bukti_sukarela))`);
            await c.query(`
                UPDATE pinjaman_tunai_rincian r SET sumber_proses = 'sistem_potongan'
                 WHERE r.no_bukti NOT BETWEEN 'ANGS-CR-1126-178292' AND 'ANGS-CR-1126-178314'
                   AND EXISTS (
                       SELECT 1 FROM potongan_gaji pg JOIN potongan_gaji_pinjaman pgp ON pgp.potongan_gaji_id = pg.id
                        WHERE pg.status IN ('sebagian', 'diposting') AND pgp.jenis = 'tunai' AND r.no_bukti = pgp.no_bukti)`);
            await c.query(`
                UPDATE kpr_rincian r SET sumber_proses = 'sistem_potongan'
                 WHERE EXISTS (
                     SELECT 1 FROM potongan_gaji pg JOIN potongan_gaji_pinjaman pgp ON pgp.potongan_gaji_id = pg.id
                      WHERE pg.status IN ('sebagian', 'diposting') AND pgp.jenis = 'kpr' AND r.no_bukti = pgp.no_bukti)`);
            await c.query(`
                UPDATE jurnal_umum j SET sumber_proses = 'sistem_potongan'
                 WHERE j.tanggal_jurnalumum >= $1
                   AND (EXISTS (SELECT 1 FROM simpanan s WHERE s.no_bukti = j.nomor_bukti AND s.sumber_proses = 'sistem_potongan')
                     OR EXISTS (SELECT 1 FROM pinjaman_tunai_rincian r WHERE r.no_bukti = j.nomor_bukti AND r.sumber_proses = 'sistem_potongan')
                     OR EXISTS (SELECT 1 FROM kpr_rincian k WHERE k.no_bukti = j.nomor_bukti AND k.sumber_proses = 'sistem_potongan'))`, [AWAL_WEB]);
        }

        // 3) Pengajuan Online Mobile / PWA.
        if (await adaTabel('pengajuan_pinjaman')) {
            await c.query(`
                UPDATE pinjaman_tunai p SET sumber_proses = 'sistem_online'
                 WHERE p.tgl_pinjaman >= $1
                   AND EXISTS (
                       SELECT 1 FROM pengajuan_pinjaman pp
                        WHERE pp.anggota_id = p.anggota_id AND pp.tgl_realisasi = p.tgl_pinjaman
                          AND pp.rp_pinjaman_pokok = p.rp_pinjaman_pokok AND pp.status = 'Y' AND NOT pp.menunggu_cair)`, [AWAL_WEB]);
            await c.query(`
                UPDATE pinjaman_tunai_rincian r SET sumber_proses = 'sistem_online'
                 FROM pinjaman_tunai p
                WHERE p.id = r.pinjaman_tunai_id AND p.sumber_proses = 'sistem_online' AND r.angsuran_ke = 0`);
            await c.query(`
                UPDATE jurnal_umum j SET sumber_proses = 'sistem_online'
                 WHERE j.tanggal_jurnalumum >= $1
                   AND EXISTS (SELECT 1 FROM pinjaman_tunai p WHERE p.no_pinjaman = j.nomor_bukti AND p.sumber_proses = 'sistem_online')`, [AWAL_WEB]);
        }
        if (await adaTabel('pengajuan_pencairan_sukarela')) {
            await c.query(`
                UPDATE simpanan s SET sumber_proses = 'sistem_online'
                 WHERE EXISTS (
                     SELECT 1 FROM pengajuan_pencairan_sukarela ps
                      WHERE ps.status = 'cair' AND (ps.simpanan_id = s.id OR ps.no_bukti = s.no_bukti))`);
            await c.query(`
                UPDATE jurnal_umum j SET sumber_proses = 'sistem_online'
                 WHERE EXISTS (SELECT 1 FROM simpanan s WHERE s.no_bukti = j.nomor_bukti AND s.sumber_proses = 'sistem_online')`);
        }

        // 4) Proses SHU & Tutup Buku di era web.
        await c.query(`UPDATE simpanan SET sumber_proses = 'sistem_shu' WHERE tgl_transaksi >= $1 AND no_bukti LIKE 'SHU/%'`, [AWAL_WEB]);
        await c.query(`UPDATE jurnal_umum SET sumber_proses = 'sistem_shu' WHERE tanggal_jurnalumum >= $1 AND (sumber_tipe = 'shu' OR nomor_bukti LIKE 'SHU/%')`, [AWAL_WEB]);

        // 5) Jurnal pembalik & pembatalan sistem (transaksi_koreksi, termasuk koreksi tanggal seperti BTLA-2611-176064).
        if (await adaTabel('transaksi_koreksi')) {
            await c.query(`UPDATE simpanan s SET sumber_proses = 'sistem_batal' WHERE EXISTS (SELECT 1 FROM transaksi_koreksi tk WHERE tk.no_bukti_pembalik = s.no_bukti)`);
            await c.query(`UPDATE pinjaman_tunai_rincian r SET sumber_proses = 'sistem_batal' WHERE EXISTS (SELECT 1 FROM transaksi_koreksi tk WHERE tk.no_bukti_pembalik = r.no_bukti)`);
            await c.query(`UPDATE kpr_rincian r SET sumber_proses = 'sistem_batal' WHERE EXISTS (SELECT 1 FROM transaksi_koreksi tk WHERE tk.no_bukti_pembalik = r.no_bukti)`);
            await c.query(`UPDATE jurnal_umum j SET sumber_proses = 'sistem_batal' WHERE EXISTS (SELECT 1 FROM transaksi_koreksi tk WHERE tk.no_bukti_pembalik = j.nomor_bukti)`);
        }

        if (await adaTabel('pengaturan_web')) {
            await c.query(
                `INSERT INTO pengaturan_web (kunci, nilai) VALUES ('sumber_proses.backfill_v1', now()::text)
                 ON CONFLICT (kunci) DO NOTHING`);
        }
        console.log('Kolom sumber_proses dipasang + backfill awal selesai.');
    } else {
        console.log('Skema sumber_proses diverifikasi (backfill awal sudah terpasang sebelumnya).');
    }

    await c.query('COMMIT');

    for (const tbl of ['simpanan', 'pinjaman_tunai', 'pinjaman_tunai_rincian', 'kpr', 'kpr_rincian', 'jurnal_umum']) {
        const { rows } = await c.query(`SELECT sumber_proses, COUNT(*)::int AS n FROM ${tbl} GROUP BY 1 ORDER BY 2 DESC`);
        console.log(`  ${tbl}:`, rows.map((r) => `${r.sumber_proses}=${r.n}`).join(', '));
    }
} catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('Gagal memasang sumber_proses:', err);
    process.exit(1);
} finally {
    await c.end();
}
