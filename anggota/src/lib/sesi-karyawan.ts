// Cookie sesi aplikasi karyawan (kry.). Terpisah dari sesi anggota: nama cookie lain, cookie host-only (tidak terkirim ke
// anggota.), dan token jenis "kry" yang tidak bisa dibaca sebagai sesi anggota. Dipakai proxy.ts, jadi tidak boleh mengimpor database.
import { bacaToken, buatToken, sidikPassword } from "@kopkar/backend/src/anggota/token.ts"

export const COOKIE_KARYAWAN = process.env.KOPKAR_SERVER_UJI ? "kopkar_karyawan_uji" : "kopkar_karyawan"

/** 30 hari: aplikasi absensi dibuka setiap hari di HP pribadi karyawan. Ganti password atau nonaktif membatalkannya lebih awal. */
const LAMA_DETIK = 30 * 24 * 60 * 60

export const OPSI_COOKIE_KARYAWAN = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: LAMA_DETIK,
}

/** k = karyawan.id, pv = sidik password_hash saat masuk (ganti password membatalkan sesi di HP lain). */
export const buatSesiKaryawan = (karyawanId: number, passwordHash: string) =>
    buatToken("kry", { k: String(karyawanId), pv: sidikPassword(passwordHash) }, LAMA_DETIK)

export function bacaSesiKaryawan(nilai: string | undefined): { k: number; pv: string } | null {
    const t = bacaToken("kry", nilai)
    return t?.k && t.pv ? { k: Number(t.k), pv: t.pv } : null
}
