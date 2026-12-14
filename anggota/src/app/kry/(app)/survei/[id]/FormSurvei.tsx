"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { LoaderCircle, Send } from "lucide-react"
import { simpanSurveiAction } from "../../../aksi-survei"

const ribuan = (s: string) => (s ? Number(s).toLocaleString("id-ID") : "")

/** Kondisi agunan, taksiran harga, dan dasarnya. Simpan = draf; Kirim = ke admin (berkas wajib harus lengkap). */
export function FormSurvei({ tugasId, bisaUbah, awal }: {
    tugasId: number; bisaUbah: boolean; awal: { taksiran: string | null; dasar: string | null; kondisi: string | null }
}) {
    const router = useRouter()
    const [taksiran, setTaksiran] = useState(awal.taksiran ? String(Math.round(Number(awal.taksiran))) : "")
    const [sibuk, setSibuk] = useState<"" | "simpan" | "kirim">("")
    const [hasil, setHasil] = useState<{ ok: boolean; teks: string } | null>(null)

    const jalankan = async (form: HTMLFormElement, kirim: boolean) => {
        if (kirim && !confirm("Kirim hasil survei ke admin? Setelah dikirim, isian dan berkas tidak bisa diubah kecuali dikembalikan admin.")) return
        setSibuk(kirim ? "kirim" : "simpan"); setHasil(null)
        const f = new FormData(form)
        f.set("tugas_id", String(tugasId)); f.set("taksiran", taksiran)
        if (kirim && navigator.geolocation) {
            const p = await new Promise<GeolocationPosition | null>((ok) => navigator.geolocation.getCurrentPosition(ok, () => ok(null), { enableHighAccuracy: true, timeout: 8000 }))
            if (p) { f.set("lat", String(p.coords.latitude)); f.set("lng", String(p.coords.longitude)) }
        }
        const h = await simpanSurveiAction(f, kirim).catch(() => ({ ok: false as const, error: "Tidak ada koneksi. Coba lagi." }))
        setHasil({ ok: h.ok, teks: h.ok ? h.pesan : h.error })
        setSibuk("")
        if (h.ok) router.refresh()
    }

    const kelas = "w-full rounded-xl border border-garis bg-permukaan px-4 py-3 text-[0.9375rem] outline-none focus:border-utama disabled:opacity-70"
    return (
        <form onSubmit={(e) => { e.preventDefault(); void jalankan(e.currentTarget, true) }} className="space-y-4 pb-4">
            <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Kondisi agunan</span>
                <textarea name="kondisi" rows={4} maxLength={2000} defaultValue={awal.kondisi ?? ""} disabled={!bisaUbah} className={kelas}
                    placeholder="Kondisi bangunan, lingkungan, akses jalan, penghuni saat ini…" />
            </label>
            <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Taksiran harga agunan</span>
                <div className="flex items-center rounded-xl border border-garis bg-permukaan focus-within:border-utama">
                    <span className="pl-4 text-redup">Rp</span>
                    <input inputMode="numeric" value={ribuan(taksiran)} disabled={!bisaUbah} onChange={(e) => setTaksiran(e.target.value.replace(/\D/g, "").slice(0, 14))}
                        className="angka w-full bg-transparent px-2 py-3 text-lg font-semibold outline-none" placeholder="0" />
                </div>
            </label>
            <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Dasar taksiran</span>
                <textarea name="dasar" rows={3} maxLength={2000} defaultValue={awal.dasar ?? ""} disabled={!bisaUbah} className={kelas}
                    placeholder="Harga rumah sekitar, info warga/RT, iklan pembanding…" />
            </label>
            {hasil && <p role={hasil.ok ? "status" : "alert"} className={`rounded-xl px-4 py-3 text-sm font-medium ${hasil.ok ? "bg-utama-lembut text-utama" : "bg-keluar-lembut text-keluar"}`}>{hasil.teks}</p>}
            {bisaUbah && (
                <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={!!sibuk} onClick={(e) => void jalankan(e.currentTarget.form!, false)}
                        className="flex h-12 items-center justify-center gap-2 rounded-xl border border-garis text-sm font-semibold disabled:opacity-60">
                        {sibuk === "simpan" && <LoaderCircle size={16} className="animate-spin" />} Simpan draf
                    </button>
                    <button type="submit" disabled={!!sibuk}
                        className="flex h-12 items-center justify-center gap-2 rounded-xl bg-utama text-sm font-semibold text-pada-utama disabled:opacity-60">
                        {sibuk === "kirim" ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />} Kirim ke admin
                    </button>
                </div>
            )}
        </form>
    )
}
