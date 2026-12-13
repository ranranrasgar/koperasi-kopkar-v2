"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Pencil, Plus, Trash2 } from "lucide-react"
import type { Syarat } from "@kopkar/backend/src/kupon.ts"
import { LABEL_STATUS_PROGRAM } from "@kopkar/backend/src/kupon-umum.ts"
import { hapusProgramAction } from "@/app/actions/kupon"
import type { Hasil } from "@/app/actions/transaksi"
import { HasilTransaksi } from "@/components/transaksi/common"
import { ModalForm } from "@/components/ui/Modal"
import { tanyaYa } from "@/components/ui/Tanya"
import { FormProgram } from "./FormProgram"

export interface BarisProgram {
    id: number; nama: string; status: string; tglDari: string; tglSampai: string; tglKedaluwarsa: string
    sesi: number; kupon: number; ditukar: number
    hadiah: string; syarat: Syarat; aturanUrut: string; gambar: string | null
}

export interface IzinProgram { tambah: boolean; ubah: boolean; hapus: boolean }

export function DaftarProgram({ daftar, opsiStatus, izin }: { daftar: BarisProgram[]; opsiStatus: string[]; izin: IzinProgram }) {
    const router = useRouter()
    const [buka, setBuka] = useState(false)
    const [ubah, setUbah] = useState<BarisProgram | null>(null)
    const [sibuk, setSibuk] = useState(false)
    const [hasil, setHasil] = useState<Hasil>(null)
    return (
        <div className="space-y-3">
            {izin.tambah && (
                <button type="button" onClick={() => { setHasil(null); setBuka(true) }}
                    className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-semibold hover:bg-muted">
                    <Plus className="h-4 w-4" /> Program baru
                </button>
            )}
            <ModalForm open={buka} onOpenChange={setBuka} lebar="sm:max-w-2xl" judul="Program kupon baru"
                keterangan="Setelah dibuat, tambahkan sesi penukaran lalu jalankan Saring & Bagi.">
                {buka && <FormProgram awal={null} opsiStatus={opsiStatus} onSelesai={(h) => { if (h) setHasil(h); setBuka(false) }} />}
            </ModalForm>
            <ModalForm open={ubah !== null} onOpenChange={(b) => { if (!b) setUbah(null) }} lebar="sm:max-w-2xl" judul="Ubah program kupon">
                {ubah && <FormProgram awal={ubah} opsiStatus={opsiStatus} onSelesai={(h) => { if (h) setHasil(h); setUbah(null) }} />}
            </ModalForm>
            <HasilTransaksi hasil={buka || ubah ? null : hasil} />
            {daftar.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada program kupon.</p> : (
                <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left">
                            <tr><th className="p-2">Program</th><th className="p-2">Periode pinjaman</th><th className="p-2">Berlaku s.d.</th>
                                <th className="p-2 text-right">Sesi</th><th className="p-2 text-right">Kupon</th><th className="p-2 text-right">Ditukar</th><th className="p-2">Status</th>
                                {(izin.ubah || izin.hapus) && <th className="p-2 text-center">Aksi</th>}</tr>
                        </thead>
                        <tbody>
                            {daftar.map((p) => (
                                <tr key={p.id} className="border-t hover:bg-muted/30">
                                    <td className="p-2 font-medium"><Link href={`/dashboard/kupon/${p.id}`} className="text-primary hover:underline">{p.nama}</Link></td>
                                    <td className="p-2">{p.tglDari} s.d. {p.tglSampai}</td>
                                    <td className="p-2">{p.tglKedaluwarsa}</td>
                                    <td className="p-2 text-right">{p.sesi}</td>
                                    <td className="p-2 text-right">{p.kupon}</td>
                                    <td className="p-2 text-right">{p.ditukar}</td>
                                    <td className="p-2">{LABEL_STATUS_PROGRAM[p.status] ?? p.status}</td>
                                    {(izin.ubah || izin.hapus) && <td className="p-1 text-center whitespace-nowrap">
                                        {izin.ubah && <button type="button" disabled={p.status !== "draf"}
                                            title={p.status === "draf" ? "Ubah program" : "Hanya program draf yang bisa diubah"}
                                            className="rounded p-1.5 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
                                            onClick={() => { setHasil(null); setUbah(p) }}><Pencil className="h-4 w-4" /></button>}
                                        {izin.hapus && <button type="button" disabled={sibuk || (p.status !== "draf" && p.status !== "batal")}
                                            title={p.status === "draf" || p.status === "batal" ? "Hapus program" : "Program terbit/selesai tidak bisa dihapus (batalkan dulu bila perlu)"}
                                            className="rounded p-1.5 text-red-600 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
                                            onClick={async () => {
                                                const pesan = p.status === "batal"
                                                    ? `Hapus program "${p.nama}" yang sudah dibatalkan beserta ${p.kupon} kupon dan riwayat penukarannya? Tidak bisa dikembalikan.`
                                                    : `Hapus program "${p.nama}" beserta sesi dan daftar anggotanya?`
                                                if (!(await tanyaYa(pesan, { judul: "Hapus program" }))) return
                                                setSibuk(true)
                                                const h = await hapusProgramAction(p.id)
                                                setSibuk(false); setHasil(h)
                                                if (h?.ok) router.refresh()
                                            }}><Trash2 className="h-4 w-4" /></button>}
                                    </td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    )
}
