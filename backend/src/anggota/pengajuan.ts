import type pg from 'pg';
import type { Db } from '../db.ts';
import { angsuranAnuitas } from '../posting/anuitas.ts';
import { batasPlafon, pesanPlafon } from '../posting/plafon.ts';
import { sqlLunasTunai } from '../pinjaman-sisa.ts';
import { estimasiAngsuran } from './pengajuan-hitung.ts';

// Pengajuan kredit oleh anggota (PWA). Aplikasi lama hanya memvalidasi di HP dan server menerima persen bunga/biaya
// dari HP (docs/analisis-aplikasi-mobile-lama.md bagian 4). Di sini semua aturan dicek di server dengan urutan yang
// sama, dan persen selalu diambil dari jenis_kredit.

/** Tanggal realisasi paling jauh dari hari ini. */
const MAKS_HARI_REALISASI = 365;

export interface JenisKreditAnggota {
    id: string; kode: string; nama: string; persenBunga: string; perAngsuran: boolean; anuitas: boolean; pakaiAgunan: boolean; maksCicilan: number;
    persenAdm: string; persenProvisi: string; persenDenda: string; kunciStaff: boolean; kunciGrade: boolean; kunciSisa: boolean;
    maksPlafond: string; minPlafond: string; pakaiUm: boolean;
}

const KOLOM_JENIS = `id::text, kode_kredit kode, nama_kredit nama, bunga_kredit::text "persenBunga",
    upper(bunga_per) = 'PER ANGSURAN' "perAngsuran", upper(bunga_per) = 'ANUITAS' "anuitas",
    COALESCE(pakai_agunan, false) "pakaiAgunan", mak_cicilan "maksCicilan", COALESCE(persen_adm, 0)::text "persenAdm",
    COALESCE(persen_provisi, 0)::text "persenProvisi", COALESCE(persen_denda, 0)::text "persenDenda",
    kunci_hanya_untuk_staff = 1 "kunciStaff", kunci_jika_melebihi_grade = 1 "kunciGrade", kunci_jika_sisa = 1 "kunciSisa",
    COALESCE(maks_plafond, 0)::text "maksPlafond", COALESCE(min_plafond, 0)::text "minPlafond", pakai_um = 1 "pakaiUm"`;

const isStaff = (statusStaff: string | null) => (statusStaff ?? '').trim() === 'Staff';

/** Jenis kredit yang boleh dipilih anggota: sama dengan getJenisKreditV1 (staff hanya produk staff, sebaliknya), tidak disembunyikan. */
export async function jenisKreditUntuk(db: pg.Pool | Db, anggotaId: number) {
    const r = await db.query<JenisKreditAnggota>(
        `SELECT ${KOLOM_JENIS} FROM jenis_kredit
          WHERE hide = false AND kunci_hanya_untuk_staff = (SELECT CASE WHEN trim(status_staff) = 'Staff' THEN 1 ELSE 0 END FROM anggota WHERE id = $1)
          ORDER BY nama_kredit`, [anggotaId]);
    return r.rows;
}

/**
 * Id jenis kredit yang masih punya pinjaman tunai belum lunas milik anggota ini, atau pengajuan yang sudah disetujui tetapi belum
 * dicairkan (menunggu_cair). Dipakai aturan "Kunci jika belum lunas" (kunci_jika_sisa) saat mengajukan dan untuk menandai jenis yang terkunci di form.
 * Lunas sama dengan Daftar Pinjaman admin (sqlLunasTunai, backend/src/pinjaman-sisa.ts): pinjaman KOPERASI lunas bila pokok + jasa kontrak
 * sudah terbayar (jasa yang kurang dibayar tetap mengunci); pinjaman bank: cicilan penuh ATAU sisa pokok <= SISA_LUNAS.
 */
export async function jenisBelumLunas(db: pg.Pool | Db, anggotaId: number): Promise<Set<string>> {
    const r = await db.query<{ id: string }>(
        `SELECT DISTINCT pt.jenis_kredit_id::text id FROM pinjaman_tunai pt
          WHERE pt.anggota_id = $1 AND pt.jenis_kredit_id IS NOT NULL AND NOT ${sqlLunasTunai('pt')}
         UNION
         SELECT jenis_kredit_id::text FROM pengajuan_pinjaman WHERE anggota_id = $1 AND status = 'Y' AND menunggu_cair AND jenis_kredit_id IS NOT NULL`, [anggotaId]);
    return new Set(r.rows.map((x) => x.id));
}

export interface IsianAgunanPengajuan {
    tujuan: string;                  // renovasi | usaha | keluarga
    rencanaPenggunaan?: string;
    penghasilanBersih: number;
    kewajibanLain: number;
    jenisSertifikat: string;         // SHM | SHGB
    noSertifikat: string;
    atasNama: string;
    hubunganPemilik: string;         // anggota | pasangan
    shgbBerlakuSampai?: string | null;
    alamatAgunan: string;
    luasTanah?: number | null;
    luasBangunan?: number | null;
    nilaiPasarEstimasi?: number | null;
}

export interface IsianPengajuan {
    kodeKredit: string;
    lama: number;
    besar: number;          // rupiah bulat
    tglRealisasi: string;   // YYYY-MM-DD
    keterangan: string;
    agunan?: IsianAgunanPengajuan;
}

export type HasilPengajuan = { ok: true; id: number } | { ok: false; error: string };

const tanggalSah = (t: string) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
    && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const tambahHari = (t: string, n: number) => new Date(Date.parse(`${t}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Cek aturan lalu simpan pengajuan berstatus P. Jalankan di dalam transaksi (tx()), supaya mode uji berlaku.
 * hariIni dari pemanggil (zona Asia/Jakarta).
 */
export async function ajukanPinjaman(db: Db, anggotaId: number, i: IsianPengajuan, hariIni: string): Promise<HasilPengajuan> {
    const gagal = (error: string): HasilPengajuan => ({ ok: false, error });

    // Kunci baris anggota: dua pengajuan bersamaan dari anggota yang sama dicek satu per satu.
    const a = (await db.query<{ kode_agt: string; status_staff: string | null; rp_grade: string | null; aktif: boolean }>(
        'SELECT kode_agt, status_staff, rp_grade::text, aktif FROM anggota WHERE id = $1 FOR UPDATE', [anggotaId])).rows[0];
    if (!a || !a.aktif) return gagal('Data anggota tidak aktif. Hubungi pengurus koperasi.');

    const j = (await db.query<JenisKreditAnggota>(
        `SELECT ${KOLOM_JENIS} FROM jenis_kredit WHERE kode_kredit = $1 AND hide = false`, [i.kodeKredit])).rows[0];
    if (!j) return gagal('Pilih jenis pinjaman.');

    // Urutan dan makna pesan sama dengan aplikasi lama (PengajuanKreditActivity).
    const staff = isStaff(a.status_staff);
    if (j.kunciStaff && !staff) return gagal('Pinjaman ini hanya untuk staff.');
    if (!j.kunciStaff && staff) return gagal('Pinjaman ini bukan untuk staff.');
    // Grade anggota diutamakan; Maksimal Plafond jenis kredit berlaku bila grade tidak dikunci atau nominal grade anggota kosong.
    const salahPlafon = pesanPlafon(i.besar, batasPlafon(j, a.rp_grade), 'Anda', j.minPlafond);
    if (salahPlafon) return gagal(salahPlafon);
    if (j.kunciSisa && (await jenisBelumLunas(db, anggotaId)).has(j.id)) return gagal('Selesaikan dulu tagihan pinjaman jenis ini yang masih berjalan atau menunggu pencairan.');
    if (!Number.isInteger(i.lama) || i.lama < 1) return gagal('Lama pinjaman harus diisi.');
    if (i.lama > j.maksCicilan) return gagal(`Lama pinjaman tidak boleh lebih dari ${j.maksCicilan} bulan.`);
    if (!Number.isSafeInteger(i.besar) || i.besar <= 0) return gagal('Besar pinjaman harus diisi.');
    if (i.besar > 1_000_000_000) return gagal('Besar pinjaman terlalu besar.');

    // Tambahan dibanding aplikasi lama: tanggal realisasi harus masuk akal dan keterangan dibatasi panjang kolom.
    if (!tanggalSah(i.tglRealisasi)) return gagal('Tanggal realisasi tidak sah.');
    if (i.tglRealisasi < hariIni) return gagal('Tanggal realisasi tidak boleh sebelum hari ini.');
    if (i.tglRealisasi > tambahHari(hariIni, MAKS_HARI_REALISASI)) return gagal('Tanggal realisasi paling lambat satu tahun dari hari ini.');
    const keterangan = i.keterangan.trim().replace(/\s+/g, ' ');
    if (keterangan.length > 100) return gagal('Keterangan paling banyak 100 karakter.');

    // Tambahan: satu pengajuan menunggu per jenis, supaya pengajuan tidak terkirim ganda.
    const menunggu = (await db.query(
        "SELECT 1 FROM pengajuan_pinjaman WHERE anggota_id = $1 AND jenis_kredit_id = $2 AND status = 'P' LIMIT 1", [anggotaId, j.id])).rowCount;
    if (menunggu) return gagal(`Pengajuan ${j.nama} Anda masih menunggu keputusan pengurus.`);

    let ag = i.agunan;
    let dsrPersen: number | null = null;
    let nilaiMaksLtv: number | null = null;
    if (j.pakaiAgunan) {
        if (!ag) return gagal('Lengkapi data penghasilan dan agunan untuk jenis pinjaman ini.');
        if (!['renovasi', 'usaha', 'keluarga'].includes(ag.tujuan)) return gagal('Pilih tujuan penggunaan dana.');
        if (!Number.isFinite(ag.penghasilanBersih) || ag.penghasilanBersih <= 0) return gagal('Penghasilan bersih bulanan wajib diisi.');
        if (!Number.isFinite(ag.kewajibanLain) || ag.kewajibanLain < 0) return gagal('Kewajiban cicilan lain tidak boleh negatif.');
        if (!['SHM', 'SHGB'].includes(ag.jenisSertifikat)) return gagal('Pilih jenis sertifikat agunan (SHM atau SHGB).');
        const noSert = ag.noSertifikat.trim();
        const atasNama = ag.atasNama.trim();
        const alamat = ag.alamatAgunan.trim();
        if (!noSert || noSert.length > 60) return gagal('Nomor sertifikat wajib diisi (maks. 60 karakter).');
        if (!atasNama || atasNama.length > 100) return gagal('Nama pemilik di sertifikat wajib diisi.');
        if (!['anggota', 'pasangan'].includes(ag.hubunganPemilik)) return gagal('Pilih kepemilikan sertifikat (Anggota atau Pasangan sah).');
        if (ag.jenisSertifikat === 'SHGB') {
            if (!ag.shgbBerlakuSampai || !tanggalSah(ag.shgbBerlakuSampai)) return gagal('Isi tanggal berlaku sertifikat SHGB dengan benar.');
            if (ag.shgbBerlakuSampai <= hariIni) return gagal('Masa berlaku SHGB sudah habis.');
        }
        if (!alamat || alamat.length > 255) return gagal('Alamat objek agunan wajib diisi (maks. 255 karakter).');
        const angs = j.anuitas
            ? angsuranAnuitas(i.besar, Number(j.persenBunga), i.lama)
            : (estimasiAngsuran(j, i.besar, i.lama)?.berikutnya ?? 0);
        dsrPersen = Number((((angs + ag.kewajibanLain) / ag.penghasilanBersih) * 100).toFixed(2));
        if (ag.nilaiPasarEstimasi && ag.nilaiPasarEstimasi > 0) {
            nilaiMaksLtv = Math.round(ag.nilaiPasarEstimasi * 0.6);
        }
        ag = {
            ...ag,
            noSertifikat: noSert,
            atasNama,
            alamatAgunan: alamat,
            rencanaPenggunaan: ag.rencanaPenggunaan?.trim().slice(0, 1000) ?? '',
        };
    }

    const r = await db.query<{ id: string }>(
        `INSERT INTO pengajuan_pinjaman (tgl_realisasi, kd_anggota, kd_kredit, persen_bunga, lama_angsuran, rp_pinjaman_pokok, keterangan,
                status, persen_adm, persen_provisi, persen_denda, anggota_id, jenis_kredit_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'P', $8, $9, $10, $11, $12) RETURNING id`,
        [i.tglRealisasi, a.kode_agt, j.kode, j.persenBunga, i.lama, i.besar, keterangan || null,
            j.persenAdm, j.persenProvisi, j.persenDenda, anggotaId, j.id]);
    const pengajuanId = Number(r.rows[0].id);

    if (j.pakaiAgunan && ag) {
        await db.query(
            `INSERT INTO pinjaman_agunan (
                pengajuan_id, tujuan, rencana_penggunaan, penghasilan_bersih, kewajiban_lain, dsr_persen,
                jenis_sertifikat, no_sertifikat, atas_nama, hubungan_pemilik, shgb_berlaku_sampai,
                alamat_agunan, luas_tanah, luas_bangunan, nilai_pasar, nilai_maks_ltv, tahap
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'verifikasi')`,
            [
                pengajuanId, ag.tujuan, ag.rencanaPenggunaan || null, ag.penghasilanBersih, ag.kewajibanLain, dsrPersen,
                ag.jenisSertifikat, ag.noSertifikat, ag.atasNama, ag.hubunganPemilik,
                ag.jenisSertifikat === 'SHGB' ? (ag.shgbBerlakuSampai || null) : null,
                ag.alamatAgunan, ag.luasTanah ?? null, ag.luasBangunan ?? null,
                ag.nilaiPasarEstimasi ?? null, nilaiMaksLtv,
            ]);
    }

    return { ok: true, id: pengajuanId };
}

export interface PengajuanSaya {
    id: string; tgl_realisasi: string; nama_kredit: string | null; lama_angsuran: number; rp_pinjaman_pokok: string;
    persen_bunga: string; keterangan: string | null; status: string;
    pakai_agunan: boolean; anuitas: boolean; tahap: string | null; catatan_analis: string | null;
}

/** Pengajuan milik anggota, terbaru dulu. */
export async function pengajuanSaya(db: pg.Pool | Db, anggotaId: number, batas = 50) {
    const r = await db.query<PengajuanSaya>(
        `SELECT pp.id::text, pp.tgl_realisasi, jk.nama_kredit, pp.lama_angsuran, pp.rp_pinjaman_pokok::text, pp.persen_bunga::text,
                pp.keterangan, pp.status, COALESCE(jk.pakai_agunan, false) AS pakai_agunan,
                upper(jk.bunga_per) = 'ANUITAS' AS anuitas, pa.tahap, pa.catatan_analis
           FROM pengajuan_pinjaman pp
           LEFT JOIN jenis_kredit jk ON jk.id = pp.jenis_kredit_id
           LEFT JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
          WHERE pp.anggota_id = $1 ORDER BY pp.id DESC LIMIT $2`, [anggotaId, batas]);
    return r.rows;
}
