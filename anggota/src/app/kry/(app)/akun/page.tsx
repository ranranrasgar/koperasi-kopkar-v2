import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight, KeyRound, LogOut } from "lucide-react"
import { Baris, Kartu, Kepala } from "@/components/ui"
import { inisial } from "@/lib/absen-karyawan"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Akun" }

/** Data karyawan (dari admin, hanya dibaca), ganti password, dan keluar. */
export default async function AkunKaryawanPage() {
    const k = await wajibKaryawan()
    return (
        <main className="px-5">
            <Kepala judul="Akun" />
            <div className="flex flex-col items-center pb-6 pt-2 text-center">
                <span className="grid size-20 place-items-center rounded-full bg-utama-lembut text-2xl font-bold text-utama">{inisial(k.nama)}</span>
                <p className="mt-3 text-lg font-bold">{k.nama}</p>
                <p className="text-sm text-redup">Karyawan koperasi · {k.kode}</p>
            </div>
            <Kartu className="px-5">
                <dl className="divide-y divide-garis">
                    <Baris label="Kode karyawan" nilai={k.kode} />
                    <Baris label="Jabatan" nilai={k.jabatan ?? "-"} />
                    <Baris label="Bidang" nilai={k.bidang ?? "-"} />
                </dl>
            </Kartu>
            <p className="mt-2 text-xs text-redup">Data diri diubah oleh admin koperasi.</p>
            <Kartu className="mt-6">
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
