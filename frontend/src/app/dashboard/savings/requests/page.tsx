import { aturanPencairanSukarela } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"
import { PencairanSukarelaList } from "@/components/transaksi/PencairanSukarelaList"
import { bolehAksi, MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { hariIni } from "@/lib/format"
import { sp } from "@/lib/list"
import { wajibIzin } from "@/lib/operator"
import { akunKas } from "@/lib/queries/akuntansi"
import { daftarPengajuanSukarela, ringkasStatusSukarela } from "@/lib/queries/pencairan-sukarela"

export const dynamic = "force-dynamic"

export default async function PengajuanSukarelaPage(props: PageProps<"/dashboard/savings/requests">) {
    const o = await wajibIzin("/dashboard/savings/requests")
    const s = await props.searchParams
    const statusParam = sp(s, "status")
    const status = statusParam === "semua" ? undefined : (statusParam || "menunggu")
    const search = sp(s, "search")

    const [baris, ringkas, kas, aturan] = await Promise.all([
        daftarPengajuanSukarela({ status, search }),
        ringkasStatusSukarela(),
        akunKas(),
        aturanPencairanSukarela(pool),
    ])

    const bolehUbah = bolehAksi(o.izin, o.aksiTolak, [MENU.pengajuanSukarela], "ubah")
    return (
        <PencairanSukarelaList
            baris={baris}
            ringkas={ringkas}
            akunKas={kas}
            aturan={aturan}
            hariIni={hariIni()}
            bolehUbah={bolehUbah}
        />
    )
}
