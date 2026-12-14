import type { Metadata } from "next"
import { absenBulanIni } from "@kopkar/backend/src/karyawan/absensi.ts"
import { BarisAbsen } from "@/components/karyawan/BarisAbsen"
import { Kartu, Kepala, Kosong } from "@/components/ui"
import { hariIniJakarta } from "@/lib/absen-karyawan"
import { pool } from "@/lib/db"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Riwayat absen" }

/** Absen bulan berjalan. Koreksi jam hanya lewat admin. */
export default async function RiwayatAbsenPage() {
    const k = await wajibKaryawan()
    const bulan = await absenBulanIni(pool, k.id)
    const namaBulan = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${hariIniJakarta()}T00:00:00Z`))
    return (
        <main className="px-5">
            <Kepala judul="Riwayat absen" sub={namaBulan} />
            {bulan.length === 0
                ? <Kosong judul="Belum ada absen bulan ini" isi="Absen masuk dan pulang Anda tampil di sini." />
                : <Kartu><ul className="divide-y divide-garis">{bulan.map((b) => <BarisAbsen key={b.tanggal} b={b} />)}</ul></Kartu>}
            <p className="mt-4 text-center text-xs text-redup">Jam absen yang salah hanya bisa dikoreksi admin koperasi.</p>
        </main>
    )
}
