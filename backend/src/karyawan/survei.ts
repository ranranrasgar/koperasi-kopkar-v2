import type { Db } from '../db.ts';
import { jenisFoto } from '../anggota/foto.ts';

// Survei lapangan agunan (aplikasi karyawan kry.). Admin menugaskan pengajuan beragunan ke karyawan beserta daftar berkas yang diminta;
// karyawan mengunggah foto/dokumen, mengisi kondisi dan taksiran harga, lalu mengirim; admin menerima (nilai pasar agunan diisi dari
// taksiran, boleh disesuaikan) atau mengembalikan dengan catatan. Surveyor hanya melihat data agunan dan kontak pemohon, tanpa data keuangan.

type Pemanggil = Pick<Db, 'query'>;

export class GalatSurvei extends Error {}

export const MAKS_BERKAS_SURVEI = 3 * 1024 * 1024; // foto dikompres di HP (±300 KB); PDF dokumen bisa lebih besar
const BOLEH_UBAH = ['ditugaskan', 'dikerjakan', 'dikembalikan'];
const TAHAP_SURVEI = ['verifikasi', 'appraisal'];
const LTV = 0.6; // sama dengan simpan agunan di Tinjau Pengajuan (frontend/src/app/actions/pengajuan.ts)

export const LABEL_STATUS_SURVEI: Record<string, string> = {
    ditugaskan: 'Ditugaskan', dikerjakan: 'Dikerjakan', dikirim: 'Menunggu tinjauan', diterima: 'Diterima', dikembalikan: 'Dikembalikan', batal: 'Dibatalkan',
};

const rupiahTeks = (v: string | number | null | undefined, label: string) => {
    const s = String(v ?? '').replace(/[^\d]/g, '');
    if (!s || BigInt(s) <= 0n) throw new GalatSurvei(`${label} wajib diisi`);
    if (s.length > 14) throw new GalatSurvei(`${label} terlalu besar`);
    return s;
};
const teks = (v: string | null | undefined, label: string, maks: number, wajib = false) => {
    const t = String(v ?? '').trim();
    if (wajib && !t) throw new GalatSurvei(`${label} wajib diisi`);
    if (t.length > maks) throw new GalatSurvei(`${label} maksimal ${maks} karakter`);
    return t || null;
};
const koordinat = (lat: unknown, lng: unknown) => {
    const a = Number(lat), b = Number(lng);
    return Number.isFinite(a) && Number.isFinite(b) && lat !== '' && lng !== '' && lat != null && lng != null && Math.abs(a) <= 90 && Math.abs(b) <= 180
        ? [a.toFixed(6), b.toFixed(6)] : [null, null];
};

/** Jenis isi berkas dari bita awal: gambar (JPG/PNG/WEBP) atau PDF. */
export function jenisBerkas(b: Uint8Array) {
    const g = jenisFoto(b);
    if (g) return g;
    return b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 ? 'application/pdf' : null;
}

// ---------- Master jenis berkas ----------

export interface JenisBerkas { id: string; nama: string; tipe: 'foto' | 'dokumen'; wajib_bawaan: boolean; urut: number; aktif: boolean }

export async function daftarJenisBerkas(db: Pemanggil, hanyaAktif = false) {
    return (await db.query<JenisBerkas>(
        `SELECT id, nama, tipe, wajib_bawaan, urut, aktif FROM survei_jenis_berkas ${hanyaAktif ? 'WHERE aktif' : ''} ORDER BY urut, id`)).rows;
}

export async function simpanJenisBerkas(db: Pemanggil, v: { id?: number; nama: string; tipe: string; wajib: boolean; urut: string; aktif: boolean }) {
    const nama = teks(v.nama, 'Nama berkas', 80, true)!;
    if (v.tipe !== 'foto' && v.tipe !== 'dokumen') throw new GalatSurvei('Tipe berkas tidak dikenal');
    const urut = Number(v.urut || 0);
    if (!Number.isInteger(urut) || urut < 0 || urut > 999) throw new GalatSurvei('Urutan 0 sampai 999');
    if (v.id) {
        const r = await db.query('UPDATE survei_jenis_berkas SET nama = $2, tipe = $3, wajib_bawaan = $4, urut = $5, aktif = $6 WHERE id = $1',
            [v.id, nama, v.tipe, v.wajib, urut, v.aktif]);
        if (!r.rowCount) throw new GalatSurvei('Jenis berkas tidak ada');
        return `Jenis berkas ${nama} diubah`;
    }
    await db.query('INSERT INTO survei_jenis_berkas (nama, tipe, wajib_bawaan, urut, aktif) VALUES ($1, $2, $3, $4, $5)', [nama, v.tipe, v.wajib, urut, v.aktif]);
    return `Jenis berkas ${nama} ditambahkan`;
}

// ---------- Admin ----------

/** Pengajuan beragunan yang masih diproses (status P, tahap verifikasi/appraisal) beserta tugas survei terakhirnya. */
export async function daftarPerluSurvei(db: Pemanggil) {
    return (await db.query<{
        pengajuan_id: string; kd_anggota: string; nama: string; nama_kredit: string | null; alamat_agunan: string | null; tahap: string
        tugas_id: string | null; status_tugas: string | null; surveyor: string | null
    }>(
        `SELECT pp.id AS pengajuan_id, pp.kd_anggota, a.nama, jk.nama_kredit, pa.alamat_agunan, pa.tahap,
                t.id AS tugas_id, t.status AS status_tugas, k.nama AS surveyor
           FROM pengajuan_pinjaman pp
           JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
           JOIN anggota a ON a.id = pp.anggota_id
           LEFT JOIN jenis_kredit jk ON jk.id = pp.jenis_kredit_id
           LEFT JOIN LATERAL (SELECT * FROM survei_tugas st WHERE st.pengajuan_id = pp.id AND st.status <> 'batal' ORDER BY st.id DESC LIMIT 1) t ON true
           LEFT JOIN karyawan k ON k.id = t.karyawan_id
          WHERE pp.status = 'P' AND pa.tahap = ANY($1)
          ORDER BY (t.id IS NOT NULL), pp.id DESC`, [TAHAP_SURVEI])).rows;
}

export interface BarisTugasSurvei {
    id: string; pengajuan_id: string; kd_anggota: string; pemohon: string; surveyor: string; kode_surveyor: string; status: string
    batas_waktu: string | null; ditugaskan_pada: string; dikirim_pada: string | null; taksiran_nilai: string | null; alamat_agunan: string | null
}

/** Semua tugas survei, yang perlu tindakan admin (dikirim) dan yang masih berjalan dulu. */
export async function daftarTugasSurvei(db: Pemanggil, batas = 200) {
    return (await db.query<BarisTugasSurvei>(
        `SELECT t.id, t.pengajuan_id, pp.kd_anggota, a.nama AS pemohon, k.nama AS surveyor, k.kode AS kode_surveyor, t.status,
                to_char(t.batas_waktu, 'YYYY-MM-DD') AS batas_waktu,
                to_char(t.ditugaskan_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS ditugaskan_pada,
                to_char(t.dikirim_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS dikirim_pada,
                t.taksiran_nilai, pa.alamat_agunan
           FROM survei_tugas t
           JOIN pengajuan_pinjaman pp ON pp.id = t.pengajuan_id
           JOIN anggota a ON a.id = pp.anggota_id
           JOIN karyawan k ON k.id = t.karyawan_id
           LEFT JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
          ORDER BY CASE t.status WHEN 'dikirim' THEN 0 WHEN 'ditugaskan' THEN 1 WHEN 'dikerjakan' THEN 1 WHEN 'dikembalikan' THEN 1 ELSE 2 END, t.id DESC
          LIMIT $1`, [batas])).rows;
}

/** Karyawan aktif yang punya akun aplikasi aktif (bisa menerima tugas). */
export async function daftarSurveyor(db: Pemanggil) {
    return (await db.query<{ id: string; kode: string; nama: string }>(
        `SELECT k.id, k.kode, k.nama FROM karyawan k JOIN karyawan_akun a ON a.karyawan_id = k.id AND a.aktif
          WHERE k.aktif ORDER BY k.kode`)).rows;
}

export async function tugaskanSurvei(db: Pemanggil, v: {
    pengajuanId: number; karyawanId: number; batasWaktu: string | null; catatan: string | null; berkas: { id: number; wajib: boolean }[]
}, opr: string) {
    const p = (await db.query<{ nama: string; tahap: string; status: string }>(
        `SELECT a.nama, pa.tahap, pp.status FROM pengajuan_pinjaman pp JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
           JOIN anggota a ON a.id = pp.anggota_id WHERE pp.id = $1 FOR UPDATE OF pp`, [v.pengajuanId])).rows[0];
    if (!p) throw new GalatSurvei('Pengajuan beragunan tidak ada');
    if (p.status !== 'P' || !TAHAP_SURVEI.includes(p.tahap)) throw new GalatSurvei('Pengajuan ini tidak lagi di tahap verifikasi/appraisal');
    const k = (await db.query<{ nama: string }>(
        'SELECT k.nama FROM karyawan k JOIN karyawan_akun a ON a.karyawan_id = k.id AND a.aktif WHERE k.id = $1 AND k.aktif', [v.karyawanId])).rows[0];
    if (!k) throw new GalatSurvei('Pilih karyawan aktif yang punya akun aplikasi karyawan');
    if (v.batasWaktu && !/^\d{4}-\d{2}-\d{2}$/.test(v.batasWaktu)) throw new GalatSurvei('Batas waktu tidak valid');
    if (!v.berkas.length) throw new GalatSurvei('Pilih minimal satu berkas yang harus diambil');
    const ada = (await db.query('SELECT id FROM survei_jenis_berkas WHERE aktif AND id = ANY($1)', [v.berkas.map((b) => b.id)])).rowCount;
    if (ada !== new Set(v.berkas.map((b) => b.id)).size) throw new GalatSurvei('Ada jenis berkas yang tidak aktif');
    const aktif = (await db.query("SELECT 1 FROM survei_tugas WHERE pengajuan_id = $1 AND status NOT IN ('diterima', 'batal')", [v.pengajuanId])).rowCount;
    if (aktif) throw new GalatSurvei('Pengajuan ini sudah punya tugas survei yang berjalan; batalkan dulu bila ingin mengganti surveyor');
    const id = (await db.query<{ id: string }>(
        `INSERT INTO survei_tugas (pengajuan_id, karyawan_id, batas_waktu, catatan_admin, ditugaskan_oleh) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [v.pengajuanId, v.karyawanId, v.batasWaktu || null, teks(v.catatan, 'Catatan', 1000), opr])).rows[0].id;
    for (const b of v.berkas) {
        await db.query('INSERT INTO survei_tugas_berkas (tugas_id, jenis_berkas_id, wajib) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, b.id, b.wajib]);
    }
    return `Survei agunan ${p.nama} ditugaskan ke ${k.nama}`;
}

interface BerkasTerunggah { id: string; jenis_berkas_id: string; mime: string; diambil_pada: string; lat: string | null; lng: string | null }
interface BerkasDiminta { jenis_berkas_id: string; nama: string; tipe: string; wajib: boolean }

async function berkasTugas(db: Pemanggil, tugasId: number | string) {
    const [diminta, unggah] = await Promise.all([
        db.query<BerkasDiminta>(
            `SELECT tb.jenis_berkas_id, j.nama, j.tipe, tb.wajib FROM survei_tugas_berkas tb JOIN survei_jenis_berkas j ON j.id = tb.jenis_berkas_id
              WHERE tb.tugas_id = $1 ORDER BY j.urut, j.id`, [tugasId]),
        db.query<BerkasTerunggah>(
            `SELECT id, jenis_berkas_id, mime, to_char(diambil_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS diambil_pada, lat, lng
               FROM survei_berkas WHERE tugas_id = $1 ORDER BY id`, [tugasId]),
    ]);
    return diminta.rows.map((d) => ({ ...d, berkas: unggah.rows.filter((u) => u.jenis_berkas_id === d.jenis_berkas_id) }));
}

/** Rincian satu tugas untuk admin (termasuk data agunan dan pinjaman). */
export async function detailTugasAdmin(db: Pemanggil, id: number) {
    const t = (await db.query<{
        id: string; pengajuan_id: string; status: string; batas_waktu: string | null; catatan_admin: string | null; ditugaskan_oleh: string
        ditugaskan_pada: string; taksiran_nilai: string | null; taksiran_dasar: string | null; kondisi: string | null; kunjungan_lat: string | null
        kunjungan_lng: string | null; dikirim_pada: string | null; catatan_tinjau: string | null; ditinjau_oleh: string | null; nilai_diterima: string | null
        kd_anggota: string; pemohon: string; hp: string; rp_pinjaman_pokok: string; nama_kredit: string | null; surveyor: string; kode_surveyor: string
        alamat_agunan: string | null; jenis_sertifikat: string | null; no_sertifikat: string | null; atas_nama: string | null
        luas_tanah: string | null; luas_bangunan: string | null; nilai_pasar: string | null; tahap: string | null
    }>(
        `SELECT t.id, t.pengajuan_id, t.status, to_char(t.batas_waktu, 'YYYY-MM-DD') AS batas_waktu, t.catatan_admin, t.ditugaskan_oleh,
                to_char(t.ditugaskan_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS ditugaskan_pada,
                t.taksiran_nilai, t.taksiran_dasar, t.kondisi, t.kunjungan_lat, t.kunjungan_lng,
                to_char(t.dikirim_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS dikirim_pada,
                t.catatan_tinjau, t.ditinjau_oleh, t.nilai_diterima,
                pp.kd_anggota, a.nama AS pemohon, a.hp, pp.rp_pinjaman_pokok, jk.nama_kredit, k.nama AS surveyor, k.kode AS kode_surveyor,
                pa.alamat_agunan, pa.jenis_sertifikat, pa.no_sertifikat, pa.atas_nama, pa.luas_tanah, pa.luas_bangunan, pa.nilai_pasar, pa.tahap
           FROM survei_tugas t
           JOIN pengajuan_pinjaman pp ON pp.id = t.pengajuan_id
           JOIN anggota a ON a.id = pp.anggota_id
           JOIN karyawan k ON k.id = t.karyawan_id
           LEFT JOIN jenis_kredit jk ON jk.id = pp.jenis_kredit_id
           LEFT JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
          WHERE t.id = $1`, [id])).rows[0];
    return t ? { ...t, berkas: await berkasTugas(db, id) } : null;
}

async function kunciTugas(db: Pemanggil, id: number) {
    const t = (await db.query<{ status: string; pengajuan_id: string; taksiran_nilai: string | null; surveyor: string }>(
        `SELECT t.status, t.pengajuan_id, t.taksiran_nilai, k.nama AS surveyor FROM survei_tugas t JOIN karyawan k ON k.id = t.karyawan_id
          WHERE t.id = $1 FOR UPDATE OF t`, [id])).rows[0];
    if (!t) throw new GalatSurvei('Tugas survei tidak ada');
    return t;
}

/** Terima hasil survei: nilai pasar agunan diisi (boleh disesuaikan admin), nilai maks LTV dihitung ulang, penilai = surveyor. */
export async function terimaSurvei(db: Pemanggil, id: number, nilai: string, catatan: string | null, opr: string) {
    const t = await kunciTugas(db, id);
    if (t.status !== 'dikirim') throw new GalatSurvei('Hanya survei yang sudah dikirim yang bisa diterima');
    const n = rupiahTeks(nilai, 'Nilai pasar');
    await db.query(
        `UPDATE survei_tugas SET status = 'diterima', nilai_diterima = $2, catatan_tinjau = $3, ditinjau_oleh = $4, ditinjau_pada = now() WHERE id = $1`,
        [id, n, teks(catatan, 'Catatan', 1000), opr]);
    await db.query(
        `UPDATE pinjaman_agunan SET nilai_pasar = $2, nilai_maks_ltv = round($2::numeric * $3), penilai = $4,
                tgl_penilaian = (now() AT TIME ZONE 'Asia/Jakarta')::date, diubah_pada = now()
          WHERE pengajuan_id = $1`, [t.pengajuan_id, n, LTV, t.surveyor.slice(0, 50)]);
    return `Survei diterima, nilai pasar agunan Rp ${Number(n).toLocaleString('id-ID')}`;
}

/** Kembalikan ke surveyor untuk diperbaiki; catatan wajib (tampil di HP surveyor). */
export async function kembalikanSurvei(db: Pemanggil, id: number, catatan: string, opr: string) {
    const t = await kunciTugas(db, id);
    if (t.status !== 'dikirim') throw new GalatSurvei('Hanya survei yang sudah dikirim yang bisa dikembalikan');
    await db.query(`UPDATE survei_tugas SET status = 'dikembalikan', catatan_tinjau = $2, ditinjau_oleh = $3, ditinjau_pada = now() WHERE id = $1`,
        [id, teks(catatan, 'Catatan perbaikan', 1000, true), opr]);
    return `Survei dikembalikan ke ${t.surveyor}`;
}

export async function batalkanSurvei(db: Pemanggil, id: number, opr: string) {
    const t = await kunciTugas(db, id);
    if (t.status === 'diterima' || t.status === 'batal') throw new GalatSurvei('Tugas ini sudah selesai atau dibatalkan');
    await db.query(`UPDATE survei_tugas SET status = 'batal', ditinjau_oleh = $2, ditinjau_pada = now() WHERE id = $1`, [id, opr]);
    return `Tugas survei ${t.surveyor} dibatalkan`;
}

// ---------- Karyawan (aplikasi kry.) ----------

/** Tugas milik karyawan (tanpa yang dibatalkan): yang perlu dikerjakan dulu. */
export async function tugasKaryawan(db: Pemanggil, karyawanId: number) {
    return (await db.query<{
        id: string; status: string; batas_waktu: string | null; pemohon: string; alamat_agunan: string | null; diminta: number; terunggah: number
    }>(
        `SELECT t.id, t.status, to_char(t.batas_waktu, 'YYYY-MM-DD') AS batas_waktu, a.nama AS pemohon, pa.alamat_agunan,
                (SELECT count(*) FROM survei_tugas_berkas tb WHERE tb.tugas_id = t.id)::int AS diminta,
                (SELECT count(DISTINCT b.jenis_berkas_id) FROM survei_berkas b WHERE b.tugas_id = t.id)::int AS terunggah
           FROM survei_tugas t
           JOIN pengajuan_pinjaman pp ON pp.id = t.pengajuan_id
           JOIN anggota a ON a.id = pp.anggota_id
           LEFT JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
          WHERE t.karyawan_id = $1 AND t.status <> 'batal'
          ORDER BY CASE t.status WHEN 'dikembalikan' THEN 0 WHEN 'ditugaskan' THEN 1 WHEN 'dikerjakan' THEN 1 WHEN 'dikirim' THEN 2 ELSE 3 END,
                   t.batas_waktu NULLS LAST, t.id DESC`, [karyawanId])).rows;
}

/** Rincian tugas untuk surveyor: kontak pemohon dan data agunan saja, tanpa nominal pinjaman atau saldo. */
export async function detailTugasKaryawan(db: Pemanggil, karyawanId: number, id: number) {
    const t = (await db.query<{
        id: string; status: string; batas_waktu: string | null; catatan_admin: string | null; catatan_tinjau: string | null
        taksiran_nilai: string | null; taksiran_dasar: string | null; kondisi: string | null
        pemohon: string; hp: string; alamat_pemohon: string; alamat_agunan: string | null; jenis_sertifikat: string | null
        atas_nama: string | null; luas_tanah: string | null; luas_bangunan: string | null
    }>(
        `SELECT t.id, t.status, to_char(t.batas_waktu, 'YYYY-MM-DD') AS batas_waktu, t.catatan_admin, t.catatan_tinjau,
                t.taksiran_nilai, t.taksiran_dasar, t.kondisi,
                a.nama AS pemohon, a.hp, a.alamat AS alamat_pemohon, pa.alamat_agunan, pa.jenis_sertifikat, pa.atas_nama, pa.luas_tanah, pa.luas_bangunan
           FROM survei_tugas t
           JOIN pengajuan_pinjaman pp ON pp.id = t.pengajuan_id
           JOIN anggota a ON a.id = pp.anggota_id
           LEFT JOIN pinjaman_agunan pa ON pa.pengajuan_id = pp.id
          WHERE t.id = $1 AND t.karyawan_id = $2 AND t.status <> 'batal'`, [id, karyawanId])).rows[0];
    return t ? { ...t, berkas: await berkasTugas(db, id) } : null;
}

async function tugasBisaDiubah(db: Pemanggil, karyawanId: number, tugasId: number) {
    const t = (await db.query<{ status: string }>(
        'SELECT status FROM survei_tugas WHERE id = $1 AND karyawan_id = $2 FOR UPDATE', [tugasId, karyawanId])).rows[0];
    if (!t || t.status === 'batal') throw new GalatSurvei('Tugas survei tidak ada');
    if (!BOLEH_UBAH.includes(t.status)) throw new GalatSurvei(t.status === 'dikirim' ? 'Survei sudah dikirim, menunggu tinjauan admin' : 'Survei sudah selesai');
    return t;
}

/** Unggah satu foto/dokumen. uuid dari HP: unggah ulang (sinyal putus) tidak membuat dobel. */
export async function unggahBerkasSurvei(db: Pemanggil, karyawanId: number, v: {
    tugasId: number; jenisBerkasId: number; isi: Uint8Array; uuid: string; lat?: unknown; lng?: unknown
}) {
    await tugasBisaDiubah(db, karyawanId, v.tugasId);
    const j = (await db.query<{ tipe: string; nama: string }>(
        `SELECT j.tipe, j.nama FROM survei_tugas_berkas tb JOIN survei_jenis_berkas j ON j.id = tb.jenis_berkas_id
          WHERE tb.tugas_id = $1 AND tb.jenis_berkas_id = $2`, [v.tugasId, v.jenisBerkasId])).rows[0];
    if (!j) throw new GalatSurvei('Berkas ini tidak diminta untuk tugas ini');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.uuid)) throw new GalatSurvei('Penanda berkas tidak valid');
    if (!v.isi.length) throw new GalatSurvei('Berkas kosong');
    if (v.isi.length > MAKS_BERKAS_SURVEI) throw new GalatSurvei('Berkas terlalu besar (maksimal 3 MB)');
    const mime = jenisBerkas(v.isi);
    if (!mime || (mime === 'application/pdf' && j.tipe !== 'dokumen')) {
        throw new GalatSurvei(j.tipe === 'dokumen' ? 'Berkas harus foto (JPG/PNG/WEBP) atau PDF' : 'Berkas harus foto (JPG/PNG/WEBP)');
    }
    const [lat, lng] = koordinat(v.lat, v.lng);
    await db.query(
        `INSERT INTO survei_berkas (tugas_id, jenis_berkas_id, isi, mime, lat, lng, uuid_klien) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (uuid_klien) DO NOTHING`, [v.tugasId, v.jenisBerkasId, Buffer.from(v.isi), mime, lat, lng, v.uuid]);
    await db.query("UPDATE survei_tugas SET status = 'dikerjakan' WHERE id = $1 AND status = 'ditugaskan'", [v.tugasId]);
    return `${j.nama} tersimpan`;
}

export async function hapusBerkasSurvei(db: Pemanggil, karyawanId: number, berkasId: number) {
    const b = (await db.query<{ tugas_id: string }>(
        'SELECT b.tugas_id FROM survei_berkas b JOIN survei_tugas t ON t.id = b.tugas_id WHERE b.id = $1 AND t.karyawan_id = $2', [berkasId, karyawanId])).rows[0];
    if (!b) throw new GalatSurvei('Berkas tidak ada');
    await tugasBisaDiubah(db, karyawanId, Number(b.tugas_id));
    await db.query('DELETE FROM survei_berkas WHERE id = $1', [berkasId]);
    return 'Berkas dihapus';
}

/** Simpan isian (draf) atau kirim ke admin. Kirim: taksiran dan dasarnya wajib, semua berkas wajib sudah diunggah. */
export async function simpanSurvei(db: Pemanggil, karyawanId: number, v: {
    tugasId: number; taksiran: string; dasar: string; kondisi: string; lat?: unknown; lng?: unknown
}, kirim: boolean) {
    await tugasBisaDiubah(db, karyawanId, v.tugasId);
    const kondisi = teks(v.kondisi, 'Kondisi agunan', 2000, kirim);
    const dasar = teks(v.dasar, 'Dasar taksiran', 2000, kirim);
    const kosong = !String(v.taksiran ?? '').replace(/[^\d]/g, '');
    const taksiran = kirim || !kosong ? rupiahTeks(v.taksiran, 'Taksiran harga agunan') : null;
    if (kirim) {
        const kurang = (await db.query<{ nama: string }>(
            `SELECT j.nama FROM survei_tugas_berkas tb JOIN survei_jenis_berkas j ON j.id = tb.jenis_berkas_id
              WHERE tb.tugas_id = $1 AND tb.wajib AND NOT EXISTS (SELECT 1 FROM survei_berkas b WHERE b.tugas_id = tb.tugas_id AND b.jenis_berkas_id = tb.jenis_berkas_id)
              ORDER BY j.urut`, [v.tugasId])).rows;
        if (kurang.length) throw new GalatSurvei(`Berkas wajib belum lengkap: ${kurang.map((k) => k.nama).join(', ')}`);
    }
    const [lat, lng] = koordinat(v.lat, v.lng);
    await db.query(
        `UPDATE survei_tugas SET taksiran_nilai = $2, taksiran_dasar = $3, kondisi = $4,
                status = CASE WHEN $5 THEN 'dikirim' ELSE 'dikerjakan' END,
                dikirim_pada = CASE WHEN $5 THEN now() ELSE dikirim_pada END,
                kunjungan_lat = COALESCE($6, kunjungan_lat), kunjungan_lng = COALESCE($7, kunjungan_lng)
          WHERE id = $1`, [v.tugasId, taksiran, dasar, kondisi, kirim, lat, lng]);
    return kirim ? 'Survei dikirim ke admin' : 'Isian disimpan';
}

/** Isi berkas survei: untuk admin (tanpa karyawanId) atau pemilik tugas. */
export async function bacaBerkasSurvei(db: Pemanggil, berkasId: number, karyawanId?: number) {
    return (await db.query<{ isi: Buffer; mime: string }>(
        `SELECT b.isi, b.mime FROM survei_berkas b JOIN survei_tugas t ON t.id = b.tugas_id
          WHERE b.id = $1 AND ($2::bigint IS NULL OR t.karyawan_id = $2)`, [berkasId, karyawanId ?? null])).rows[0] ?? null;
}
