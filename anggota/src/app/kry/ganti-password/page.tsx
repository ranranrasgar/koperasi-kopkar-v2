import type { Metadata } from "next"
import Link from "next/link"
import { HalamanAuth } from "@/components/HalamanAuth"
import { wajibKaryawan } from "@/lib/karyawan"
import { FormGantiPasswordKaryawan } from "./FormGantiPasswordKaryawan"

export const metadata: Metadata = { title: "Ganti Password" }

/** Wajib setelah masuk dengan password sementara dari admin; juga bisa dibuka sendiri dari Beranda. */
export default async function GantiPasswordKaryawanPage() {
    const k = await wajibKaryawan({ bolehPasswordSementara: true })
    return (
        <HalamanAuth judul="Ganti password" aplikasi="Aplikasi Karyawan" kembali={k.wajibGantiPassword ? undefined : "/beranda"}
            sub={k.wajibGantiPassword
                ? `Halo ${k.nama}. Anda masuk dengan password sementara dari admin koperasi. Buat password baru Anda sendiri sebelum melanjutkan.`
                : "Password baru berlaku di HP ini; HP lain yang masih masuk akan keluar otomatis."}
            kaki={k.wajibGantiPassword
                ? <form action="/keluar" method="post"><button className="font-semibold text-utama">Keluar</button></form>
                : <Link href="/beranda" className="font-semibold text-utama">Batal</Link>}>
            <FormGantiPasswordKaryawan sementara={k.wajibGantiPassword} />
        </HalamanAuth>
    )
}
