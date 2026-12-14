import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from '../db.ts';

// Akun aplikasi karyawan koperasi (kry.), tabel karyawan_akun. Terpisah dari akun anggota (app_user): karyawan koperasi bukan anggota.
// Username = karyawan.kode (K001). Akun dibuat dan direset admin (Data Karyawan) dengan password sementara yang wajib diganti.

type Pemanggil = Pick<Db, 'query'>;

const scrypt = promisify(crypto.scrypt) as (s: string, salt: Buffer, len: number, o: crypto.ScryptOptions) => Promise<Buffer>;
const OPSI = { N: 16384, r: 8, p: 1 };
// Dipakai saat kode tidak dikenal supaya lama proses sama dengan password salah (tidak membocorkan kode yang ada).
const HASH_SEMU = `scrypt$${'0'.repeat(32)}$${'0'.repeat(64)}`;

export class GalatAkunKaryawan extends Error {}

export async function hashPassword(password: string) {
    const salt = crypto.randomBytes(16);
    return `scrypt$${salt.toString('hex')}$${(await scrypt(password, salt, 32, OPSI)).toString('hex')}`;
}

async function cocokPassword(password: string, tersimpan: string) {
    const [jenis, salt, hash] = tersimpan.split('$');
    if (jenis !== 'scrypt' || !salt || !hash) return false;
    const harap = Buffer.from(hash, 'hex');
    return crypto.timingSafeEqual(await scrypt(password, Buffer.from(salt, 'hex'), harap.length, OPSI), harap);
}

/** Aturan password baru karyawan (sama dengan operator). Pesan galat, atau null bila boleh. */
export function cekPasswordBaru(password: string) {
    if (password.length < 8) return 'Password minimal 8 karakter';
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password harus berisi huruf dan angka';
    return null;
}

/** Password sementara acak (12 karakter, huruf dan angka, tanpa yang mirip seperti l/1/O/0). */
export function passwordAcak() {
    const huruf = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', angka = '23456789', semua = huruf + angka;
    const pilih = (s: string) => s[crypto.randomInt(s.length)];
    const isi = [pilih(huruf), pilih(angka), ...Array.from({ length: 10 }, () => pilih(semua))];
    for (let i = isi.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [isi[i], isi[j]] = [isi[j], isi[i]]; }
    return isi.join('');
}

export interface AkunKaryawan {
    karyawan_id: string; kode: string; nama: string; jabatan: string | null; bidang: string | null;
    password_hash: string; akun_aktif: boolean; karyawan_aktif: boolean; wajib_ganti_password: boolean;
}

const PILIH = `SELECT k.id AS karyawan_id, k.kode, k.nama, k.jabatan, k.bidang, a.password_hash, a.aktif AS akun_aktif,
                      k.aktif AS karyawan_aktif, a.wajib_ganti_password
                 FROM karyawan_akun a JOIN karyawan k ON k.id = a.karyawan_id`;

export async function cariAkunKaryawan(db: Pemanggil, karyawanId: number): Promise<AkunKaryawan | null> {
    return (await db.query<AkunKaryawan>(`${PILIH} WHERE k.id = $1`, [karyawanId])).rows[0] ?? null;
}

export type HasilMasukKaryawan = { ok: true; akun: AkunKaryawan } | { ok: false; alasan: 'salah' | 'nonaktif' };

/** Masuk dengan kode karyawan (huruf besar/kecil sama) dan password. Akun atau karyawan nonaktif ditolak setelah password terbukti benar. */
export async function masukKaryawan(db: Pemanggil, kode: string, password: string): Promise<HasilMasukKaryawan> {
    const akun = (await db.query<AkunKaryawan>(`${PILIH} WHERE upper(k.kode) = upper($1)`, [kode.trim()])).rows[0];
    const benar = await cocokPassword(password, akun?.password_hash ?? HASH_SEMU);
    if (!akun || !benar) return { ok: false, alasan: 'salah' };
    if (!akun.akun_aktif || !akun.karyawan_aktif) return { ok: false, alasan: 'nonaktif' };
    await db.query('UPDATE karyawan_akun SET masuk_terakhir = now() WHERE karyawan_id = $1', [akun.karyawan_id]);
    return { ok: true, akun };
}

/** Ganti password oleh karyawan sendiri. Password lama wajib benar; mengembalikan hash baru (untuk sidik sesi). */
export async function gantiPasswordKaryawan(db: Pemanggil, karyawanId: number, lama: string, baru: string) {
    const akun = await cariAkunKaryawan(db, karyawanId);
    if (!akun) throw new GalatAkunKaryawan('Akun tidak ditemukan');
    if (!(await cocokPassword(lama, akun.password_hash))) throw new GalatAkunKaryawan('Password lama salah');
    const salah = cekPasswordBaru(baru);
    if (salah) throw new GalatAkunKaryawan(salah);
    if (baru === lama) throw new GalatAkunKaryawan('Password baru harus berbeda dari password lama');
    const hash = await hashPassword(baru);
    await db.query(
        `UPDATE karyawan_akun SET password_hash = $2, wajib_ganti_password = false, diubah_pada = now(), diubah_oleh = 'karyawan'
          WHERE karyawan_id = $1`, [karyawanId, hash]);
    return hash;
}

/**
 * Admin: buat akun (bila belum ada) atau reset password dengan password sementara. Akun diaktifkan dan wajib ganti password;
 * sesi lama di HP otomatis batal karena sidik password berubah. Password hanya dikembalikan sekali, tidak disimpan polos.
 */
export async function passwordSementaraKaryawan(db: Pemanggil, karyawanId: number, opr: string) {
    const k = (await db.query<{ kode: string; nama: string; aktif: boolean }>('SELECT kode, nama, aktif FROM karyawan WHERE id = $1', [karyawanId])).rows[0];
    if (!k) throw new GalatAkunKaryawan('Karyawan tidak ditemukan');
    if (!k.aktif) throw new GalatAkunKaryawan(`${k.nama} tidak aktif; aktifkan dulu di Data Karyawan`);
    const password = passwordAcak();
    const r = await db.query<{ baru: boolean }>(
        `INSERT INTO karyawan_akun (karyawan_id, password_hash, diubah_oleh) VALUES ($1, $2, $3)
         ON CONFLICT (karyawan_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, aktif = true, wajib_ganti_password = true,
                diubah_pada = now(), diubah_oleh = EXCLUDED.diubah_oleh
         RETURNING (xmax = 0) AS baru`, [karyawanId, await hashPassword(password), opr.slice(0, 50)]);
    return { kode: k.kode, nama: k.nama, password, baru: r.rows[0].baru };
}

/** Admin: aktifkan atau nonaktifkan akun (karyawan tidak bisa masuk; sesi yang berjalan ditolak di pemeriksaan berikutnya). */
export async function aturAkunKaryawan(db: Pemanggil, karyawanId: number, aktif: boolean, opr: string) {
    const r = await db.query<{ kode: string; nama: string }>(
        `UPDATE karyawan_akun a SET aktif = $2, diubah_pada = now(), diubah_oleh = $3 FROM karyawan k
          WHERE k.id = a.karyawan_id AND a.karyawan_id = $1 RETURNING k.kode, k.nama`, [karyawanId, aktif, opr.slice(0, 50)]);
    if (!r.rowCount) throw new GalatAkunKaryawan('Akun karyawan belum dibuat');
    return `Akun ${r.rows[0].kode} ${r.rows[0].nama} ${aktif ? 'diaktifkan' : 'dinonaktifkan'}`;
}

/** Admin: lepas HP terdaftar (mis. karyawan ganti HP). HP yang dipakai absen berikutnya menjadi HP terdaftar. */
export async function lepasPerangkatKaryawan(db: Pemanggil, karyawanId: number, opr: string) {
    const r = await db.query<{ kode: string; nama: string }>(
        `UPDATE karyawan_akun a SET perangkat_hash = NULL, perangkat_pada = NULL, diubah_pada = now(), diubah_oleh = $2 FROM karyawan k
          WHERE k.id = a.karyawan_id AND a.karyawan_id = $1 RETURNING k.kode, k.nama`, [karyawanId, opr.slice(0, 50)]);
    if (!r.rowCount) throw new GalatAkunKaryawan('Akun karyawan belum dibuat');
    return `HP terdaftar ${r.rows[0].kode} ${r.rows[0].nama} dilepas; HP yang dipakai absen berikutnya menjadi HP terdaftar`;
}
