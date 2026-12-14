import { daftarCutiAdmin, JENIS_CUTI, LABEL_STATUS_CUTI } from "@kopkar/backend/src/karyawan/cuti.ts"
import { AksiCuti } from "@/components/cuti/AksiCuti"
import { FormCard } from "@/components/transaksi/common"
import { bolehAksi, MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { wajibIzin } from "@/lib/operator"

const th = "px-3 py-2 text-left font-semibold"
const WARNA: Record<string, string> = {
    menunggu: "bg-amber-100 text-amber-800", disetujui: "bg-emerald-100 text-emerald-800", ditolak: "bg-red-100 text-red-700", batal: "bg-muted text-muted-foreground",
}
const tgl = (t: string) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${t}T00:00:00Z`))

/** Pengajuan cuti/izin dari aplikasi karyawan; yang menunggu di atas. */
export default async function CutiKaryawanPage() {
    const o = await wajibIzin("/dashboard/kepegawaian/cuti")
    const daftar = await daftarCutiAdmin(pool).catch((e) => { if ((e as { code?: string }).code === "42P01") return []; throw e })
    const boleh = bolehAksi(o.izin, o.aksiTolak, [MENU.cutiKaryawan], "ubah")
    const menunggu = daftar.filter((c) => c.status === "menunggu").length
    return (
        <div className="max-w-6xl space-y-6">
            <FormCard title="Cuti Karyawan" description={`Cuti tahunan, sakit (wajib surat dokter), cuti melahirkan, dan izin tanpa upah yang diajukan karyawan dari aplikasi karyawan. Disetujui = kode kehadiran hari kerja dalam rentang terisi otomatis di Absensi Karyawan (periode draf; yang belum dibuka terisi saat Isi hari kosong).${menunggu ? ` ${menunggu} pengajuan menunggu.` : ""}`}>
                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted text-xs text-muted-foreground">
                            <tr><th className={th}>Karyawan</th><th className={th}>Jenis</th><th className={th}>Tanggal</th><th className={`${th} text-right`}>Hari kerja</th><th className={th}>Alasan</th><th className={th}>Lampiran</th><th className={th}>Status</th><th className={th}></th></tr>
                        </thead>
                        <tbody>
                            {daftar.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Belum ada pengajuan cuti.</td></tr>}
                            {daftar.map((c) => (
                                <tr key={c.id} className={`border-t align-top ${c.status === "menunggu" ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}>
                                    <td className="px-3 py-2"><span className="font-medium">{c.nama}</span> <span className="text-xs text-muted-foreground">{c.kode}</span>
                                        <div className="text-[11px] text-muted-foreground">diajukan {c.diajukan_pada}</div></td>
                                    <td className="px-3 py-2 whitespace-nowrap">{JENIS_CUTI[c.jenis]} <span className="text-xs text-muted-foreground">({c.jenis})</span></td>
                                    <td className="px-3 py-2 whitespace-nowrap">{c.dari === c.sampai ? tgl(c.dari) : `${tgl(c.dari)} – ${tgl(c.sampai)}`}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{c.hari_kerja}</td>
                                    <td className="max-w-64 px-3 py-2">{c.alasan}{c.alasan_tolak && <div className="text-xs text-red-600">Ditolak: {c.alasan_tolak}</div>}</td>
                                    <td className="px-3 py-2">{c.ada_lampiran ? <a href={`/api/cuti-lampiran/${c.id}`} target="_blank" rel="noreferrer" className="text-blue-600 underline">Lihat</a> : "-"}</td>
                                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${WARNA[c.status]}`}>{LABEL_STATUS_CUTI[c.status]}</span>
                                        {c.diputus_oleh && c.status !== "menunggu" && <div className="mt-0.5 text-[11px] text-muted-foreground">oleh {c.diputus_oleh}</div>}</td>
                                    <td className="px-3 py-1.5">{boleh && <AksiCuti id={Number(c.id)} status={c.status} ringkas={`${JENIS_CUTI[c.jenis].toLowerCase()} ${c.nama} (${c.hari_kerja} hari kerja)`} />}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </FormCard>
        </div>
    )
}
