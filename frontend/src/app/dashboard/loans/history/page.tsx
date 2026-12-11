import { AksiHistoryPinjaman } from "@/components/transaksi/TombolKwitansi"
import { ModuleTable } from "@/components/ui/ModuleTable"
import { grupPinjamanBoleh } from "@/config/akses"
import { loanHistoryConfig } from "@/config/modules"
import { formatAngka, formatRupiah } from "@/lib/format"
import { wajibIzin } from "@/lib/operator"
import { jenisKredit } from "@/lib/queries/pinjaman"
import { historyPinjaman, totalHistoryPinjaman } from "@/lib/queries/pinjaman-buku"

export default async function LoanHistoryPage(props: PageProps<"/dashboard/loans/history">) {
    const o = await wajibIzin("/dashboard/loans/history")
    const s = await props.searchParams
    const grupBoleh = grupPinjamanBoleh(o.izin)
    const [data, total, jenis] = await Promise.all([
        historyPinjaman(s, grupBoleh),
        totalHistoryPinjaman(s, grupBoleh),
        jenisKredit(),
    ])
    const config = {
        ...loanHistoryConfig,
        filters: loanHistoryConfig.filters?.map((f) =>
            f.key === "grup" ? { ...f, options: grupBoleh.map((g) => ({ label: g, value: g })) }
                : f.key === "kredit" ? { ...f, options: jenis.filter((j) => grupBoleh.includes(j.group_pinjaman)).map((j) => ({ label: j.nama_kredit, value: j.kode_kredit })) }
                    : f),
    }
    return (
        <ModuleTable
            config={config}
            data={data}
            aksiBaris={AksiHistoryPinjaman}
            keterangan={
                grupBoleh.length === 0
                    ? "Grup Anda tidak punya akses ke data pinjaman."
                    : <>
                        <b>M</b> = Manual · <b>S</b> = Sistem · {formatAngka(total.n)} transaksi (Pencairan:{" "}
                        <b className="tabular-nums">{formatRupiah(total.pencairan)}</b>, Angsuran:{" "}
                        <b className="tabular-nums">{formatRupiah(total.angsuran)}</b>).
                    </>
            }
        />
    )
}
