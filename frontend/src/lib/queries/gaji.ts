import { query } from "@/lib/db"

/** Baris Data Karyawan; tanggal sebagai teks YYYY-MM-DD supaya langsung terisi di form. */
export type BarisKaryawan = {
    id: number; kode: string; nama: string; nik_ktp: string | null; jenis_kelamin: string | null; status_kerja: string
    tgl_masuk: string | null; akhir_kontrak: string | null; bidang: string | null; jabatan: string | null; atasan: string | null
    bank: string | null; no_rek: string | null; atas_nama_rek: string | null; npwp: string | null; status_ptkp: string
    umk: number; tunj_jabatan: number; jml_upah: number; aktif: boolean; kode_agt: string | null; catatan: string | null
}

export const daftarKaryawan = () => query<BarisKaryawan>(
    `SELECT k.id, k.kode, k.nama, k.nik_ktp, k.jenis_kelamin, k.status_kerja, k.tgl_masuk::text tgl_masuk, k.akhir_kontrak::text akhir_kontrak,
            k.bidang, k.jabatan, k.atasan, k.bank, k.no_rek, k.atas_nama_rek, k.npwp, k.status_ptkp, k.umk, k.tunj_jabatan, k.umk + k.tunj_jabatan jml_upah,
            k.aktif, a.kode_agt, k.catatan
       FROM karyawan k LEFT JOIN anggota a ON a.id = k.anggota_id
      ORDER BY k.aktif DESC, k.kode`)

export const ringkasTer = () => query<{ kategori: string; baris: number; batas_kena: number }>(
    `SELECT kategori, count(*)::int baris, min(batas_bawah) FILTER (WHERE tarif > 0) batas_kena FROM gaji_ter GROUP BY kategori ORDER BY kategori`)

/** Akun aplikasi karyawan (kry.) per karyawan aktif; null bila tabel karyawan_akun belum dipasang (npm run anggota:pasang). */
export type BarisAkunKaryawan = {
    id: number; kode: string; nama: string; punya_akun: boolean; akun_aktif: boolean | null; wajib_ganti_password: boolean | null; masuk_terakhir: string | null
    /** Waktu HP terdaftar (HP pertama yang dipakai absen); null bila belum ada. */
    hp_terdaftar: string | null
}
export async function daftarAkunKaryawan(): Promise<BarisAkunKaryawan[] | null> {
    try {
        return await query<BarisAkunKaryawan>(
            `SELECT k.id, k.kode, k.nama, a.karyawan_id IS NOT NULL punya_akun, a.aktif akun_aktif, a.wajib_ganti_password,
                    to_char(a.masuk_terakhir AT TIME ZONE 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI') masuk_terakhir,
                    to_char(a.perangkat_pada AT TIME ZONE 'Asia/Jakarta', 'DD-MM-YYYY HH24:MI') hp_terdaftar
               FROM karyawan k LEFT JOIN karyawan_akun a ON a.karyawan_id = k.id
              WHERE k.aktif ORDER BY k.kode`)
    } catch (e) {
        // Tabel atau kolom (HP terdaftar) belum dipasang.
        if (["42P01", "42703"].includes((e as { code?: string }).code ?? "")) return null
        throw e
    }
}

/** Alamat aplikasi karyawan dari ANGGOTA_URL: anggota.domain menjadi kry.domain (pengembangan: kry.localhost:3200). */
export function alamatAplikasiKaryawan() {
    try {
        const u = new URL(process.env.ANGGOTA_URL || "http://localhost:3200")
        u.hostname = u.hostname.startsWith("anggota.") ? `kry.${u.hostname.slice(8)}` : `kry.${u.hostname}`
        return u.origin
    } catch {
        return null
    }
}
