"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Camera, CircleCheck, FileText, LoaderCircle, Paperclip, Trash2 } from "lucide-react"
import { hapusBerkasSurveiAction, unggahBerkasSurveiAction } from "../../../aksi-survei"

type Diminta = { jenis_berkas_id: string; nama: string; tipe: string; wajib: boolean; berkas: { id: string; mime: string }[] }

/** Foto dikecilkan di HP (sisi panjang 1600 px, JPEG 0,8) supaya cepat terunggah di sinyal lemah; PDF dikirim apa adanya. */
async function kecilkan(f: File): Promise<Blob> {
    if (!f.type.startsWith("image/")) return f
    const gambar = await createImageBitmap(f).catch(() => null)
    if (!gambar) return f
    const skala = Math.min(1, 1600 / Math.max(gambar.width, gambar.height))
    const c = document.createElement("canvas")
    c.width = Math.round(gambar.width * skala); c.height = Math.round(gambar.height * skala)
    c.getContext("2d")!.drawImage(gambar, 0, 0, c.width, c.height)
    return (await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8))) ?? f
}

/** Lokasi HP saat berkas diambil (bila diizinkan); tidak menghalangi unggah bila gagal. */
const lokasi = () => new Promise<GeolocationCoordinates | null>((ok) => {
    if (!navigator.geolocation) return ok(null)
    navigator.geolocation.getCurrentPosition((p) => ok(p.coords), () => ok(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 })
})

function SatuJenis({ tugasId, d, bisaUbah }: { tugasId: number; d: Diminta; bisaUbah: boolean }) {
    const router = useRouter()
    const input = useRef<HTMLInputElement>(null)
    const [sibuk, setSibuk] = useState(false)
    const [galat, setGalat] = useState("")

    const unggah = async (daftar: FileList | null) => {
        if (!daftar?.length) return
        setSibuk(true); setGalat("")
        const posisi = await lokasi()
        for (const file of Array.from(daftar)) {
            const f = new FormData()
            f.set("tugas_id", String(tugasId)); f.set("jenis_berkas_id", d.jenis_berkas_id); f.set("uuid", crypto.randomUUID())
            f.set("berkas", await kecilkan(file), file.name)
            if (posisi) { f.set("lat", String(posisi.latitude)); f.set("lng", String(posisi.longitude)) }
            // Coba ulang sekali dengan uuid yang sama bila koneksi putus (server mengabaikan dobel).
            const kirim = () => unggahBerkasSurveiAction(f)
            const h = await kirim().catch(() => kirim()).catch(() => ({ ok: false as const, error: "Tidak ada koneksi. Coba lagi." }))
            if (!h.ok) { setGalat(h.error); break }
        }
        if (input.current) input.current.value = ""
        setSibuk(false)
        router.refresh()
    }
    const hapus = async (id: string) => {
        if (!confirm(`Hapus ${d.nama} ini?`)) return
        setSibuk(true)
        const h = await hapusBerkasSurveiAction(Number(id), tugasId)
        if (!h.ok) setGalat(h.error)
        setSibuk(false)
        router.refresh()
    }
    const ada = d.berkas.length > 0
    return (
        <li className="px-5 py-4">
            <div className="flex items-center gap-3">
                {ada ? <CircleCheck size={20} className="shrink-0 text-masuk" /> : <span className={`size-5 shrink-0 rounded-full border-2 ${d.wajib ? "border-keluar/60" : "border-garis"}`} />}
                <div className="min-w-0 flex-1">
                    <p className="font-medium">{d.nama}</p>
                    <p className="text-xs text-redup">{d.wajib ? "Wajib" : "Tidak wajib"} · {d.tipe === "dokumen" ? "foto atau PDF" : "foto"}</p>
                </div>
                {bisaUbah && (
                    <button type="button" disabled={sibuk} onClick={() => input.current?.click()}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-utama px-3.5 text-sm font-semibold text-pada-utama disabled:opacity-60">
                        {sibuk ? <LoaderCircle size={16} className="animate-spin" /> : d.tipe === "dokumen" ? <Paperclip size={16} /> : <Camera size={16} />}
                        {ada ? "Tambah" : "Ambil"}
                    </button>
                )}
                <input ref={input} type="file" hidden multiple onChange={(e) => unggah(e.target.files)}
                    accept={d.tipe === "dokumen" ? "image/*,application/pdf" : "image/*"} {...(d.tipe === "foto" ? { capture: "environment" as const } : {})} />
            </div>
            {ada && (
                <div className="mt-3 flex gap-2 overflow-x-auto">
                    {d.berkas.map((b) => (
                        <div key={b.id} className="relative shrink-0">
                            <a href={`/survei-berkas/${b.id}`} target="_blank" rel="noreferrer" className="block size-20 overflow-hidden rounded-xl border border-garis bg-garis/40">
                                {b.mime === "application/pdf"
                                    ? <span className="grid size-full place-items-center text-xs text-redup"><FileText size={22} />PDF</span>
                                    // eslint-disable-next-line @next/next/no-img-element
                                    : <img src={`/survei-berkas/${b.id}`} alt={d.nama} className="size-full object-cover" />}
                            </a>
                            {bisaUbah && (
                                <button type="button" onClick={() => hapus(b.id)} aria-label="Hapus" disabled={sibuk}
                                    className="absolute -right-1.5 -top-1.5 grid size-7 place-items-center rounded-full bg-keluar text-white shadow"><Trash2 size={14} /></button>
                            )}
                        </div>
                    ))}
                </div>
            )}
            {galat && <p role="alert" className="mt-2 text-sm font-medium text-keluar">{galat}</p>}
        </li>
    )
}

export function BerkasSurvei({ tugasId, daftar, bisaUbah }: { tugasId: number; daftar: Diminta[]; bisaUbah: boolean }) {
    return (
        <section className="-mx-5 border-y border-garis">
            <ul className="divide-y divide-garis">{daftar.map((d) => <SatuJenis key={d.jenis_berkas_id} tugasId={tugasId} d={d} bisaUbah={bisaUbah} />)}</ul>
        </section>
    )
}
