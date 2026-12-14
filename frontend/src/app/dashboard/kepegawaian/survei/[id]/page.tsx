import Link from "next/link"
import { notFound } from "next/navigation"
import { ChevronLeft, FileText, MapPin } from "lucide-react"
import { detailTugasAdmin } from "@kopkar/backend/src/karyawan/survei.ts"
import { AksiSurvei } from "@/components/survei/AksiSurvei"
import { LencanaStatus } from "@/components/survei/LencanaStatus"
import { FormCard } from "@/components/transaksi/common"
import { bolehAksi, MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { formatRupiah } from "@/lib/format"
import { wajibIzin } from "@/lib/operator"

const peta = (lat: string | null, lng: string | null) => lat && lng ? `https://www.google.com/maps?q=${lat},${lng}` : null

/** Rincian satu tugas survei: data agunan, hasil surveyor (kondisi, taksiran, foto), dan tinjauan admin. */
export default async function DetailSurveiPage({ params }: PageProps<"/dashboard/kepegawaian/survei/[id]">) {
    const o = await wajibIzin("/dashboard/kepegawaian/survei/[id]")
    const { id } = await params
    if (!/^\d+$/.test(id)) notFound()
    const t = await detailTugasAdmin(pool, Number(id))
    if (!t) notFound()
    const izin = { ubah: bolehAksi(o.izin, o.aksiTolak, [MENU.penugasanSurvei], "ubah"), hapus: bolehAksi(o.izin, o.aksiTolak, [MENU.penugasanSurvei], "hapus") }
    const baris = (label: string, nilai: React.ReactNode) => (
        <div className="flex justify-between gap-4 border-b py-1.5 text-sm last:border-0"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{nilai || "-"}</dd></div>
    )
    const kunjungan = peta(t.kunjungan_lat, t.kunjungan_lng)
    return (
        <div className="max-w-5xl space-y-6">
            <Link href="/dashboard/kepegawaian/survei" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" /> Penugasan Survei</Link>
            <div className="grid gap-6 md:grid-cols-2">
                <FormCard title={`Survei agunan ${t.pemohon}`} description={`Pengajuan ${t.pengajuan_id} · ${t.nama_kredit ?? ""}`}>
                    <dl>
                        {baris("Status", <LencanaStatus status={t.status} />)}
                        {baris("Anggota", `${t.pemohon} (${t.kd_anggota})`)}
                        {baris("Telepon", t.hp)}
                        {baris("Pinjaman diajukan", formatRupiah(Number(t.rp_pinjaman_pokok)))}
                        {baris("Alamat agunan", t.alamat_agunan)}
                        {baris("Sertifikat", [t.jenis_sertifikat, t.no_sertifikat, t.atas_nama && `a.n. ${t.atas_nama}`].filter(Boolean).join(" · "))}
                        {baris("Luas tanah / bangunan", `${t.luas_tanah ?? "-"} / ${t.luas_bangunan ?? "-"} m²`)}
                        {baris("Nilai pasar tercatat", t.nilai_pasar ? formatRupiah(Number(t.nilai_pasar)) : null)}
                        {baris("Surveyor", `${t.surveyor} (${t.kode_surveyor})`)}
                        {baris("Ditugaskan", `${t.ditugaskan_pada} oleh ${t.ditugaskan_oleh}`)}
                        {baris("Batas waktu", t.batas_waktu)}
                        {baris("Catatan admin", t.catatan_admin)}
                    </dl>
                </FormCard>
                <FormCard title="Hasil survei" description={t.dikirim_pada ? `Dikirim ${t.dikirim_pada}` : "Belum dikirim surveyor."}>
                    <dl>
                        {baris("Taksiran harga", t.taksiran_nilai ? <span className="text-base">{formatRupiah(Number(t.taksiran_nilai))}</span> : null)}
                        {baris("Dasar taksiran", <span className="whitespace-pre-line">{t.taksiran_dasar}</span>)}
                        {baris("Kondisi agunan", <span className="whitespace-pre-line">{t.kondisi}</span>)}
                        {baris("Lokasi kunjungan", kunjungan && <a href={kunjungan} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 underline"><MapPin className="h-3.5 w-3.5" />Buka peta</a>)}
                        {t.ditinjau_oleh && baris("Ditinjau", `${t.ditinjau_oleh}${t.catatan_tinjau ? `: ${t.catatan_tinjau}` : ""}`)}
                        {t.nilai_diterima && baris("Nilai diterima", formatRupiah(Number(t.nilai_diterima)))}
                    </dl>
                    <div className="mt-4"><AksiSurvei id={Number(t.id)} status={t.status} taksiran={t.taksiran_nilai} surveyor={t.surveyor} izin={izin} /></div>
                </FormCard>
            </div>
            <FormCard title="Foto dan dokumen" description="Klik untuk membuka ukuran penuh. Titik peta = lokasi HP saat berkas diambil (bila diizinkan).">
                <div className="space-y-5">
                    {t.berkas.map((d) => (
                        <div key={d.jenis_berkas_id}>
                            <p className="mb-2 text-sm font-semibold">{d.nama} {d.wajib && <span className="text-xs font-normal text-muted-foreground">(wajib)</span>}
                                {d.berkas.length === 0 && <span className="ml-2 text-xs font-normal text-amber-700">belum ada</span>}</p>
                            <div className="flex flex-wrap gap-3">
                                {d.berkas.map((b) => (
                                    <div key={b.id} className="w-40">
                                        <a href={`/api/survei-berkas/${b.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border bg-muted">
                                            {b.mime === "application/pdf"
                                                ? <span className="flex h-28 items-center justify-center gap-1 text-sm"><FileText className="h-5 w-5" />PDF</span>
                                                // eslint-disable-next-line @next/next/no-img-element
                                                : <img src={`/api/survei-berkas/${b.id}`} alt={d.nama} className="h-28 w-full object-cover" loading="lazy" />}
                                        </a>
                                        <p className="mt-1 text-[11px] text-muted-foreground">{b.diambil_pada}
                                            {peta(b.lat, b.lng) && <> · <a href={peta(b.lat, b.lng)!} target="_blank" rel="noreferrer" className="underline">peta</a></>}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </FormCard>
        </div>
    )
}
