// Aplikasi karyawan koperasi memakai server dan kode yang sama dengan aplikasi anggota, hanya beda alamat:
// kry.kopkarmjsmattel.com (produksi) atau kry.localhost:3200 (pengembangan). proxy.ts mengarahkan host ini ke folder app/kry.

/** true bila permintaan datang ke alamat aplikasi karyawan (host diawali "kry."). */
export const hostKaryawan = (host: string | null | undefined) => /^kry\./i.test(host ?? "")
