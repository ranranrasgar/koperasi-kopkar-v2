// Token bertanda tangan ada di backend supaya mobile-api (aplikasi Android) memakai rahasia dan format yang sama.
export * from "@kopkar/backend/src/anggota/token.ts"

/** Nama cookie sesi; rahasia dan nama terpisah dari sesi operator admin. */
export const COOKIE_SESI = process.env.KOPKAR_SERVER_UJI ? "kopkar_anggota_uji" : "kopkar_anggota"

/** Penanda singkat (60 dtk) bahwa pengguna baru saja login agar PenjagaSesi menandai tab aktif. */
export const COOKIE_BARU_MASUK = process.env.KOPKAR_SERVER_UJI ? "kopkar_baru_masuk_uji" : "kopkar_baru_masuk"

/** Session cookie (tanpa maxAge): hilang otomatis saat aplikasi/browser ditutup demi keamanan & privasi. */
export const OPSI_COOKIE_SESI = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
}

export const OPSI_COOKIE_BARU_MASUK = {
    httpOnly: false,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60,
}
