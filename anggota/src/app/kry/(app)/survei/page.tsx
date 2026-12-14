import type { Metadata } from "next"
import Link from "next/link"
import { CalendarClock, ChevronRight, MapPin } from "lucide-react"
import { LABEL_STATUS_SURVEI, tugasKaryawan } from "@kopkar/backend/src/karyawan/survei.ts"
import { Kepala, Kosong } from "@/components/ui"
import { tanggalPanjang } from "@/lib/absen-karyawan"
import { pool } from "@/lib/db"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Tugas survei" }

const WARNA: Record<string, string> = {
    dikembalikan: "bg-keluar-lembut text-keluar", dikirim: "bg-tunggu/15 text-tunggu", diterima: "bg-utama-lembut text-utama",
}

/** Tugas survei agunan milik karyawan yang masuk; yang perlu dikerjakan di atas. */
export default async function TugasSurveiPage() {
    const k = await wajibKaryawan()
    const tugas = await tugasKaryawan(pool, k.id)
    return (
        <main className="px-5">
            <Kepala judul="Tugas survei" sub="Survei agunan dari admin koperasi" />
            {tugas.length === 0 ? <Kosong judul="Belum ada tugas" isi="Tugas survei dari admin koperasi tampil di sini." /> : (
                <ul className="space-y-3">
                    {tugas.map((t) => (
                        <li key={t.id}>
                            <Link href={`/survei/${t.id}`} className="block rounded-[var(--radius-kartu)] border border-garis bg-permukaan p-4 transition-colors active:bg-garis/40">
                                <div className="flex items-center justify-between gap-3">
                                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${WARNA[t.status] ?? "bg-garis/70 text-teks"}`}>{LABEL_STATUS_SURVEI[t.status]}</span>
                                    <ChevronRight size={18} className="text-redup" />
                                </div>
                                <p className="mt-2 text-lg font-bold leading-snug">{t.pemohon}</p>
                                <p className="mt-1 flex items-start gap-1.5 text-sm text-redup"><MapPin size={15} className="mt-0.5 shrink-0" />{t.alamat_agunan ?? "Alamat agunan belum diisi"}</p>
                                <div className="mt-3 flex items-center justify-between text-xs text-redup">
                                    <span className="flex items-center gap-1"><CalendarClock size={14} />{t.batas_waktu ? `Batas ${tanggalPanjang(t.batas_waktu, { day: "numeric", month: "short" })}` : "Tanpa batas waktu"}</span>
                                    <span>Berkas {t.terunggah}/{t.diminta}</span>
                                </div>
                                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-garis">
                                    <div className="h-full rounded-full bg-utama" style={{ width: `${t.diminta ? Math.round((t.terunggah / t.diminta) * 100) : 0}%` }} />
                                </div>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </main>
    )
}
