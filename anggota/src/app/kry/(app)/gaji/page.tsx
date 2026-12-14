import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRight, Clock, ReceiptText } from "lucide-react"
import { periodeGajiKaryawan } from "@kopkar/backend/src/karyawan/gaji.ts"
import { Kepala, Kosong } from "@/components/ui"
import { tanggalPanjang } from "@/lib/absen-karyawan"
import { pool } from "@/lib/db"
import { rupiah } from "@/lib/format"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Gaji & lembur" }

const rentang = (dari: string, sampai: string) =>
    `${tanggalPanjang(dari, { day: "numeric", month: "short" })} – ${tanggalPanjang(sampai, { day: "numeric", month: "short", year: "numeric" })}`

/** Periode gaji karyawan: slip untuk periode final, kehadiran dan lembur untuk periode yang masih dihitung. */
export default async function GajiKaryawanPage() {
    const k = await wajibKaryawan()
    const daftar = await periodeGajiKaryawan(pool, k.id)
    return (
        <main className="px-5">
            <Kepala judul="Gaji & lembur" sub="Slip gaji dan jam lembur per periode" kembali="/beranda" />
            {daftar.length === 0 ? <Kosong judul="Belum ada data gaji" isi="Periode gaji yang memuat nama Anda tampil di sini setelah admin membukanya." /> : (
                <ul className="space-y-3">
                    {daftar.map((p) => (
                        <li key={p.id}>
                            <Link href={`/gaji/${p.id}`} className="flex items-center gap-3 rounded-[var(--radius-kartu)] border border-garis bg-permukaan p-4 transition-colors active:bg-garis/40">
                                <span className={`grid size-11 shrink-0 place-items-center rounded-full ${p.status === "final" ? "bg-utama-lembut text-utama" : "bg-tunggu/15 text-tunggu"}`}>
                                    {p.status === "final" ? <ReceiptText size={20} strokeWidth={1.75} /> : <Clock size={20} strokeWidth={1.75} />}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="font-semibold">{tanggalPanjang(`${p.periode}-01`, { month: "long", year: "numeric" })}</p>
                                    <p className="truncate text-xs text-redup">{rentang(p.dari, p.sampai)}{p.jam_lembur ? ` · lembur ${p.jam_lembur.toLocaleString("id-ID")} jam` : ""}</p>
                                </div>
                                <div className="text-right">
                                    {p.status === "final" && p.gaji_bersih !== null
                                        ? <><p className="angka font-bold">{rupiah(p.gaji_bersih)}</p><p className="text-xs text-redup">gaji bersih</p></>
                                        : <p className="text-xs font-semibold text-tunggu">Sedang dihitung</p>}
                                </div>
                                <ChevronRight size={18} className="shrink-0 text-redup" />
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </main>
    )
}
