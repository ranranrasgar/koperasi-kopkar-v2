"use server"

import { revalidatePath } from "next/cache"
import { aturAkunKaryawan, GalatAkunKaryawan, lepasPerangkatKaryawan, passwordSementaraKaryawan } from "@kopkar/backend/src/karyawan/akun.ts"
import { catatAksi } from "@/lib/aktivitas"
import { pool } from "@/lib/db"
import { GalatSesi, operatorAktif, wajibAksi } from "@/lib/operator"
import { MENU } from "@/config/akses"

// Akun aplikasi karyawan (kry.) dari Data Karyawan. Tidak lewat tx()/mode uji, sama dengan password sementara akun anggota dan
// reset password operator: akun dan password harus benar-benar tersimpan supaya karyawan bisa masuk.

export type HasilAkunKaryawan = { ok: true; pesan: string; passwordSementara?: string } | { ok: false; error: string }
const HALAMAN = "/dashboard/kepegawaian/karyawan"

async function jalankan(fn: (opr: string) => Promise<{ pesan: string; passwordSementara?: string }>): Promise<HasilAkunKaryawan> {
    try {
        const o = await operatorAktif([MENU.dataKaryawan])
        wajibAksi(o, [MENU.dataKaryawan], "ubah")
        const h = await fn(o.nama)
        await catatAksi(MENU.dataKaryawan, h.pesan, o) // password tidak pernah dicatat
        revalidatePath(HALAMAN)
        return { ok: true, ...h }
    } catch (e) {
        if (!(e instanceof GalatSesi) && !(e instanceof GalatAkunKaryawan)) console.error("akun karyawan gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal" }
    }
}

/** Buat akun (bila belum ada) atau reset password dengan password sementara; tampil sekali ke admin. */
export async function passwordSementaraKaryawanAction(karyawanId: number) {
    return jalankan(async (opr) => {
        const r = await passwordSementaraKaryawan(pool, karyawanId, opr)
        return { pesan: `${r.baru ? "Akun aplikasi dibuat" : "Password sementara dibuat"} untuk ${r.kode} ${r.nama}`, passwordSementara: r.password }
    })
}

export async function aturAkunKaryawanAction(karyawanId: number, aktif: boolean) {
    return jalankan(async (opr) => ({ pesan: await aturAkunKaryawan(pool, karyawanId, aktif, opr) }))
}

/** Lepas HP terdaftar (karyawan ganti HP); HP yang dipakai absen berikutnya menjadi HP terdaftar. */
export async function lepasPerangkatKaryawanAction(karyawanId: number) {
    return jalankan(async (opr) => ({ pesan: await lepasPerangkatKaryawan(pool, karyawanId, opr) }))
}
