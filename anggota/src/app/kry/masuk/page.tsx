import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { HalamanAuth } from "@/components/HalamanAuth"
import { karyawanSesi } from "@/lib/karyawan"
import { FormMasukKaryawan } from "./FormMasukKaryawan"

export const metadata: Metadata = { title: "Masuk" }

export default async function MasukKaryawanPage() {
    if (await karyawanSesi()) redirect("/beranda")
    return (
        <HalamanAuth judul="Masuk" sub="Masuk dengan kode karyawan dan password dari admin koperasi." aplikasi="Aplikasi Karyawan"
            kaki="Lupa password? Hubungi admin koperasi untuk dibuatkan password sementara.">
            <FormMasukKaryawan />
        </HalamanAuth>
    )
}
