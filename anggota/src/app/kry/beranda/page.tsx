import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight, KeyRound, LogOut } from "lucide-react"
import { Baris, Kartu, Kepala } from "@/components/ui"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Beranda" }

/** Beranda aplikasi karyawan. Absensi, cuti, gaji, dan survei menyusul per fase (docs/superpowers/specs/2026-12-14-aplikasi-karyawan-design.md). */
export default async function BerandaKaryawanPage() {
    const k = await wajibKaryawan()
    return (
        <main className="mx-auto w-full max-w-md px-5 pb-10">
            <Kepala judul={`Halo, ${k.nama.split(" ")[0]}`} sub="Aplikasi Karyawan" />
            <Kartu className="px-5">
                <dl className="divide-y divide-garis">
                    <Baris label="Kode karyawan" nilai={k.kode} />
                    <Baris label="Nama" nilai={k.nama} />
                    {k.jabatan && <Baris label="Jabatan" nilai={k.jabatan} />}
                    {k.bidang && <Baris label="Bidang" nilai={k.bidang} />}
                </dl>
            </Kartu>
            <Kartu className="mt-8">
                <Link href="/ganti-password" className="flex items-center gap-3 px-5 py-4 hover:bg-garis/40">
                    <KeyRound size={20} strokeWidth={1.75} className="text-utama" />
                    <span className="flex-1 font-medium">Ganti password</span>
                    <ChevronRight size={18} className="text-redup" />
                </Link>
                <form action="/keluar" method="post" className="border-t border-garis">
                    <button className="flex w-full items-center gap-3 px-5 py-4 text-left text-keluar hover:bg-garis/40">
                        <LogOut size={20} strokeWidth={1.75} />
                        <span className="flex-1 font-medium">Keluar</span>
                    </button>
                </form>
            </Kartu>
        </main>
    )
}
