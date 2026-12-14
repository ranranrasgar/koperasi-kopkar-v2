import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { MapPin, MessageSquareWarning, Phone } from "lucide-react"
import { detailTugasKaryawan, LABEL_STATUS_SURVEI } from "@kopkar/backend/src/karyawan/survei.ts"
import { Baris, JudulBagian, Kartu, Kepala } from "@/components/ui"
import { pool } from "@/lib/db"
import { wajibKaryawan } from "@/lib/karyawan"
import { BerkasSurvei } from "./BerkasSurvei"
import { FormSurvei } from "./FormSurvei"

export const metadata: Metadata = { title: "Survei agunan" }

/** Satu tugas survei: kontak pemohon dan data agunan (tanpa data keuangan), berkas yang diminta, dan isian taksiran. */
export default async function SurveiPage({ params }: { params: Promise<{ id: string }> }) {
    const k = await wajibKaryawan()
    const { id } = await params
    const t = /^\d+$/.test(id) ? await detailTugasKaryawan(pool, k.id, Number(id)) : null
    if (!t) notFound()
    const bisaUbah = ["ditugaskan", "dikerjakan", "dikembalikan"].includes(t.status)
    const alamat = t.alamat_agunan ?? t.alamat_pemohon
    return (
        <main className="px-5">
            <Kepala judul={t.pemohon} sub={LABEL_STATUS_SURVEI[t.status]} kembali="/survei" />

            {t.status === "dikembalikan" && t.catatan_tinjau && (
                <p className="mb-4 flex gap-2 rounded-xl bg-keluar-lembut px-4 py-3 text-sm font-medium text-keluar">
                    <MessageSquareWarning size={18} className="mt-px shrink-0" /><span><b>Perlu diperbaiki:</b> {t.catatan_tinjau}</span>
                </p>
            )}
            {t.catatan_admin && <p className="mb-4 rounded-xl bg-utama-lembut px-4 py-3 text-sm"><b>Catatan admin:</b> {t.catatan_admin}</p>}

            <div className="grid grid-cols-2 gap-2">
                <a href={t.hp ? `tel:${t.hp.replace(/[^\d+]/g, "")}` : undefined} aria-disabled={!t.hp}
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-garis bg-permukaan text-sm font-semibold aria-disabled:opacity-50">
                    <Phone size={17} className="text-utama" /> Telepon
                </a>
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(alamat)}`} target="_blank" rel="noreferrer"
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-garis bg-permukaan text-sm font-semibold">
                    <MapPin size={17} className="text-utama" /> Buka peta
                </a>
            </div>

            <JudulBagian>Data agunan</JudulBagian>
            <Kartu className="px-5">
                <dl className="divide-y divide-garis">
                    <Baris label="Alamat agunan" nilai={t.alamat_agunan ?? "-"} />
                    <Baris label="Alamat pemohon" nilai={t.alamat_pemohon || "-"} />
                    <Baris label="Telepon" nilai={t.hp || "-"} />
                    <Baris label="Sertifikat" nilai={[t.jenis_sertifikat, t.atas_nama && `a.n. ${t.atas_nama}`].filter(Boolean).join(" · ") || "-"} />
                    <Baris label="Luas tanah / bangunan" nilai={`${t.luas_tanah ? Number(t.luas_tanah) : "-"} / ${t.luas_bangunan ? Number(t.luas_bangunan) : "-"} m²`} />
                    {t.batas_waktu && <Baris label="Batas waktu" nilai={t.batas_waktu} />}
                </dl>
            </Kartu>

            <JudulBagian>Foto & dokumen</JudulBagian>
            <BerkasSurvei tugasId={Number(t.id)} daftar={t.berkas} bisaUbah={bisaUbah} />

            <JudulBagian>Hasil survei</JudulBagian>
            <FormSurvei tugasId={Number(t.id)} bisaUbah={bisaUbah} awal={{ taksiran: t.taksiran_nilai, dasar: t.taksiran_dasar, kondisi: t.kondisi }} />
        </main>
    )
}
