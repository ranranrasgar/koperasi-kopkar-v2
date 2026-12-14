import crypto from 'node:crypto';
import type { Db } from '../db.ts';
import { jenisFoto } from '../anggota/foto.ts';

// Absensi karyawan koperasi (aplikasi kry.): selfie + lokasi dari HP, atau QR karyawan yang dipindai di admin.
// Satu baris absensi_karyawan per karyawan per hari: absen pertama = masuk, berikutnya (lewat 5 menit) = pulang, setelah itu
// hanya memberi tahu. Absen di luar radius lokasi kantor atau dengan lokasi kurang akurat ditolak. Keterlambatan hanya dicatat.

type Pemanggil = Pick<Db, 'query'>;

const JKT = "AT TIME ZONE 'Asia/Jakarta'";
const HARI = `(now() ${JKT})::date`;
const JEDA_DETIK = 300; // absen ulang dalam 5 menit dianggap tidak sengaja
const JAM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAKS_FOTO_ABSEN = 1024 * 1024; // selfie dikompres di HP (±100 KB)
export const DETIK_QR_KARYAWAN = 300;
const AWALAN_QR = 'KOPKARKRY1:';

export class GalatAbsenKaryawan extends Error {}

// ---------- Pengaturan (pengaturan_web kunci 'absensi', JSON) ----------

export interface PengaturanAbsen {
    jamMasuk: string           // HH:MM, dasar keterlambatan
    toleransiMenit: number     // telat dicatat bila masuk lewat jam masuk + toleransi
    akurasiMaksM: number       // akurasi GPS terburuk yang diterima (meter)
    simpanFotoHari: number     // lama simpan foto selfie
}
export const PENGATURAN_ABSEN_BAWAAN: PengaturanAbsen = { jamMasuk: '08:00', toleransiMenit: 10, akurasiMaksM: 100, simpanFotoHari: 3 };
const KUNCI = 'absensi';

export async function bacaPengaturanAbsen(db: Pemanggil): Promise<PengaturanAbsen> {
    const r = (await db.query<{ nilai: string }>('SELECT nilai FROM pengaturan_web WHERE kunci = $1', [KUNCI])).rows[0];
    let isi: Partial<PengaturanAbsen> = {};
    try { isi = r ? JSON.parse(r.nilai) : {}; } catch { isi = {}; }
    return {
        jamMasuk: typeof isi.jamMasuk === 'string' && JAM.test(isi.jamMasuk) ? isi.jamMasuk : PENGATURAN_ABSEN_BAWAAN.jamMasuk,
        toleransiMenit: Number.isInteger(isi.toleransiMenit) ? isi.toleransiMenit! : PENGATURAN_ABSEN_BAWAAN.toleransiMenit,
        akurasiMaksM: Number.isInteger(isi.akurasiMaksM) ? isi.akurasiMaksM! : PENGATURAN_ABSEN_BAWAAN.akurasiMaksM,
        simpanFotoHari: Number.isInteger(isi.simpanFotoHari) ? isi.simpanFotoHari! : PENGATURAN_ABSEN_BAWAAN.simpanFotoHari,
    };
}

export async function simpanPengaturanAbsen(db: Pemanggil, isi: Record<string, string>, opr: string): Promise<PengaturanAbsen> {
    const bulat = (k: string, label: string, min: number, maks: number) => {
        const v = Number(String(isi[k] ?? '').trim());
        if (!Number.isInteger(v) || v < min || v > maks) throw new GalatAbsenKaryawan(`${label} harus bilangan bulat ${min} sampai ${maks}`);
        return v;
    };
    const jamMasuk = String(isi.jamMasuk ?? '').trim();
    if (!JAM.test(jamMasuk)) throw new GalatAbsenKaryawan('Jam masuk tidak valid (JJ:MM)');
    const hasil: PengaturanAbsen = {
        jamMasuk,
        toleransiMenit: bulat('toleransiMenit', 'Toleransi telat', 0, 240),
        akurasiMaksM: bulat('akurasiMaksM', 'Akurasi lokasi maksimal', 10, 1000),
        simpanFotoHari: bulat('simpanFotoHari', 'Lama simpan foto', 1, 365),
    };
    await db.query(`INSERT INTO pengaturan_web (kunci, nilai, diubah_pada, diubah_oleh) VALUES ($1, $2, now(), $3)
        ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai, diubah_pada = now(), diubah_oleh = EXCLUDED.diubah_oleh`,
    [KUNCI, JSON.stringify(hasil), opr.slice(0, 50)]);
    return hasil;
}

// ---------- Lokasi kantor ----------

export interface LokasiAbsen { id: string; nama: string; lat: number; lng: number; radius_m: number; aktif: boolean }

export async function daftarLokasi(db: Pemanggil, hanyaAktif = false): Promise<LokasiAbsen[]> {
    return (await db.query<LokasiAbsen>(
        `SELECT id, nama, lat::float8 AS lat, lng::float8 AS lng, radius_m, aktif FROM absensi_lokasi ${hanyaAktif ? 'WHERE aktif' : ''} ORDER BY nama`)).rows;
}

export async function simpanLokasi(db: Pemanggil, i: { id?: number; nama: string; lat: string; lng: string; radius: string; aktif: boolean }, opr: string) {
    const nama = i.nama.trim();
    if (!nama || nama.length > 100) throw new GalatAbsenKaryawan('Nama lokasi wajib diisi (maks. 100 karakter)');
    const lat = Number(i.lat.trim().replace(',', '.')), lng = Number(i.lng.trim().replace(',', '.')), radius = Number(i.radius.trim());
    if (!i.lat.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90) throw new GalatAbsenKaryawan('Latitude harus -90 sampai 90');
    if (!i.lng.trim() || !Number.isFinite(lng) || lng < -180 || lng > 180) throw new GalatAbsenKaryawan('Longitude harus -180 sampai 180');
    if (!Number.isInteger(radius) || radius < 10 || radius > 5000) throw new GalatAbsenKaryawan('Radius harus bilangan bulat 10 sampai 5000 meter');
    const nilai = [nama, lat, lng, radius, i.aktif, opr.slice(0, 50)];
    if (i.id) {
        const r = await db.query(`UPDATE absensi_lokasi SET nama = $1, lat = $2, lng = $3, radius_m = $4, aktif = $5, diubah_oleh = $6, diubah_pada = now()
            WHERE id = $7`, [...nilai, i.id]);
        if (!r.rowCount) throw new GalatAbsenKaryawan('Lokasi tidak ditemukan');
        return `Lokasi absen ${nama} disimpan`;
    }
    await db.query('INSERT INTO absensi_lokasi (nama, lat, lng, radius_m, aktif, diubah_oleh) VALUES ($1, $2, $3, $4, $5, $6)', nilai);
    return `Lokasi absen ${nama} ditambahkan`;
}

/** Jarak dua titik di permukaan bumi (haversine), meter dibulatkan. */
export function jarakMeter(lat1: number, lng1: number, lat2: number, lng2: number) {
    const rad = (d: number) => (d * Math.PI) / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return Math.round(2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a))));
}

// ---------- Mencatat absen ----------

export const hashPerangkat = (penanda: string) => crypto.createHash('sha256').update(penanda).digest('hex');

interface Posisi { lat: number; lng: number; akurasi: number; jarak: number; lokasiId: string }
export type HasilAbsenKaryawan = { jenis: 'masuk' | 'pulang' | 'sudah'; pesan: string; absensiId: string };

/** Inti pencatatan masuk/pulang, dipakai absen selfie dan QR karyawan. Dijalankan di dalam transaksi. */
async function catat(db: Pemanggil, karyawanId: number, sumber: 'selfie' | 'qr', posisi: Posisi | null, tanda: string[]): Promise<HasilAbsenKaryawan> {
    const atur = await bacaPengaturanAbsen(db);
    const p = posisi ? [posisi.lat, posisi.lng, posisi.akurasi, posisi.jarak, posisi.lokasiId] : [null, null, null, null, null];
    const masuk = await db.query<{ id: string; pukul: string; telat: number }>(
        `INSERT INTO absensi_karyawan (karyawan_id, tanggal, masuk, masuk_sumber, masuk_lat, masuk_lng, masuk_akurasi_m, masuk_jarak_m, masuk_lokasi_id, telat_menit, tanda)
         SELECT $1, ${HARI}, now(), $2, $3, $4, $5, $6, $7, CASE WHEN m > $9 THEN m ELSE 0 END, $10
           FROM (SELECT GREATEST(0, floor(extract(epoch FROM ((now() ${JKT})::time - $8::time)) / 60))::int AS m) t
         ON CONFLICT (karyawan_id, tanggal) DO NOTHING
         RETURNING id, to_char(masuk ${JKT}, 'HH24:MI') AS pukul, telat_menit AS telat`,
        [karyawanId, sumber, ...p, atur.jamMasuk, atur.toleransiMenit, tanda]);
    if (masuk.rowCount) {
        const m = masuk.rows[0];
        return { jenis: 'masuk', absensiId: m.id, pesan: `Masuk pukul ${m.pukul}${m.telat ? `, terlambat ${m.telat} menit` : ''}` };
    }
    const pulang = await db.query<{ id: string; pukul: string }>(
        `UPDATE absensi_karyawan SET pulang = now(), pulang_sumber = $2, pulang_lat = $3, pulang_lng = $4, pulang_akurasi_m = $5,
                pulang_jarak_m = $6, pulang_lokasi_id = $7, tanda = ARRAY(SELECT DISTINCT unnest(tanda || $8::text[]))
          WHERE karyawan_id = $1 AND tanggal = ${HARI} AND pulang IS NULL AND masuk <= now() - make_interval(secs => $9)
         RETURNING id, to_char(pulang ${JKT}, 'HH24:MI') AS pukul`, [karyawanId, sumber, ...p, tanda, JEDA_DETIK]);
    if (pulang.rowCount) return { jenis: 'pulang', absensiId: pulang.rows[0].id, pesan: `Pulang pukul ${pulang.rows[0].pukul}` };
    const r = (await db.query<{ id: string; masuk: string; pulang: string | null }>(
        `SELECT id, to_char(masuk ${JKT}, 'HH24:MI') AS masuk, to_char(pulang ${JKT}, 'HH24:MI') AS pulang
           FROM absensi_karyawan WHERE karyawan_id = $1 AND tanggal = ${HARI}`, [karyawanId])).rows[0];
    return { jenis: 'sudah', absensiId: r.id, pesan: `Sudah absen hari ini: masuk ${r.masuk}, pulang ${r.pulang ?? 'belum (tunggu 5 menit setelah masuk)'}` };
}

/**
 * Absen dari aplikasi karyawan: lokasi wajib di dalam radius lokasi kantor aktif dengan akurasi cukup, selfie JPG/PNG/WEBP.
 * `penanda` = penanda acak HP (cookie); HP pertama yang dipakai menjadi HP terdaftar, HP lain diberi tanda perangkat_baru.
 */
export async function absenSelfie(db: Pemanggil, i: { karyawanId: number; lat: number; lng: number; akurasi: number; foto: Uint8Array; penanda: string }) {
    if (![i.lat, i.lng, i.akurasi].every(Number.isFinite) || Math.abs(i.lat) > 90 || Math.abs(i.lng) > 180 || i.akurasi < 0) {
        throw new GalatAbsenKaryawan('Lokasi tidak terbaca. Nyalakan lokasi (GPS) lalu coba lagi.');
    }
    const mime = jenisFoto(i.foto);
    if (!mime || i.foto.length > MAKS_FOTO_ABSEN) throw new GalatAbsenKaryawan('Foto selfie tidak terbaca. Ambil ulang fotonya.');
    const atur = await bacaPengaturanAbsen(db);
    const akurasi = Math.round(i.akurasi);
    if (akurasi > atur.akurasiMaksM) {
        throw new GalatAbsenKaryawan(`Lokasi kurang akurat (±${akurasi} m, batas ${atur.akurasiMaksM} m). Nyalakan GPS/lokasi akurat, tunggu sebentar, lalu coba lagi.`);
    }
    const lokasi = await daftarLokasi(db, true);
    if (!lokasi.length) throw new GalatAbsenKaryawan('Lokasi kantor belum diatur admin. Hubungi admin koperasi.');
    const dekat = lokasi.map((l) => ({ l, jarak: jarakMeter(i.lat, i.lng, l.lat, l.lng) })).sort((a, b) => (a.jarak - a.l.radius_m) - (b.jarak - b.l.radius_m))[0];
    if (dekat.jarak > dekat.l.radius_m) {
        throw new GalatAbsenKaryawan(`Anda di luar area absen: ${dekat.jarak} m dari ${dekat.l.nama} (batas ${dekat.l.radius_m} m).`);
    }

    // HP terdaftar: dikunci bersama akun supaya dua absen bersamaan tidak sama-sama mendaftarkan HP.
    const hash = hashPerangkat(i.penanda);
    const akun = (await db.query<{ perangkat_hash: string | null }>('SELECT perangkat_hash FROM karyawan_akun WHERE karyawan_id = $1 FOR UPDATE', [i.karyawanId])).rows[0];
    if (!akun) throw new GalatAbsenKaryawan('Akun tidak ditemukan');
    if (!akun.perangkat_hash) await db.query('UPDATE karyawan_akun SET perangkat_hash = $2, perangkat_pada = now() WHERE karyawan_id = $1', [i.karyawanId, hash]);
    const tanda = akun.perangkat_hash && akun.perangkat_hash !== hash ? ['perangkat_baru'] : [];

    const h = await catat(db, i.karyawanId, 'selfie', { lat: i.lat, lng: i.lng, akurasi, jarak: dekat.jarak, lokasiId: dekat.l.id }, tanda);
    if (h.jenis !== 'sudah') {
        await db.query('INSERT INTO absensi_karyawan_foto (absensi_id, jenis, isi, mime) VALUES ($1, $2, $3, $4)', [h.absensiId, h.jenis, Buffer.from(i.foto), mime]);
    }
    return { ...h, pesan: tanda.length && h.jenis !== 'sudah' ? `${h.pesan}. HP ini bukan HP terdaftar: admin akan meninjau absen ini.` : h.pesan };
}

/** Status absen hari ini untuk aplikasi karyawan. */
export async function absenHariIni(db: Pemanggil, karyawanId: number) {
    return (await db.query<{ masuk: string; pulang: string | null; telat_menit: number }>(
        `SELECT to_char(masuk ${JKT}, 'HH24:MI') AS masuk, to_char(pulang ${JKT}, 'HH24:MI') AS pulang, telat_menit
           FROM absensi_karyawan WHERE karyawan_id = $1 AND tanggal = ${HARI}`, [karyawanId])).rows[0] ?? null;
}

/** Absen karyawan bulan berjalan (zona Jakarta), terbaru dulu, untuk beranda dan riwayat aplikasi karyawan. */
export async function absenBulanIni(db: Pemanggil, karyawanId: number) {
    return (await db.query<{ tanggal: string; masuk: string; pulang: string | null; telat_menit: number; masuk_sumber: string }>(
        `SELECT to_char(tanggal, 'YYYY-MM-DD') AS tanggal, to_char(masuk ${JKT}, 'HH24:MI') AS masuk,
                to_char(pulang ${JKT}, 'HH24:MI') AS pulang, telat_menit, masuk_sumber
           FROM absensi_karyawan
          WHERE karyawan_id = $1 AND tanggal >= date_trunc('month', ${HARI})::date
          ORDER BY tanggal DESC`, [karyawanId])).rows;
}

// ---------- QR karyawan (dipindai di admin) ----------

/** QR absen karyawan, berlaku 5 menit. Hanya berisi token acak. */
export async function buatQrKaryawan(db: Pemanggil, karyawanId: number) {
    await db.query('DELETE FROM qr_karyawan WHERE berlaku_sampai < now()');
    const token = crypto.randomBytes(16).toString('base64url');
    await db.query('INSERT INTO qr_karyawan (token, karyawan_id, berlaku_sampai) VALUES ($1, $2, now() + make_interval(secs => $3))', [token, karyawanId, DETIK_QR_KARYAWAN]);
    return { teks: `${AWALAN_QR}${token}`, detik: DETIK_QR_KARYAWAN };
}

export const qrKaryawan = (teks: string) => teks.trim().startsWith(AWALAN_QR);

/** Catat absen dari QR karyawan yang dipindai petugas. `sudah` berarti tidak ada yang berubah. */
export async function absenQrKaryawan(db: Pemanggil, teks: string) {
    const token = new RegExp(`^${AWALAN_QR}([A-Za-z0-9_-]{22})$`).exec(teks.trim())?.[1];
    const k = token ? (await db.query<{ id: string; kode: string; nama: string; aktif: boolean }>(
        `SELECT k.id, k.kode, k.nama, k.aktif FROM qr_karyawan q JOIN karyawan k ON k.id = q.karyawan_id
          WHERE q.token = $1 AND q.berlaku_sampai > now()`, [token])).rows[0] : undefined;
    if (!k) throw new GalatAbsenKaryawan('QR karyawan tidak dikenal atau sudah kedaluwarsa. Minta karyawan membuka QR baru.');
    if (!k.aktif) throw new GalatAbsenKaryawan(`${k.nama} tidak aktif`);
    const h = await catat(db, Number(k.id), 'qr', null, []);
    return { kode: k.kode, nama: k.nama, pesan: `${k.nama}: ${h.pesan[0].toLowerCase()}${h.pesan.slice(1)}`, sudah: h.jenis === 'sudah' };
}

// ---------- Admin: tinjau, koreksi, hapus ----------

export async function tinjauAbsenKaryawan(db: Pemanggil, id: number, opr: string) {
    const r = await db.query<{ nama: string; tanggal: string }>(
        `UPDATE absensi_karyawan s SET ditinjau_oleh = $2, ditinjau_pada = now() FROM karyawan k
          WHERE k.id = s.karyawan_id AND s.id = $1 RETURNING k.nama, to_char(s.tanggal, 'YYYY-MM-DD') AS tanggal`, [id, opr.slice(0, 50)]);
    if (!r.rowCount) throw new GalatAbsenKaryawan('Data absensi tidak ditemukan');
    return `Absensi ${r.rows[0].nama} ${r.rows[0].tanggal} ditandai sudah ditinjau`;
}

/** Koreksi jam masuk dan pulang (zona Asia/Jakarta); pulang kosong = belum pulang. Keterlambatan dihitung ulang. */
export async function ubahAbsenKaryawan(db: Pemanggil, id: number, masuk: string, pulang: string) {
    if (!JAM.test(masuk)) throw new GalatAbsenKaryawan('Jam masuk tidak valid');
    if (pulang && !JAM.test(pulang)) throw new GalatAbsenKaryawan('Jam pulang tidak valid');
    if (pulang && pulang < masuk) throw new GalatAbsenKaryawan('Jam pulang tidak boleh sebelum jam masuk');
    const atur = await bacaPengaturanAbsen(db);
    const r = await db.query<{ nama: string; tanggal: string }>(
        `UPDATE absensi_karyawan s SET masuk = (s.tanggal + $2::time) ${JKT},
                pulang = (s.tanggal + $3::time) ${JKT}, pulang_sumber = CASE WHEN $3::time IS NULL THEN NULL ELSE COALESCE(s.pulang_sumber, 'admin') END,
                telat_menit = CASE WHEN m > $5 THEN m ELSE 0 END
           FROM karyawan k, (SELECT GREATEST(0, floor(extract(epoch FROM ($2::time - $4::time)) / 60))::int AS m) t
          WHERE k.id = s.karyawan_id AND s.id = $1
         RETURNING k.nama, to_char(s.tanggal, 'YYYY-MM-DD') AS tanggal`, [id, masuk, pulang || null, atur.jamMasuk, atur.toleransiMenit]);
    if (!r.rowCount) throw new GalatAbsenKaryawan('Data absensi tidak ditemukan');
    return `Absensi ${r.rows[0].nama} ${r.rows[0].tanggal} diubah: masuk ${masuk}, pulang ${pulang || 'belum'}`;
}

export async function hapusAbsenKaryawan(db: Pemanggil, id: number) {
    const r = await db.query<{ nama: string; tanggal: string }>(
        `DELETE FROM absensi_karyawan s USING karyawan k WHERE k.id = s.karyawan_id AND s.id = $1
         RETURNING k.nama, to_char(s.tanggal, 'YYYY-MM-DD') AS tanggal`, [id]);
    if (!r.rowCount) throw new GalatAbsenKaryawan('Data absensi tidak ditemukan');
    return `Absensi ${r.rows[0].nama} ${r.rows[0].tanggal} dihapus`;
}

/**
 * Hapus foto selfie yang melewati lama simpan. Foto absensi bertanda yang belum ditinjau ditahan; setelah ditinjau,
 * lama simpan dihitung dari waktu tinjau. Mengembalikan jumlah foto yang dihapus.
 */
export async function hapusFotoKedaluwarsa(db: Pemanggil) {
    const { simpanFotoHari } = await bacaPengaturanAbsen(db);
    const r = await db.query(
        `DELETE FROM absensi_karyawan_foto f USING absensi_karyawan s
          WHERE s.id = f.absensi_id AND (cardinality(s.tanda) = 0 OR s.ditinjau_pada IS NOT NULL)
            AND GREATEST(f.dibuat_pada, COALESCE(s.ditinjau_pada, f.dibuat_pada)) < now() - make_interval(days => $1)`, [simpanFotoHari]);
    return r.rowCount ?? 0;
}

const SEHARI_MS = 24 * 60 * 60 * 1000;
let pekerja: ReturnType<typeof setInterval> | null = null;

/** Jalankan hapusFotoKedaluwarsa sekarang dan tiap 6 jam (dipanggil instrumentation aplikasi anggota/karyawan). FOTO_ABSEN_PEKERJA=0 mematikannya. */
export function mulaiPekerjaFotoAbsen(db: Pemanggil) {
    if (pekerja || process.env.FOTO_ABSEN_PEKERJA === '0') return;
    const jalan = () => hapusFotoKedaluwarsa(db).catch((e) => {
        if ((e as { code?: string }).code !== '42P01') console.error('hapus foto absen gagal:', e);
    });
    void jalan();
    pekerja = setInterval(jalan, SEHARI_MS / 4);
    pekerja.unref?.();
}
