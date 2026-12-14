import { HalamanLaporan } from "@/components/laporan/HalamanLaporan"
import { BukaPeriode } from "@/components/gaji/BukaPeriode"
import { GridHadir } from "@/components/gaji/GridHadir"
import { AksiAbsen } from "@/components/transaksi/AksiAbsen"
import { ScanAbsen } from "@/components/transaksi/ScanAbsen"
import { FormCard } from "@/components/transaksi/common"
import { Input } from "@/components/ui/input"
import { pool } from "@/lib/db"
import { hariIni } from "@/lib/format"
import { sp } from "@/lib/list"
import { wajibIzin } from "@/lib/operator"
import { daftarAbsenKaryawan, daftarAbsensi } from "@/lib/queries/absensi"
import { bacaPengaturanGaji } from "@kopkar/backend/src/gaji/pengaturan.ts"
import { bacaPeriode, gridHadir } from "@kopkar/backend/src/gaji/periode.ts"
import { KODE_HADIR, periodeDariTanggal, rentangPeriode, type KodeHadir } from "@kopkar/backend/src/gaji/hitung.ts"

export const dynamic = "force-dynamic"

/** Absensi karyawan koperasi: grid kode kehadiran per periode gaji, absen aplikasi karyawan (selfie / QR karyawan), dan pindai QR anggota Staff. */
export default async function AbsensiPage(props: PageProps<"/dashboard/attendance">) {
    await wajibIzin("/dashboard/attendance") // layout tidak dijalankan ulang pada navigasi antarhalaman
    const s = await props.searchParams
    const atur = await bacaPengaturanGaji(pool)
    const periode = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp(s, "periode")) ? sp(s, "periode") : periodeDariTanggal(hariIni(), atur.tanggalAwal)
    const p = await bacaPeriode(pool, periode)
    const rentang = p ?? rentangPeriode(periode, atur.tanggalAwal)
    const [grid, log, absenKry] = await Promise.all([p ? gridHadir(pool, p.id) : Promise.resolve([]), daftarAbsensi(rentang.dari, rentang.sampai), daftarAbsenKaryawan(rentang.dari, rentang.sampai)])
    const tanggal: string[] = []
    for (let t = new Date(`${rentang.dari}T00:00:00Z`); t.toISOString().slice(0, 10) <= rentang.sampai; t.setUTCDate(t.getUTCDate() + 1)) tanggal.push(t.toISOString().slice(0, 10))
    const kode = Object.keys(KODE_HADIR) as KodeHadir[]
    const isian = grid.reduce((n, b) => n + Object.keys(b.hari).length, 0)
    const th = "px-3 py-2 text-left whitespace-nowrap"

    return (
        <HalamanLaporan title="Absensi Karyawan" description="Kehadiran karyawan koperasi per periode gaji. Kode harian menentukan hari kerja dibayar (ATN) dan potongan tidak hadir (ABS, UNP) di penggajian."
            filter={<form method="get" className="flex flex-wrap items-center gap-2 text-sm">
                <Input type="month" name="periode" aria-label="Periode gaji" defaultValue={periode} className="h-9 w-44" />
                <button type="submit" className="h-9 rounded-md border px-4 font-medium hover:bg-muted">Tampilkan</button>
                <span className="text-muted-foreground">{rentang.dari} s/d {rentang.sampai}{p ? (p.status === "final" ? " · final" : " · draf") : ""}</span>
            </form>}
            ekspor={{ nama: `absensi-karyawan_${periode}`, baris: [["Kode", "Nama", ...tanggal, ...kode],
                ...grid.map((b) => [b.kode, b.nama, ...tanggal.map((t) => b.hari[t] ?? ""), ...kode.map((k) => String(b.jumlah[k] ?? 0))])] }}>
            <div className="space-y-6">
                {p ? <GridHadir key={`${p.id}:${isian}`} periodeId={Number(p.id)} tanggal={tanggal} baris={grid} final={p.status === "final"} />
                    : <BukaPeriode periode={periode} dari={rentang.dari} sampai={rentang.sampai} />}
                <FormCard title="Absen aplikasi karyawan" description="Selfie + lokasi dari aplikasi karyawan (kry.), atau QR absen karyawan yang dipindai di sini. Absen pertama hari itu = masuk, berikutnya = pulang. Hari yang punya absen terisi ATN saat Isi hari kosong. Lokasi, jam masuk, dan lama simpan foto di Pengaturan Gaji.">
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-3 print:hidden"><ScanAbsen /></div>
                        <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted text-xs text-muted-foreground">
                                    <tr><th className={th}>Tanggal</th><th className={th}>Kode</th><th className={th}>Nama</th><th className={th}>Masuk</th><th className={th}>Pulang</th><th className={th}>Telat</th><th className={th}>Foto</th><th className={th}>Catatan</th><th className={`${th} print:hidden`}>Aksi</th></tr>
                                </thead>
                                <tbody>
                                    {absenKry.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">Belum ada absen aplikasi karyawan pada periode ini.</td></tr>}
                                    {absenKry.map((b) => {
                                        const perluTinjau = b.tanda.length > 0 && !b.ditinjau_oleh
                                        const asal = (sumber: string | null, jarak: number | null) => sumber === "selfie" ? `selfie${jarak !== null ? `, ${jarak} m` : ""}` : sumber
                                        return (
                                            <tr key={b.id} className={`border-t ${perluTinjau ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}>
                                                <td className="px-3 py-1.5 whitespace-nowrap font-mono text-xs">{b.tanggal}</td>
                                                <td className="px-3 py-1.5 whitespace-nowrap font-mono text-xs">{b.kode}</td>
                                                <td className="px-3 py-1.5 font-medium">{b.nama}</td>
                                                <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{b.masuk} <span className="text-xs text-muted-foreground">({asal(b.masuk_sumber, b.masuk_jarak_m)})</span></td>
                                                <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{b.pulang ?? "-"}{b.pulang && <span className="text-xs text-muted-foreground"> ({asal(b.pulang_sumber, b.pulang_jarak_m)})</span>}</td>
                                                <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{b.telat_menit ? `${b.telat_menit} mnt` : "-"}</td>
                                                <td className="px-3 py-1.5 whitespace-nowrap">
                                                    {b.foto_masuk && <a href={`/api/absensi-foto/${b.id}/masuk`} target="_blank" rel="noreferrer" className="mr-2 text-primary underline">masuk</a>}
                                                    {b.foto_pulang && <a href={`/api/absensi-foto/${b.id}/pulang`} target="_blank" rel="noreferrer" className="text-primary underline">pulang</a>}
                                                    {!b.foto_masuk && !b.foto_pulang && "-"}
                                                </td>
                                                <td className="px-3 py-1.5 text-xs">
                                                    {b.tanda.includes("perangkat_baru") && <span className={perluTinjau ? "font-semibold text-amber-700" : "text-muted-foreground"}>HP bukan HP terdaftar{b.ditinjau_oleh ? ` · ditinjau ${b.ditinjau_oleh}` : ""}</span>}
                                                </td>
                                                <td className="px-3 py-1 whitespace-nowrap print:hidden"><AksiAbsen item={b} karyawan perluTinjau={perluTinjau} /></td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </FormCard>
                <FormCard title="Pindai QR anggota Staff" description="QR saya anggota berstatus Staff (bukan karyawan koperasi), dipindai lewat tombol Scan Absen di atas. Pindai pertama hari itu tercatat masuk, berikutnya pulang.">
                    <div className="space-y-3">
                        <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted text-xs text-muted-foreground">
                                    <tr><th className={th}>Tanggal</th><th className={th}>Kode Anggota</th><th className={th}>KPK</th><th className={th}>Nama</th><th className={th}>Masuk</th><th className={th}>Pulang</th><th className={`${th} print:hidden`}>Aksi</th></tr>
                                </thead>
                                <tbody>
                                    {log.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Belum ada pindai QR pada periode ini.</td></tr>}
                                    {log.map((b) => (
                                        <tr key={b.id} className="border-t">
                                            <td className="px-3 py-1.5 whitespace-nowrap font-mono text-xs">{b.tanggal}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap font-mono text-xs">{b.kode_agt}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap">{b.nik ?? "-"}</td>
                                            <td className="px-3 py-1.5 font-medium">{b.nama}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{b.masuk}</td>
                                            <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{b.pulang ?? "-"}</td>
                                            <td className="px-3 py-1 whitespace-nowrap print:hidden"><AksiAbsen item={b} /></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </FormCard>
            </div>
        </HalamanLaporan>
    )
}
