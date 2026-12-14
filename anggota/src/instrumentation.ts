// Dijalankan sekali saat server Next.js mulai. Menyalakan pekerja pengiriman email (antrean email_antrean) dan pembersih foto absen;
// aman dijalankan di beberapa proses sekaligus (SKIP LOCKED). EMAIL_PEKERJA=0 mematikannya.
export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        const { mulaiPekerjaEmail } = await import("@kopkar/backend/src/email/pekerja.ts")
        mulaiPekerjaEmail()
        // Hapus foto selfie absen karyawan yang melewati lama simpan (aplikasi karyawan kry. berjalan di server ini).
        const { mulaiPekerjaFotoAbsen } = await import("@kopkar/backend/src/karyawan/absensi.ts")
        const { createPool } = await import("@kopkar/backend/src/db.ts")
        mulaiPekerjaFotoAbsen(createPool())
    }
}
