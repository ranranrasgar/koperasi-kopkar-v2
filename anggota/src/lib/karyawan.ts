import "server-only"
import { cache } from "react"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { sidikPassword } from "@kopkar/backend/src/anggota/token.ts"
import { cariAkunKaryawan } from "@kopkar/backend/src/karyawan/akun.ts"
import { pool } from "@/lib/db"
import { bacaSesiKaryawan, COOKIE_KARYAWAN } from "@/lib/sesi-karyawan"

export interface Karyawan {
    id: number
    kode: string
    nama: string
    jabatan: string | null
    bidang: string | null
    /** Masuk dengan password sementara dari admin; wajib mengganti password dulu. */
    wajibGantiPassword: boolean
}

/**
 * Karyawan dari cookie sesi, diperiksa ulang ke database di setiap request: akun dan karyawan masih aktif, password belum
 * diganti sejak masuk. Semua data karyawan memakai id dari sini, tidak pernah dari parameter.
 */
export const karyawanSesi = cache(async (): Promise<Karyawan | null> => {
    const s = bacaSesiKaryawan((await cookies()).get(COOKIE_KARYAWAN)?.value)
    if (!s) return null
    const a = await cariAkunKaryawan(pool, s.k)
    if (!a || !a.akun_aktif || !a.karyawan_aktif || sidikPassword(a.password_hash) !== s.pv) return null
    return {
        id: Number(a.karyawan_id), kode: a.kode, nama: a.nama.trim(), jabatan: a.jabatan, bidang: a.bidang,
        wajibGantiPassword: a.wajib_ganti_password,
    }
})

/** Untuk setiap halaman dan server action karyawan (layout tidak dijalankan ulang pada navigasi). */
export async function wajibKaryawan(opsi: { bolehPasswordSementara?: boolean } = {}) {
    const k = await karyawanSesi()
    if (!k) redirect("/masuk")
    if (!opsi.bolehPasswordSementara && k.wajibGantiPassword) redirect("/ganti-password")
    return k
}
