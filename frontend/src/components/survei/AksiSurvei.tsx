"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Ban, CheckCircle2, Undo2 } from "lucide-react"
import { batalkanSurveiAction, kembalikanSurveiAction, terimaSurveiAction } from "@/app/actions/survei"
import { Field, SubmitButton } from "@/components/transaksi/common"
import { InputUang } from "@/components/ui/InputUang"
import { beriTahu, tanyaIsian, tanyaYa } from "@/components/ui/Tanya"

/** Terima (nilai pasar dari taksiran, bisa disesuaikan), kembalikan dengan catatan, atau batalkan tugas survei. */
export function AksiSurvei({ id, status, taksiran, surveyor, izin }: {
    id: number; status: string; taksiran: string | null; surveyor: string; izin: { ubah: boolean; hapus: boolean }
}) {
    const router = useRouter()
    const [sibuk, mulai] = useTransition()
    const [nilai, setNilai] = useState(taksiran ? String(Number(taksiran)) : "")
    const [catatan, setCatatan] = useState("")
    const lapor = (h: { ok: true; pesan: string } | { ok: false; error: string }) => {
        void beriTahu(h.ok ? h.pesan : h.error, { ok: h.ok })
        router.refresh()
    }
    const terima = () => mulai(async () => {
        if (!(await tanyaYa(`Terima survei? Nilai pasar agunan diisi Rp ${Number(nilai || 0).toLocaleString("id-ID")}, nilai maks LTV dihitung ulang, penilai = ${surveyor}.`))) return
        lapor(await terimaSurveiAction(id, nilai, catatan))
    })
    const kembalikan = () => mulai(async () => {
        const c = await tanyaIsian(`Kembalikan ke ${surveyor} untuk diperbaiki. Catatan ini tampil di HP surveyor.`, { label: "Catatan perbaikan", wajib: true })
        if (c) lapor(await kembalikanSurveiAction(id, c))
    })
    const batal = () => mulai(async () => {
        if (await tanyaYa(`Batalkan tugas survei ${surveyor}? Tugas hilang dari HP surveyor dan pengajuan bisa ditugaskan lagi.`)) lapor(await batalkanSurveiAction(id))
    })

    return (
        <div className="space-y-4">
            {status === "dikirim" && izin.ubah && (
                <form onSubmit={(e) => { e.preventDefault(); terima() }} className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50/50 p-4 dark:bg-emerald-500/5">
                    <Field label="Nilai pasar agunan yang diterima" hint="Bawaan dari taksiran surveyor; ubah bila admin menilai lain.">
                        <InputUang value={nilai} onChange={setNilai} required />
                    </Field>
                    <Field label="Catatan (opsional)">
                        <input value={catatan} onChange={(e) => setCatatan(e.target.value)} maxLength={1000}
                            className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" />
                    </Field>
                    <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={kembalikan} disabled={sibuk}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md border px-4 text-sm font-semibold hover:bg-muted disabled:opacity-50">
                            <Undo2 className="h-4 w-4" /> Kembalikan
                        </button>
                        <SubmitButton pending={sibuk}><CheckCircle2 className="h-4 w-4" /> Terima</SubmitButton>
                    </div>
                </form>
            )}
            {status !== "diterima" && status !== "batal" && izin.hapus && (
                <button type="button" onClick={batal} disabled={sibuk}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
                    <Ban className="h-4 w-4" /> Batalkan tugas
                </button>
            )}
        </div>
    )
}
