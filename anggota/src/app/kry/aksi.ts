"use server"

import { cookies } from "next/headers"
import { GalatAkunKaryawan, gantiPasswordKaryawan, masukKaryawan } from "@kopkar/backend/src/karyawan/akun.ts"
import { cobaLagi, pesanTunggu } from "@/lib/batas"
import { pool } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"
import { buatSesiKaryawan, COOKIE_KARYAWAN, OPSI_COOKIE_KARYAWAN } from "@/lib/sesi-karyawan"

// Server action aplikasi karyawan (kry.). Tidak lewat mode uji: masuk dan ganti password memang harus tersimpan.
// JANGAN redirect() di sini: Next merender tujuan redirect server action di proses yang sama tanpa melewati proxy.ts, sehingga
// "/beranda" menjadi halaman aplikasi anggota. Kembalikan tujuan dan biarkan browser pindah halaman (lewat proxy).
// Keluar memakai route handler kry/keluar (redirect HTTP biasa).

const MENIT = 60_000
const teks = (f: FormData, k: string) => String(f.get(k) ?? "")

export type HasilMasukKaryawan = { error: string; kode?: string } | { ke: string } | null

export async function masukKaryawanAction(_: HasilMasukKaryawan, f: FormData): Promise<HasilMasukKaryawan> {
    const kode = teks(f, "kode").trim(), password = teks(f, "password")
    if (!kode || !password) return { error: "Kode karyawan dan password wajib diisi", kode }
    const tunggu = cobaLagi(`kry-masuk:${kode.toLowerCase()}`, 5, 5 * MENIT)
    if (tunggu) return { error: pesanTunggu(tunggu), kode }
    const h = await masukKaryawan(pool, kode, password)
    if (!h.ok) return { error: h.alasan === "nonaktif" ? "Akun Anda tidak aktif. Hubungi admin koperasi." : "Kode karyawan atau password salah", kode }
    ;(await cookies()).set(COOKIE_KARYAWAN, buatSesiKaryawan(Number(h.akun.karyawan_id), h.akun.password_hash), OPSI_COOKIE_KARYAWAN)
    return { ke: h.akun.wajib_ganti_password ? "/ganti-password" : "/beranda" }
}

export type HasilGantiPassword = { ok: true } | { ok: false; error: string } | null

export async function gantiPasswordKaryawanAction(_: HasilGantiPassword, f: FormData): Promise<HasilGantiPassword> {
    const k = await karyawanSesi()
    if (!k) return { ok: false, error: "Sesi berakhir. Silakan masuk lagi." }
    const tunggu = cobaLagi(`kry-ganti:${k.id}`, 5, 15 * MENIT)
    if (tunggu) return { ok: false, error: pesanTunggu(tunggu) }
    if (teks(f, "password") !== teks(f, "ulangi")) return { ok: false, error: "Ulangi password baru tidak sama" }
    try {
        const hash = await gantiPasswordKaryawan(pool, k.id, teks(f, "lama"), teks(f, "password"))
        // HP ini tetap masuk dengan sidik password baru; sesi di HP lain berakhir.
        ;(await cookies()).set(COOKIE_KARYAWAN, buatSesiKaryawan(k.id, hash), OPSI_COOKIE_KARYAWAN)
        return { ok: true }
    } catch (e) {
        if (e instanceof GalatAkunKaryawan) return { ok: false, error: e.message }
        throw e
    }
}
