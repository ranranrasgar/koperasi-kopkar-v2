"use client"

import { useState, useTransition } from "react"
import { QrCode, Search } from "lucide-react"
import { LABEL_PERINGATAN, type Peringatan } from "@kopkar/backend/src/kupon-umum.ts"
import type { HasilTukar, InfoKupon } from "@kopkar/backend/src/kupon.ts"
import { batalTukarAction, cariKuponAction, tukarAction } from "@/app/actions/kupon"
import type { Hasil } from "@/app/actions/transaksi"
import { HasilTransaksi } from "@/components/transaksi/common"
import { PindaiQr } from "@/components/transaksi/PindaiQr"
import { Input } from "@/components/ui/input"
import { tanyaIsian } from "@/components/ui/Tanya"
import { KartuKupon } from "./KartuKupon"

const tombol = "inline-flex h-10 items-center gap-2 rounded-md border px-4 text-sm font-semibold hover:bg-muted disabled:opacity-50"
const ALASAN: Record<string, string> = {
    sudah_ditukar: "Kupon SUDAH DITUKAR sebelumnya.", kedaluwarsa: "Kupon sudah kedaluwarsa.", tidak_berlaku: "Kupon tidak berlaku (dibatalkan, atau program sudah ditutup).",
}

/** Layar petugas penukaran: pindai QR / cari kode, periksa, serahkan. */
export function LayarTukar({ bolehBatal }: { bolehBatal: boolean }) {
    const [q, setQ] = useState("")
    const [daftar, setDaftar] = useState<InfoKupon[] | null>(null)
    const [pilih, setPilih] = useState<InfoKupon | null>(null)
    const [diambil, setDiambil] = useState("")
    const [tukar, setTukar] = useState<(HasilTukar & { modeUji?: boolean }) | null>(null)
    const [galat, setGalat] = useState("")
    const [pesan, setPesan] = useState<Hasil>(null)
    const [pindai, setPindai] = useState(false)
    const [sibuk, mulai] = useTransition()

    const reset = () => { setPilih(null); setTukar(null); setDiambil(""); setGalat(""); setPesan(null) }
    const cari = (teks: string) => mulai(async () => {
        reset()
        const r = await cariKuponAction(teks)
        if ("error" in r) { setGalat(r.error); setDaftar(null); return }
        setDaftar(r)
        if (r.length === 1) setPilih(r[0])
    })
    const serahkan = (abaikan: Peringatan[]) => mulai(async () => {
        if (!pilih) return
        const h = await tukarAction(pilih.id, diambil, abaikan)
        if ("error" in h) { setGalat(h.error); return }
        setTukar(h); setPilih(h.kupon)
    })
    const batalkan = async () => {
        if (!pilih) return
        const a = await tanyaIsian("Alasan membatalkan penukaran:", { judul: "Batalkan penukaran", minimal: 5 })
        if (a === null) return
        mulai(async () => { const h = await batalTukarAction(pilih.id, a); setPesan(h); if (h?.ok) cari(pilih.kode ?? "") })
    }
    const perlu = tukar && !tukar.ok && tukar.alasan === "perlu_konfirmasi" ? tukar.peringatan : null

    return (
        <div className="space-y-4">
            <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) cari(q) }}>
                <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode kupon, kode anggota, atau nama" aria-label="Cari kupon" className="h-10 w-80" />
                <button type="submit" className={tombol} disabled={sibuk}><Search className="h-4 w-4" /> Cari</button>
                <button type="button" className={tombol} onClick={() => setPindai(true)}><QrCode className="h-4 w-4" /> Pindai QR</button>
            </form>
            <PindaiQr<InfoKupon> buka={pindai} onTutup={() => setPindai(false)} judul="Pindai QR kupon" keterangan="Arahkan QR kupon di HP anggota ke kamera."
                baca={async (teks) => {
                    const r = await cariKuponAction(teks)
                    if ("error" in r) return { ok: false, error: r.error }
                    return r.length === 1 ? { ok: true, anggota: r[0] } : { ok: false, error: "Kupon tidak ditemukan" }
                }}
                onHasil={(k) => { reset(); setQ(k.kode ?? ""); setDaftar([k]); setPilih(k) }} />
            {galat && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-2.5 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-400">{galat}</p>}
            <HasilTransaksi hasil={pesan} />

            {daftar && !pilih && (daftar.length === 0 ? <p className="text-sm text-muted-foreground">Kupon tidak ditemukan.</p> : (
                <ul className="divide-y rounded-lg border">
                    {daftar.map((k) => (
                        <li key={k.id}><button type="button" onClick={() => { reset(); setPilih(k) }} className="w-full p-3 text-left text-sm hover:bg-muted">
                            <span className="font-medium">{k.nama}</span> <span className="text-muted-foreground">{k.kodeAgt} · {k.program} · {k.sesi} · {k.kode} · {k.status}</span>
                        </button></li>
                    ))}
                </ul>
            ))}

            {pilih && (
                <div className="max-w-[36rem] space-y-3">
                    <KartuKupon k={pilih} besar />
                    {tukar?.ok && tukar.modeUji && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">MODE UJI: penukaran TIDAK tersimpan. Jangan serahkan hadiah; minta admin mengubah ke mode Live.</p>}
                    {tukar?.ok && !tukar.modeUji && <p role="status" className="rounded-md border border-green-300 bg-green-50 p-3 font-semibold text-green-800 dark:bg-green-500/10 dark:text-green-300">Berhasil. Serahkan hadiah kepada anggota.</p>}
                    {tukar && !tukar.ok && tukar.alasan !== "perlu_konfirmasi" && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-400">{ALASAN[tukar.alasan]}</p>}
                    {!tukar && pilih.status !== "aktif" && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-red-700 dark:bg-red-500/10 dark:text-red-400">Kupon ini {pilih.status === "ditukar" ? "sudah ditukar" : "tidak berlaku"}.</p>}
                    {perlu && (
                        <div role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                            <p className="font-semibold">Perhatian:</p>
                            <ul className="list-disc pl-5">{perlu.map((p) => <li key={p}>{LABEL_PERINGATAN[p]}</li>)}</ul>
                            <button type="button" className={tombol} disabled={sibuk} onClick={() => serahkan(perlu)}>Tetap serahkan</button>
                        </div>
                    )}
                    {pilih.status === "aktif" && !tukar?.ok && !perlu && (
                        <div className="flex flex-wrap items-center gap-2">
                            <Input value={diambil} onChange={(e) => setDiambil(e.target.value)} maxLength={100} placeholder="Diambil oleh (bila diwakilkan)" aria-label="Diambil oleh" className="h-10 w-64" />
                            <button type="button" className={`${tombol} border-primary bg-primary text-primary-foreground hover:bg-primary/90`} disabled={sibuk} onClick={() => serahkan([])}>Serahkan</button>
                        </div>
                    )}
                    {pilih.status === "ditukar" && bolehBatal && <button type="button" className={`${tombol} text-red-600`} disabled={sibuk} onClick={batalkan}>Batalkan penukaran</button>}
                </div>
            )}
        </div>
    )
}
