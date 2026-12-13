import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { kuponSayaSatu } from "@kopkar/backend/src/kupon.ts"
import { KartuKuponAnggota } from "@/components/KartuKuponAnggota"
import { Kepala } from "@/components/ui"
import { wajibAnggota } from "@/lib/anggota"
import { pool } from "@/lib/db"

export const metadata: Metadata = { title: "Kupon" }

export default async function DetailKuponPage(props: { params: Promise<{ id: string }> }) {
    const a = await wajibAnggota()
    const id = Number((await props.params).id)
    if (!Number.isInteger(id) || id <= 0) notFound()
    const k = await kuponSayaSatu(pool, a.anggotaId, id) // null bila bukan milik anggota ini
    if (!k) notFound()
    return (
        <main>
            <Kepala judul="Kupon" kembali="/kupon" />
            <div className="space-y-3 px-5">
                <KartuKuponAnggota k={k} penuh />
                {k.diambilOleh && <p className="text-sm text-redup">Diambil oleh {k.diambilOleh}.</p>}
                {k.status === "batal" && k.alasan && <p className="text-sm text-redup">Alasan: {k.alasan}</p>}
            </div>
        </main>
    )
}
