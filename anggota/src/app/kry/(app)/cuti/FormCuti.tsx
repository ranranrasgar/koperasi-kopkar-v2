"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle, Paperclip, Send } from "lucide-react"
import { ajukanCutiAction, batalkanCutiAction } from "../../aksi-cuti"

/** Foto surat dikecilkan (sisi panjang 1600 px, JPEG 0,8); PDF dikirim apa adanya. */
async function kecilkan(f: File): Promise<Blob> {
    if (!f.type.startsWith("image/")) return f
    const g = await createImageBitmap(f).catch(() => null)
    if (!g) return f
    const s = Math.min(1, 1600 / Math.max(g.width, g.height))
    const c = document.createElement("canvas")
    c.width = Math.round(g.width * s); c.height = Math.round(g.height * s)
    c.getContext("2d")!.drawImage(g, 0, 0, c.width, c.height)
    return (await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8))) ?? f
}

export function FormCuti({ jenis, hariIni }: { jenis: { value: string; label: string }[]; hariIni: string }) {
    const router = useRouter()
    const form = useRef<HTMLFormElement>(null)
    const [pilih, setPilih] = useState("ANN")
    const [dari, setDari] = useState(hariIni)
    const [berkas, setBerkas] = useState<File | null>(null)
    const [sibuk, setSibuk] = useState(false)
    const [hasil, setHasil] = useState<{ ok: boolean; teks: string } | null>(null)

    const kirim = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setSibuk(true); setHasil(null)
        const f = new FormData(e.currentTarget)
        f.delete("lampiran")
        if (berkas) f.set("lampiran", await kecilkan(berkas), berkas.name)
        const h = await ajukanCutiAction(f).catch(() => ({ ok: false as const, error: "Tidak ada koneksi. Coba lagi." }))
        setHasil({ ok: h.ok, teks: h.ok ? h.pesan : h.error })
        setSibuk(false)
        if (h.ok) { form.current?.reset(); setBerkas(null); setPilih("ANN"); setDari(hariIni); router.refresh() }
    }
    const kelas = "w-full rounded-xl border border-garis bg-permukaan px-4 py-3 text-[0.9375rem] outline-none focus:border-utama"
    return (
        <form ref={form} onSubmit={kirim} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
                {jenis.map((j) => (
                    <label key={j.value} className={`flex h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold transition-colors ${pilih === j.value ? "border-utama bg-utama-lembut text-utama" : "border-garis bg-permukaan"}`}>
                        <input type="radio" name="jenis" value={j.value} checked={pilih === j.value} onChange={() => setPilih(j.value)} className="sr-only" />{j.label}
                    </label>
                ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="mb-1 block text-sm font-medium">Mulai</span>
                    <input type="date" name="dari" required value={dari} onChange={(e) => setDari(e.target.value)} className={kelas} /></label>
                <label className="block"><span className="mb-1 block text-sm font-medium">Sampai</span>
                    <input type="date" name="sampai" required min={dari} defaultValue={hariIni} key={dari} className={kelas} /></label>
            </div>
            <label className="block"><span className="mb-1 block text-sm font-medium">Alasan</span>
                <textarea name="alasan" required rows={2} maxLength={500} className={kelas} placeholder={pilih === "MED" ? "mis. demam, istirahat sesuai surat dokter" : "mis. acara keluarga"} /></label>
            <label className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-sm ${pilih === "MED" && !berkas ? "border-keluar/60 text-keluar" : "border-garis text-redup"}`}>
                <Paperclip size={17} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{berkas ? berkas.name : pilih === "MED" ? "Lampirkan surat dokter (wajib)" : "Lampiran (opsional)"}</span>
                <input type="file" name="lampiran" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setBerkas(e.target.files?.[0] ?? null)} />
            </label>
            <p className="text-xs text-redup">Hanya hari kerja yang dihitung. Sakit boleh diajukan setelahnya (paling lama 30 hari ke belakang).</p>
            {hasil && <p role={hasil.ok ? "status" : "alert"} className={`rounded-xl px-4 py-3 text-sm font-medium ${hasil.ok ? "bg-utama-lembut text-utama" : "bg-keluar-lembut text-keluar"}`}>{hasil.teks}</p>}
            <button type="submit" disabled={sibuk} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-utama text-base font-semibold text-pada-utama disabled:opacity-60">
                {sibuk ? <LoaderCircle size={18} className="animate-spin" /> : <Send size={17} />} Ajukan ke admin
            </button>
        </form>
    )
}

export function BatalCuti({ id }: { id: number }) {
    const router = useRouter()
    const [sibuk, setSibuk] = useState(false)
    return (
        <button type="button" disabled={sibuk} className="font-medium text-keluar disabled:opacity-50" onClick={async () => {
            if (!confirm("Batalkan pengajuan ini?")) return
            setSibuk(true)
            const h = await batalkanCutiAction(id)
            if (!h.ok) alert(h.error)
            setSibuk(false)
            router.refresh()
        }}>Batalkan</button>
    )
}
