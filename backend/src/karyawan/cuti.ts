import type { Db } from '../db.ts';
import { bacaPengaturanGaji } from '../gaji/pengaturan.ts';
import { jenisBerkas } from './survei.ts';

// Cuti dan izin karyawan (aplikasi kry.): karyawan mengajukan, admin menyetujui/menolak (Kepegawaian → Cuti Karyawan).
// Yang disetujui mengisi kode gaji_hadir untuk hari kerja dalam rentang bila periodenya masih draf (menimpa isian lain);
// bila periodenya belum dibuka, Isi hari kosong (gaji/periode.ts) yang mengisinya. Periode final tidak bisa diubah, jadi
// persetujuan/pembatalan yang menyentuh periode final ditolak. Hari istirahat (Minggu, juga Sabtu bila 5 hari kerja) tidak diisi.

type Pemanggil = Pick<Db, 'query'>;

export class GalatCuti extends Error {}

export type JenisCuti = 'ANN' | 'MED' | 'MAT' | 'UNP';
export const JENIS_CUTI: Record<JenisCuti, string> = { ANN: 'Cuti tahunan', MED: 'Sakit', MAT: 'Cuti melahirkan', UNP: 'Izin tanpa upah' };
export const LABEL_STATUS_CUTI: Record<string, string> = { menunggu: 'Menunggu', disetujui: 'Disetujui', ditolak: 'Ditolak', batal: 'Dibatalkan' };
export const MAKS_LAMPIRAN_CUTI = 3 * 1024 * 1024;
const TGL = /^\d{4}-\d{2}-\d{2}$/;
const MAKS_HARI = 92;           // satu pengajuan paling lama ±3 bulan (cuti melahirkan)
const MUNDUR_HARI = 30;         // sakit boleh diajukan setelah terjadi, paling lama 30 hari ke belakang

/** Hari kerja (bukan hari istirahat menurut Pengaturan Gaji) dalam rentang, 'YYYY-MM-DD'. */
export async function hariKerja(db: Pemanggil, dari: string, sampai: string) {
    const libur = (await bacaPengaturanGaji(db)).hariKerjaSeminggu === 5 ? [0, 6] : [0];
    return (await db.query<{ t: string }>(
        `SELECT d::date::text AS t FROM generate_series($1::date, $2::date, interval '1 day') d WHERE EXTRACT(DOW FROM d) <> ALL($3::int[]) ORDER BY d`,
        [dari, sampai, libur])).rows.map((r) => r.t);
}

/** Hak, terpakai (disetujui + menunggu), dan sisa cuti tahunan dalam satu tahun kalender (menurut tanggal mulai cuti). */
export async function sisaCutiTahunan(db: Pemanggil, karyawanId: number, tahun: number, kecualiId?: number) {
    const hak = (await bacaPengaturanGaji(db)).hakCutiTahunan;
    const terpakai = Number((await db.query<{ n: string }>(
        `SELECT COALESCE(sum(hari_kerja), 0) AS n FROM cuti_karyawan
          WHERE karyawan_id = $1 AND jenis = 'ANN' AND status IN ('menunggu', 'disetujui') AND EXTRACT(YEAR FROM dari) = $2 AND id <> $3`,
        [karyawanId, tahun, kecualiId ?? 0])).rows[0].n);
    return { hak, terpakai, sisa: Math.max(0, hak - terpakai) };
}

// ---------- Karyawan ----------

export async function ajukanCuti(db: Pemanggil, karyawanId: number, v: {
    jenis: string; dari: string; sampai: string; alasan: string; lampiran?: Uint8Array | null
}) {
    if (!(v.jenis in JENIS_CUTI)) throw new GalatCuti('Pilih jenis cuti/izin');
    const jenis = v.jenis as JenisCuti;
    if (!TGL.test(v.dari) || !TGL.test(v.sampai)) throw new GalatCuti('Tanggal mulai dan sampai wajib diisi');
    if (v.sampai < v.dari) throw new GalatCuti('Tanggal sampai tidak boleh sebelum tanggal mulai');
    const r = (await db.query<{ hari: number; mundur: number }>(
        `SELECT ($2::date - $1::date + 1) AS hari, ((now() AT TIME ZONE 'Asia/Jakarta')::date - $1::date) AS mundur`, [v.dari, v.sampai])).rows[0];
    if (r.hari > MAKS_HARI) throw new GalatCuti(`Satu pengajuan paling lama ${MAKS_HARI} hari`);
    if (r.mundur > MUNDUR_HARI) throw new GalatCuti(`Tanggal mulai paling lama ${MUNDUR_HARI} hari yang lalu`);
    const alasan = v.alasan.trim();
    if (!alasan) throw new GalatCuti('Alasan wajib diisi');
    if (alasan.length > 500) throw new GalatCuti('Alasan maksimal 500 karakter');
    let mime: string | null = null;
    if (v.lampiran?.length) {
        if (v.lampiran.length > MAKS_LAMPIRAN_CUTI) throw new GalatCuti('Lampiran terlalu besar (maksimal 3 MB)');
        mime = jenisBerkas(v.lampiran);
        if (!mime) throw new GalatCuti('Lampiran harus foto (JPG/PNG/WEBP) atau PDF');
    } else if (jenis === 'MED') throw new GalatCuti('Izin sakit wajib melampirkan surat dokter');

    // Kunci akun karyawan supaya dua pengajuan bersamaan tidak lolos cek tumpang tindih / sisa cuti.
    await db.query('SELECT 1 FROM karyawan_akun WHERE karyawan_id = $1 FOR UPDATE', [karyawanId]);
    const hari = await hariKerja(db, v.dari, v.sampai);
    if (!hari.length) throw new GalatCuti('Rentang ini hanya berisi hari libur');
    const bentrok = (await db.query<{ dari: string; sampai: string }>(
        `SELECT dari::text, sampai::text FROM cuti_karyawan
          WHERE karyawan_id = $1 AND status IN ('menunggu', 'disetujui') AND dari <= $3 AND sampai >= $2 LIMIT 1`, [karyawanId, v.dari, v.sampai])).rows[0];
    if (bentrok) throw new GalatCuti(`Bertabrakan dengan pengajuan ${bentrok.dari} s/d ${bentrok.sampai}`);
    if (jenis === 'ANN') {
        const s = await sisaCutiTahunan(db, karyawanId, Number(v.dari.slice(0, 4)));
        if (hari.length > s.sisa) throw new GalatCuti(`Sisa cuti tahunan ${v.dari.slice(0, 4)} tinggal ${s.sisa} hari, diajukan ${hari.length} hari kerja`);
    }
    const id = (await db.query<{ id: string }>(
        `INSERT INTO cuti_karyawan (karyawan_id, jenis, dari, sampai, hari_kerja, alasan) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [karyawanId, jenis, v.dari, v.sampai, hari.length, alasan])).rows[0].id;
    if (mime) await db.query('INSERT INTO cuti_karyawan_lampiran (cuti_id, isi, mime) VALUES ($1, $2, $3)', [id, Buffer.from(v.lampiran!), mime]);
    return `${JENIS_CUTI[jenis]} ${hari.length} hari kerja diajukan, menunggu persetujuan admin`;
}

/** Karyawan membatalkan pengajuannya sendiri selama belum diputus. */
export async function batalkanCutiKaryawan(db: Pemanggil, karyawanId: number, id: number) {
    const r = await db.query(
        `UPDATE cuti_karyawan SET status = 'batal', diputus_pada = now(), diputus_oleh = 'karyawan' WHERE id = $1 AND karyawan_id = $2 AND status = 'menunggu'`,
        [id, karyawanId]);
    if (!r.rowCount) throw new GalatCuti('Pengajuan tidak ada atau sudah diputus admin');
    return 'Pengajuan dibatalkan';
}

export interface BarisCuti {
    id: string; karyawan_id: string; kode: string; nama: string; jenis: JenisCuti; dari: string; sampai: string; hari_kerja: number; alasan: string | null
    status: string; alasan_tolak: string | null; diajukan_pada: string; diputus_oleh: string | null; ada_lampiran: boolean
}
const KOLOM = `c.id, c.karyawan_id, k.kode, k.nama, c.jenis, c.dari::text AS dari, c.sampai::text AS sampai, c.hari_kerja, c.alasan, c.status, c.alasan_tolak,
    to_char(c.diajukan_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS diajukan_pada, c.diputus_oleh,
    EXISTS (SELECT 1 FROM cuti_karyawan_lampiran l WHERE l.cuti_id = c.id) AS ada_lampiran`;

export async function daftarCutiKaryawan(db: Pemanggil, karyawanId: number, batas = 50) {
    return (await db.query<BarisCuti>(
        `SELECT ${KOLOM} FROM cuti_karyawan c JOIN karyawan k ON k.id = c.karyawan_id WHERE c.karyawan_id = $1 ORDER BY c.dari DESC, c.id DESC LIMIT $2`,
        [karyawanId, batas])).rows;
}

// ---------- Admin ----------

/** Yang menunggu dulu, lalu terbaru. */
export async function daftarCutiAdmin(db: Pemanggil, batas = 200) {
    return (await db.query<BarisCuti>(
        `SELECT ${KOLOM} FROM cuti_karyawan c JOIN karyawan k ON k.id = c.karyawan_id
          ORDER BY (c.status = 'menunggu') DESC, c.diajukan_pada DESC LIMIT $1`, [batas])).rows;
}

async function kunciCuti(db: Pemanggil, id: number) {
    const c = (await db.query<{ karyawan_id: string; jenis: JenisCuti; dari: string; sampai: string; status: string; nama: string }>(
        `SELECT c.karyawan_id, c.jenis, c.dari::text AS dari, c.sampai::text AS sampai, c.status, k.nama
           FROM cuti_karyawan c JOIN karyawan k ON k.id = c.karyawan_id WHERE c.id = $1 FOR UPDATE OF c`, [id])).rows[0];
    if (!c) throw new GalatCuti('Pengajuan cuti tidak ada');
    return c;
}

/** Periode gaji yang beririsan dengan rentang; ditolak bila ada yang final (kehadirannya terkunci). Mengunci periode draf. */
async function periodeTerkait(db: Pemanggil, dari: string, sampai: string) {
    const p = (await db.query<{ id: string; periode: string; dari: string; sampai: string; status: string }>(
        `SELECT id, periode, dari::text, sampai::text, status FROM gaji_periode WHERE dari <= $2 AND sampai >= $1 ORDER BY dari FOR UPDATE`, [dari, sampai])).rows;
    const final = p.find((x) => x.status === 'final');
    if (final) throw new GalatCuti(`Periode gaji ${final.periode} sudah final; buka kembali periodenya dulu di Penggajian`);
    return p;
}

export async function setujuiCuti(db: Pemanggil, id: number, opr: string) {
    const c = await kunciCuti(db, id);
    if (c.status !== 'menunggu') throw new GalatCuti('Pengajuan ini sudah diputus');
    const periode = await periodeTerkait(db, c.dari, c.sampai);
    const hari = await hariKerja(db, c.dari, c.sampai);
    let terisi = 0;
    for (const p of periode) {
        const t = hari.filter((h) => h >= p.dari && h <= p.sampai);
        if (!t.length) continue;
        terisi += (await db.query(
            `INSERT INTO gaji_hadir (periode_id, karyawan_id, tanggal, kode) SELECT $1, $2, x::date, $4 FROM unnest($3::text[]) x
             ON CONFLICT (periode_id, karyawan_id, tanggal) DO UPDATE SET kode = EXCLUDED.kode`, [p.id, c.karyawan_id, t, c.jenis])).rowCount ?? 0;
    }
    await db.query(`UPDATE cuti_karyawan SET status = 'disetujui', diputus_oleh = $2, diputus_pada = now() WHERE id = $1`, [id, opr]);
    return `${JENIS_CUTI[c.jenis]} ${c.nama} disetujui${terisi ? `; ${terisi} hari kehadiran terisi ${c.jenis}` : ''}`;
}

export async function tolakCuti(db: Pemanggil, id: number, alasan: string, opr: string) {
    const c = await kunciCuti(db, id);
    if (c.status !== 'menunggu') throw new GalatCuti('Pengajuan ini sudah diputus');
    const a = alasan.trim();
    if (!a) throw new GalatCuti('Alasan penolakan wajib diisi');
    await db.query(`UPDATE cuti_karyawan SET status = 'ditolak', alasan_tolak = $2, diputus_oleh = $3, diputus_pada = now() WHERE id = $1`, [id, a.slice(0, 500), opr]);
    return `${JENIS_CUTI[c.jenis]} ${c.nama} ditolak`;
}

/** Batalkan cuti yang sudah disetujui (mis. karyawan tetap masuk): kode cuti di periode draf dikosongkan lagi untuk diisi ulang. */
export async function batalkanCutiAdmin(db: Pemanggil, id: number, opr: string) {
    const c = await kunciCuti(db, id);
    if (c.status !== 'disetujui') throw new GalatCuti('Hanya cuti yang sudah disetujui yang bisa dibatalkan admin');
    await periodeTerkait(db, c.dari, c.sampai);
    const r = await db.query(
        `DELETE FROM gaji_hadir h USING gaji_periode p WHERE p.id = h.periode_id AND p.status = 'draf'
            AND h.karyawan_id = $1 AND h.tanggal BETWEEN $2 AND $3 AND h.kode = $4`, [c.karyawan_id, c.dari, c.sampai, c.jenis]);
    await db.query(`UPDATE cuti_karyawan SET status = 'batal', diputus_oleh = $2, diputus_pada = now() WHERE id = $1`, [id, opr]);
    return `${JENIS_CUTI[c.jenis]} ${c.nama} dibatalkan${r.rowCount ? `; ${r.rowCount} hari kehadiran dikosongkan (isi ulang di Absensi Karyawan)` : ''}`;
}

/** Lampiran cuti: admin (tanpa karyawanId) atau pemilik pengajuan. */
export async function bacaLampiranCuti(db: Pemanggil, cutiId: number, karyawanId?: number) {
    return (await db.query<{ isi: Buffer; mime: string }>(
        `SELECT l.isi, l.mime FROM cuti_karyawan_lampiran l JOIN cuti_karyawan c ON c.id = l.cuti_id
          WHERE l.cuti_id = $1 AND ($2::bigint IS NULL OR c.karyawan_id = $2)`, [cutiId, karyawanId ?? null])).rows[0] ?? null;
}

/** Untuk gaji/periode.ts isiHadirKosong: cuti disetujui pada hari kerja yang masih kosong di periode draf. */
export async function isiCutiDisetujui(db: Pemanggil, p: { id: string | number; dari: string; sampai: string }, karyawanId?: string | number | null) {
    const libur = (await bacaPengaturanGaji(db)).hariKerjaSeminggu === 5 ? [0, 6] : [0];
    // Tabel cuti belum dipasang (anggota:pasang): lewati tanpa membatalkan transaksi (cek dulu, bukan menangkap galat).
    if (!(await db.query("SELECT to_regclass('cuti_karyawan') AS t")).rows[0].t) return 0;
    return (await db.query(
        `INSERT INTO gaji_hadir (periode_id, karyawan_id, tanggal, kode)
         SELECT $1, c.karyawan_id, d::date, c.jenis
           FROM cuti_karyawan c CROSS JOIN generate_series(GREATEST(c.dari, $2::date), LEAST(c.sampai, $3::date), interval '1 day') d
          WHERE c.status = 'disetujui' AND c.dari <= $3 AND c.sampai >= $2 AND EXTRACT(DOW FROM d) <> ALL($4::int[])
            AND ($5::bigint IS NULL OR c.karyawan_id = $5)
         ON CONFLICT DO NOTHING`, [p.id, p.dari, p.sampai, libur, karyawanId ?? null])).rowCount ?? 0;
}
