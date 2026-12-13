import type { Metadata } from "next"
import { kuponSaya } from "@kopkar/backend/src/kupon.ts"
import { KartuKuponAnggota, keadaanKupon } from "@/components/KartuKuponAnggota"
import { Kartu, Kepala, Kosong } from "@/components/ui"
import { wajibAnggota } from "@/lib/anggota"
import { pool } from "@/lib/db"

export const metadata: Metadata = { title: "Kupon Saya" }

export default async function KuponSayaPage() {
    const a = await wajibAnggota()
    const semua = await kuponSaya(pool, a.anggotaId) // selalu anggota dari sesi
    const aktif = semua.filter((k) => keadaanKupon(k).bisaDitukar)
    const riwayat = semua.filter((k) => !keadaanKupon(k).bisaDitukar)
    return (
        <main>
            <Kepala judul="Kupon Saya" kembali="/beranda" />
            <div className="space-y-3 px-5">
                {semua.length === 0 && <Kartu><Kosong judul="Belum ada kupon" isi="Kupon hadiah dari koperasi akan tampil di sini." /></Kartu>}
                {aktif.map((k) => <KartuKuponAnggota key={k.id} k={k} />)}
                {riwayat.length > 0 && <h2 className="pt-3 text-sm font-semibold text-redup">Riwayat</h2>}
                {riwayat.map((k) => <KartuKuponAnggota key={k.id} k={k} />)}
            </div>
        </main>
    )
}
