"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { catatAktivitas, catatLoginGagal, hapusAktif } from "@kopkar/backend/src/aktivitas.ts"
import { masukAnggota } from "@kopkar/backend/src/anggota/akun.ts"
import { anggotaSesi } from "@/lib/anggota"
import { pool } from "@/lib/db"
import { buatSesi, buatTokenVerifikasi, COOKIE_BARU_MASUK, COOKIE_SESI, OPSI_COOKIE_BARU_MASUK, OPSI_COOKIE_SESI, sidikPassword } from "@/lib/sesi"
import { statusEmail } from "@kopkar/backend/src/anggota/verifikasi-email.ts"

export type HasilAuth = { error: string; username?: string; verifikasi?: string } | null

// Penguncian sementara setelah gagal berturut-turut, per username (memori proses), seperti login operator admin.
const MAKS_GAGAL = 5
const KUNCI_MS = 5 * 60 * 1000
const gagal = new Map<string, { n: number; sampai: number }>()

export async function masukAction(_: HasilAuth, f: FormData): Promise<HasilAuth> {
    const username = String(f.get("username") ?? "").trim()
    const password = String(f.get("password") ?? "")
    if (!username || !password) return { error: "Username dan password wajib diisi", username }

    const k = username.toLowerCase()
    const g = gagal.get(k)
    if (g && g.n >= MAKS_GAGAL && g.sampai > Date.now()) {
        return { error: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil((g.sampai - Date.now()) / 60000)} menit.`, username }
    }

    const hasil = await masukAnggota(pool, username, password)
    if (!hasil.ok) {
        // Pesan disamarkan (keputusan K7), kecuali akun yang memang dinonaktifkan.
        if (hasil.alasan === "salah") {
            gagal.set(k, { n: (g && g.sampai > Date.now() ? g.n : 0) + 1, sampai: Date.now() + KUNCI_MS })
            await catatLoginGagal(pool, "pwa", hasil.userId, hasil.nama)
            return { error: "Username atau password salah", username }
        }
        // Akun pendaftaran yang emailnya belum diverifikasi: arahkan ke halaman kode (password sudah benar di titik ini).
        if (hasil.alasan === "akun_nonaktif" && hasil.userId && (await statusEmail(pool, hasil.userId)).menungguAktivasi) {
            return { error: "Email Anda belum diverifikasi. Masukkan kode verifikasi yang dikirim ke email Anda untuk mengaktifkan akun.", username, verifikasi: buatTokenVerifikasi(hasil.userId) }
        }
        if (hasil.alasan === "akun_nonaktif" && hasil.menungguAdmin) {
            return { error: "Pendaftaran Anda sedang menunggu verifikasi admin koperasi. Anda akan mendapat email begitu akun disetujui.", username }
        }
        return { error: "Akun Anda tidak aktif. Hubungi pengurus koperasi.", username }
    }
    gagal.delete(k)

    const { akun } = hasil
    await catatAktivitas(pool, { kanal: "pwa", penggunaId: Number(akun.user_id), nama: akun.nama?.trim() || akun.username, aksi: "login" })
    const jar = await cookies()
    jar.set(COOKIE_SESI, buatSesi({ u: Number(akun.user_id), pv: sidikPassword(akun.password_hash!) }), OPSI_COOKIE_SESI)
    jar.set(COOKIE_BARU_MASUK, "1", OPSI_COOKIE_BARU_MASUK)
    // Password sementara dari pengurus wajib diganti dulu; seperti aplikasi lama, akun tanpa email (kurang dari 5 karakter) wajib mengisi email.
    redirect(akun.wajib_ganti_password ? "/ganti-password" : (akun.email ?? "").trim().length < 5 ? "/lengkapi-email" : "/beranda")
}

export async function keluarAction() {
    const a = await anggotaSesi()
    if (a) {
        await hapusAktif(pool, "pwa", a.userId)
        await catatAktivitas(pool, { kanal: "pwa", penggunaId: a.userId, nama: a.nama, aksi: "logout" })
    }
    const jar = await cookies()
    jar.delete(COOKIE_SESI)
    jar.delete(COOKIE_BARU_MASUK)
    redirect("/masuk")
}

export async function keluarOtomatisAction(alasan: "idle" | "buka-ulang") {
    const a = await anggotaSesi()
    if (a) {
        await hapusAktif(pool, "pwa", a.userId)
        await catatAktivitas(pool, {
            kanal: "pwa", penggunaId: a.userId, nama: a.nama, aksi: "logout",
            ket: alasan === "idle" ? "Auto-logout idle 10 menit" : "Buka ulang aplikasi",
        })
    }
    const jar = await cookies()
    jar.delete(COOKIE_SESI)
    jar.delete(COOKIE_BARU_MASUK)
    redirect(`/masuk?galat=${alasan}`)
}
