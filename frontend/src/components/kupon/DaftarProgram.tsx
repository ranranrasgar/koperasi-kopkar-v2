"use client"

import { useState } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { LABEL_STATUS_PROGRAM } from "@kopkar/backend/src/kupon-umum.ts"
import type { Hasil } from "@/app/actions/transaksi"
import { HasilTransaksi } from "@/components/transaksi/common"
import { ModalForm } from "@/components/ui/Modal"
import { FormProgram } from "./FormProgram"

export interface BarisProgram {
    id: number; nama: string; status: string; tglDari: string; tglSampai: string; tglKedaluwarsa: string
    sesi: number; kupon: number; ditukar: number
}

export function DaftarProgram({ daftar, opsiStatus, bolehTambah }: { daftar: BarisProgram[]; opsiStatus: string[]; bolehTambah: boolean }) {
    const [buka, setBuka] = useState(false)
    const [hasil, setHasil] = useState<Hasil>(null)
    return (
        <div className="space-y-3">
            {bolehTambah && (
                <button type="button" onClick={() => { setHasil(null); setBuka(true) }}
                    className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-semibold hover:bg-muted">
                    <Plus className="h-4 w-4" /> Program baru
                </button>
            )}
            <ModalForm open={buka} onOpenChange={setBuka} lebar="sm:max-w-2xl" judul="Program kupon baru"
                keterangan="Setelah dibuat, tambahkan sesi penukaran lalu jalankan Saring & Bagi.">
                {buka && <FormProgram awal={null} opsiStatus={opsiStatus} onSelesai={(h) => { if (h) setHasil(h); setBuka(false) }} />}
            </ModalForm>
            <HasilTransaksi hasil={buka ? null : hasil} />
            {daftar.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada program kupon.</p> : (
                <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left">
                            <tr><th className="p-2">Program</th><th className="p-2">Periode pinjaman</th><th className="p-2">Berlaku s.d.</th>
                                <th className="p-2 text-right">Sesi</th><th className="p-2 text-right">Kupon</th><th className="p-2 text-right">Ditukar</th><th className="p-2">Status</th></tr>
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
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    )
}
