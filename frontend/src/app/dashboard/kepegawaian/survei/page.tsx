import Link from "next/link"
import { daftarJenisBerkas, daftarPerluSurvei, daftarSurveyor, daftarTugasSurvei } from "@kopkar/backend/src/karyawan/survei.ts"
import { simpanJenisBerkasAction } from "@/app/actions/survei"
import { DaftarEdit } from "@/components/master/DaftarEdit"
import type { FieldSpec } from "@/components/master/FormEdit"
import { LencanaStatus } from "@/components/survei/LencanaStatus"
import { TugaskanSurvei } from "@/components/survei/TugaskanSurvei"
import { FormCard } from "@/components/transaksi/common"
import { bolehAksi, MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { formatRupiah } from "@/lib/format"
import { wajibIzin } from "@/lib/operator"

const th = "px-3 py-2 text-left font-semibold"
const FIELD_JENIS: FieldSpec[] = [
    { name: "nama", label: "Nama berkas", required: true, hint: "mis. Foto tampak depan, Foto akses jalan, Salinan PBB" },
    { name: "tipe", label: "Tipe", type: "select", options: [{ value: "foto", label: "Foto (kamera)" }, { value: "dokumen", label: "Dokumen (foto atau PDF)" }] },
    { name: "urut", label: "Urutan", type: "number" },
    { name: "wajib_bawaan", label: "Wajib (bawaan saat menugaskan)", type: "checkbox" },
    { name: "aktif", label: "Aktif", type: "checkbox" },
]

/** Penugasan survei agunan ke karyawan (aplikasi kry.), tinjau hasilnya, dan master jenis berkas. */
export default async function PenugasanSurveiPage() {
    const o = await wajibIzin("/dashboard/kepegawaian/survei")
    const [perlu, tugas, surveyor, jenis] = await Promise.all([
        daftarPerluSurvei(pool).catch(kosong), daftarTugasSurvei(pool).catch(kosong), daftarSurveyor(pool).catch(kosong), daftarJenisBerkas(pool).catch(kosong),
    ])
    const bolehTambah = bolehAksi(o.izin, o.aksiTolak, [MENU.penugasanSurvei], "tambah")
    const belumTugas = perlu.filter((p) => !p.tugas_id || p.status_tugas === "diterima")
    return (
        <div className="max-w-6xl space-y-6">
            <FormCard title="Pengajuan perlu survei" description="Pengajuan beragunan yang belum diputus (tahap verifikasi/appraisal) dan belum punya tugas survei berjalan. Tugaskan ke karyawan; ia mengerjakannya di aplikasi karyawan.">
                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted text-xs text-muted-foreground">
                            <tr><th className={th}>No.</th><th className={th}>Anggota</th><th className={th}>Produk</th><th className={th}>Alamat agunan</th><th className={th}>Tahap</th><th className={th}>Survei terakhir</th><th className={th}></th></tr>
                        </thead>
                        <tbody>
                            {belumTugas.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Tidak ada pengajuan beragunan yang menunggu survei.</td></tr>}
                            {belumTugas.map((p) => (
                                <tr key={p.pengajuan_id} className="border-t">
                                    <td className="px-3 py-2 font-mono text-xs">{p.pengajuan_id}</td>
                                    <td className="px-3 py-2"><span className="font-medium">{p.nama}</span> <span className="text-xs text-muted-foreground">{p.kd_anggota}</span></td>
                                    <td className="px-3 py-2">{p.nama_kredit ?? "-"}</td>
                                    <td className="px-3 py-2">{p.alamat_agunan ?? "-"}</td>
                                    <td className="px-3 py-2 capitalize">{p.tahap}</td>
                                    <td className="px-3 py-2 text-xs">{p.status_tugas === "diterima" ? `Diterima (${p.surveyor})` : "-"}</td>
                                    <td className="px-3 py-1.5 text-right">{bolehTambah && <TugaskanSurvei pengajuanId={p.pengajuan_id} pemohon={p.nama} surveyor={surveyor} jenis={jenis.filter((j) => j.aktif)} />}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </FormCard>

            <FormCard title="Tugas survei" description="Yang menunggu tinjauan (dikirim surveyor) tampil paling atas. Buka untuk melihat foto, kondisi, dan taksiran, lalu Terima atau Kembalikan.">
                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted text-xs text-muted-foreground">
                            <tr><th className={th}>Anggota</th><th className={th}>Surveyor</th><th className={th}>Status</th><th className={th}>Batas</th><th className={th}>Dikirim</th><th className={`${th} text-right`}>Taksiran</th><th className={th}></th></tr>
                        </thead>
                        <tbody>
                            {tugas.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Belum ada tugas survei.</td></tr>}
                            {tugas.map((t) => (
                                <tr key={t.id} className={`border-t ${t.status === "dikirim" ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}>
                                    <td className="px-3 py-2"><span className="font-medium">{t.pemohon}</span> <span className="text-xs text-muted-foreground">{t.kd_anggota}</span>
                                        <div className="text-xs text-muted-foreground">{t.alamat_agunan ?? ""}</div></td>
                                    <td className="px-3 py-2">{t.surveyor} <span className="text-xs text-muted-foreground">{t.kode_surveyor}</span></td>
                                    <td className="px-3 py-2"><LencanaStatus status={t.status} /></td>
                                    <td className="px-3 py-2 whitespace-nowrap">{t.batas_waktu ?? "-"}</td>
                                    <td className="px-3 py-2 whitespace-nowrap">{t.dikirim_pada ?? "-"}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{t.taksiran_nilai ? formatRupiah(Number(t.taksiran_nilai)) : "-"}</td>
                                    <td className="px-3 py-2 text-right"><Link href={`/dashboard/kepegawaian/survei/${t.id}`} className="text-sm font-semibold text-blue-600 hover:underline">Buka</Link></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </FormCard>

            <DaftarEdit title="Jenis Berkas Survei" description="Foto/dokumen yang bisa diminta saat menugaskan survei. Yang bertanda wajib tercentang wajib secara bawaan (bisa diubah per tugas)."
                kolom={[{ key: "urut", label: "Urut", align: "right" }, { key: "nama", label: "Nama" }, { key: "tipe", label: "Tipe" },
                    { key: "wajib_bawaan", label: "Wajib", align: "center", format: "ya" }, { key: "aktif", label: "Aktif", align: "center", format: "ya" }]}
                baris={jenis.map((j) => ({ ...j }))} fields={FIELD_JENIS} fieldsBaru={[]} nilaiBaru={{ tipe: "foto", wajib_bawaan: true, aktif: true, urut: jenis.length + 1 }}
                aksi={simpanJenisBerkasAction} />
        </div>
    )
}

/** Tabel survei belum dipasang (`npm run anggota:pasang`): halaman tetap terbuka dengan daftar kosong. */
function kosong(e: unknown): never[] {
    if ((e as { code?: string }).code === "42P01") return []
    throw e
}
