import { kunciPublikPush } from "@kopkar/backend/src/anggota/push.ts"
import { NavigasiKaryawan } from "@/components/karyawan/NavigasiKaryawan"
import { NotifikasiOtomatis } from "@/components/NotifikasiOtomatis"
import { aktifkanPushKaryawanAction } from "../aksi-push"
import { wajibKaryawan } from "@/lib/karyawan"

/** Halaman utama aplikasi karyawan dengan navigasi bawah. Setiap halaman tetap memanggil wajibKaryawan sendiri. */
export default async function KaryawanLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    await wajibKaryawan()
    return (
        <>
            <div className="mx-auto min-h-dvh w-full max-w-md pb-[calc(5.5rem+env(safe-area-inset-bottom))]">{children}</div>
            <NavigasiKaryawan />
            <NotifikasiOtomatis kunciPublik={kunciPublikPush()} simpan={aktifkanPushKaryawanAction} />
        </>
    )
}
