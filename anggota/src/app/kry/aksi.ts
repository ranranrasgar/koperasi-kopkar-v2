"use server"

import crypto from "node:crypto"
import { cookies } from "next/headers"
import { absenSelfie, buatQrKaryawan, GalatAbsenKaryawan, MAKS_FOTO_ABSEN } from "@kopkar/backend/src/karyawan/absensi.ts"
import { GalatAkunKaryawan, gantiPasswordKaryawan, masukKaryawan } from "@kopkar/backend/src/karyawan/akun.ts"
import type { HasilQr } from "@/app/actions/qr"
import { cobaLagi, pesanTunggu } from "@/lib/batas"
import { modeUji, pool, tx } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"
import { buatSesiKaryawan, COOKIE_KARYAWAN, COOKIE_PERANGKAT, OPSI_COOKIE_KARYAWAN, OPSI_COOKIE_PERANGKAT } from "@/lib/sesi-karyawan"

// Server action aplikasi karyawan (kry.). Masuk dan ganti password tidak lewat mode uji (memang harus tersimpan); absen mengikuti mode uji.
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

export type HasilAbsen = { ok: true; pesan: string; jenis: "masuk" | "pulang" | "sudah" } | { ok: false; error: string }

/** Absen selfie + lokasi. karyawanId dari sesi; HP dikenali dari cookie penanda acak (dibuat saat absen pertama di HP itu). */
export async function absenSelfieAction(f: FormData): Promise<HasilAbsen> {
    const k = await karyawanSesi()
    if (!k || k.wajibGantiPassword) return { ok: false, error: "Sesi berakhir. Silakan masuk lagi." }
    const tunggu = cobaLagi(`kry-absen:${k.id}`, 20, 15 * MENIT)
    if (tunggu) return { ok: false, error: pesanTunggu(tunggu) }
    const foto = f.get("foto")
    if (!(foto instanceof File) || foto.size === 0 || foto.size > MAKS_FOTO_ABSEN) return { ok: false, error: "Foto selfie tidak terbaca. Ambil ulang fotonya." }
    const jar = await cookies()
    let penanda = jar.get(COOKIE_PERANGKAT)?.value
    if (!penanda || penanda.length < 20) {
        penanda = crypto.randomBytes(24).toString("base64url")
        jar.set(COOKIE_PERANGKAT, penanda, OPSI_COOKIE_PERANGKAT)
    }
    const angka = (n: string) => Number(teks(f, n))
    try {
        const h = await tx(async (db) => absenSelfie(db, {
            karyawanId: k.id, lat: angka("lat"), lng: angka("lng"), akurasi: angka("akurasi"), foto: new Uint8Array(await foto.arrayBuffer()), penanda,
        }))
        return { ok: true, jenis: h.jenis, pesan: h.jenis !== "sudah" && await modeUji() ? `MODE UJI, tidak tersimpan: ${h.pesan}` : h.pesan }
    } catch (e) {
        if (e instanceof GalatAbsenKaryawan) return { ok: false, error: e.message }
        console.error("absen selfie gagal:", e)
        return { ok: false, error: "Absen gagal disimpan. Coba lagi." }
    }
}

/** QR absen karyawan untuk dipindai petugas di admin (Scan Absen). Ditulis langsung (bukan mode uji) supaya bisa dipindai. */
export async function buatQrKaryawanAction(): Promise<HasilQr> {
    const k = await karyawanSesi()
    if (!k || k.wajibGantiPassword) return { ok: false, error: "Sesi berakhir. Silakan masuk kembali." }
    return { ok: true, ...(await buatQrKaryawan(pool, k.id)) }
}
