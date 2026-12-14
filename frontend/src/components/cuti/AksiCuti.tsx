"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { Ban, Check, X } from "lucide-react"
import { batalkanCutiAction, setujuiCutiAction, tolakCutiAction } from "@/app/actions/cuti"
import { beriTahu, tanyaIsian, tanyaYa } from "@/components/ui/Tanya"

/** Setujui / tolak pengajuan yang menunggu, atau batalkan cuti yang sudah disetujui. */
export function AksiCuti({ id, status, ringkas }: { id: number; status: string; ringkas: string }) {
    const router = useRouter()
    const [sibuk, mulai] = useTransition()
    const lapor = (h: { ok: true; pesan: string } | { ok: false; error: string }) => { void beriTahu(h.ok ? h.pesan : h.error, { ok: h.ok }); router.refresh() }
    const setujui = () => mulai(async () => {
        if (await tanyaYa(`Setujui ${ringkas}? Kode kehadiran hari kerja dalam rentang ini diisi otomatis bila periode gajinya masih draf.`)) lapor(await setujuiCutiAction(id))
    })
    const tolak = () => mulai(async () => {
        const a = await tanyaIsian(`Tolak ${ringkas}. Alasan tampil di aplikasi karyawan.`, { label: "Alasan penolakan", wajib: true })
        if (a) lapor(await tolakCutiAction(id, a))
    })
    const batal = () => mulai(async () => {
        if (await tanyaYa(`Batalkan ${ringkas} yang sudah disetujui? Kode cuti di periode gaji draf dikosongkan lagi.`)) lapor(await batalkanCutiAction(id))
    })
    const tombol = "inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold disabled:opacity-50"
    if (status === "menunggu") return (
        <div className="flex justify-end gap-1">
            <button type="button" onClick={tolak} disabled={sibuk} className={`${tombol} text-red-600 hover:bg-red-50`}><X className="h-4 w-4" />Tolak</button>
            <button type="button" onClick={setujui} disabled={sibuk} className={`${tombol} bg-emerald-600 text-white hover:bg-emerald-700`}><Check className="h-4 w-4" />Setujui</button>
        </div>
    )
    if (status === "disetujui") return (
        <div className="flex justify-end"><button type="button" onClick={batal} disabled={sibuk} className={`${tombol} text-muted-foreground hover:bg-muted`}><Ban className="h-4 w-4" />Batalkan</button></div>
    )
    return null
}
