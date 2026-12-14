import type { Metadata } from "next"
import { daftarCutiKaryawan, JENIS_CUTI, LABEL_STATUS_CUTI, sisaCutiTahunan } from "@kopkar/backend/src/karyawan/cuti.ts"
import { JudulBagian, Kartu, Kepala, Kosong } from "@/components/ui"
import { hariIniJakarta, tanggalPanjang } from "@/lib/absen-karyawan"
import { pool } from "@/lib/db"
import { wajibKaryawan } from "@/lib/karyawan"
import { BatalCuti, FormCuti } from "./FormCuti"

export const metadata: Metadata = { title: "Cuti & izin" }

const WARNA: Record<string, string> = {
    menunggu: "bg-tunggu/15 text-tunggu", disetujui: "bg-utama-lembut text-utama", ditolak: "bg-keluar-lembut text-keluar", batal: "bg-garis/70 text-redup",
}
const pendek = (t: string) => tanggalPanjang(t, { day: "numeric", month: "short", year: "numeric" })

/** Ajukan cuti/izin (sakit wajib surat dokter) dan lihat status pengajuan; diputus admin di Kepegawaian → Cuti Karyawan. */
export default async function CutiPage() {
    const k = await wajibKaryawan()
    const tahun = Number(hariIniJakarta().slice(0, 4))
    const [sisa, daftar] = await Promise.all([sisaCutiTahunan(pool, k.id, tahun), daftarCutiKaryawan(pool, k.id)])
    return (
        <main className="px-5">
            <Kepala judul="Cuti & izin" sub="Diajukan ke admin koperasi" kembali="/beranda" />
            <section className="hero rounded-[var(--radius-kartu)] p-5">
                <p className="relative text-xs font-semibold uppercase tracking-[0.12em] opacity-80">Sisa cuti tahunan {tahun}</p>
                <p className="angka relative mt-1 text-[2.25rem] font-bold leading-none">{sisa.sisa} <span className="text-base font-semibold opacity-80">dari {sisa.hak} hari</span></p>
                <p className="relative mt-2 text-xs opacity-75">Terpakai {sisa.terpakai} hari kerja (termasuk yang menunggu persetujuan).</p>
            </section>

            <JudulBagian>Ajukan</JudulBagian>
            <FormCuti jenis={Object.entries(JENIS_CUTI).map(([value, label]) => ({ value, label }))} hariIni={hariIniJakarta()} />

            <JudulBagian>Pengajuan saya</JudulBagian>
            {daftar.length === 0 ? <Kosong judul="Belum ada pengajuan" /> : (
                <Kartu className="mb-4">
                    <ul className="divide-y divide-garis">
                        {daftar.map((c) => (
                            <li key={c.id} className="px-5 py-3.5">
                                <div className="flex items-center justify-between gap-3">
                                    <p className="font-semibold">{JENIS_CUTI[c.jenis]}</p>
                                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${WARNA[c.status]}`}>{LABEL_STATUS_CUTI[c.status]}</span>
                                </div>
                                <p className="mt-0.5 text-sm text-redup">{c.dari === c.sampai ? pendek(c.dari) : `${pendek(c.dari)} – ${pendek(c.sampai)}`} · {c.hari_kerja} hari kerja</p>
                                {c.alasan && <p className="mt-1 text-sm">{c.alasan}</p>}
                                {c.alasan_tolak && <p className="mt-1 text-sm font-medium text-keluar">Alasan ditolak: {c.alasan_tolak}</p>}
                                <div className="mt-1.5 flex items-center gap-4 text-sm">
                                    {c.ada_lampiran && <a href={`/cuti-lampiran/${c.id}`} target="_blank" rel="noreferrer" className="font-medium text-utama">Lihat lampiran</a>}
                                    {c.status === "menunggu" && <BatalCuti id={Number(c.id)} />}
                                </div>
                            </li>
                        ))}
                    </ul>
                </Kartu>
            )}
        </main>
    )
}
