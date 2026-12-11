import { AksiBuktiSimpanan } from "@/components/transaksi/TombolKwitansi"
import { ModuleTable } from "@/components/ui/ModuleTable"
import { MENU } from "@/config/akses"
import { savingsHistoryConfig } from "@/config/modules"
import { formatRupiah } from "@/lib/format"
import { wajibIzin } from "@/lib/operator"
import { historySimpanan, jenisSimpanan, totalHistorySimpanan } from "@/lib/queries/simpanan"

export default async function SavingsHistoryPage(props: PageProps<"/dashboard/savings/history">) {
    const o = await wajibIzin("/dashboard/savings/history")
    const s = await props.searchParams
    const [data, jenis, total] = await Promise.all([
        historySimpanan(s),
        jenisSimpanan(),
        totalHistorySimpanan(s),
    ])
    const bolehKartu = o.izin.includes(MENU.kartuSimpanan)
    const config = {
        ...savingsHistoryConfig,
        columns: savingsHistoryConfig.columns.map((c) =>
            bolehKartu && (c.key === "kode_agt" || c.key === "nama")
                ? { ...c, tautan: "/dashboard/savings/cards?kode={kode_agt}" }
                : c),
        filters: savingsHistoryConfig.filters?.map((f) =>
            f.key === "jenis"
                ? { ...f, options: jenis.map((j) => ({ label: j.nama_simpanan, value: j.kode_simpanan })) }
                : f),
    }
    return (
        <ModuleTable
            config={config}
            data={data}
            aksiBaris={AksiBuktiSimpanan}
            keterangan={
                <>
                    <b>M</b> = Manual · <b>S</b> = Sistem · Total Setoran:{" "}
                    <b className="tabular-nums">{formatRupiah(total.setoran)}</b>, Total Pencairan:{" "}
                    <b className="tabular-nums">{formatRupiah(total.pengambilan)}</b>.
                </>
            }
        />
    )
}
