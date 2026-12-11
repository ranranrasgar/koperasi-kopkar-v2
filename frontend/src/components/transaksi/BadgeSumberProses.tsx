import { BADGE_SUMBER_PROSES } from "@kopkar/backend/src/posting/sumber-proses.ts"
import { cn } from "@/lib/utils"

const WARNA: Record<string, string> = {
    blue: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400",
    green: "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400",
    indigo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400",
    orange: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400",
    gray: "bg-gray-100 text-gray-600 dark:bg-gray-500/15 dark:text-gray-400",
}

const KET_SUMBER: Record<string, string> = {
    manual: "Manual",
    sistem_potongan: "Sistem · Potongan Gaji",
    sistem_shu: "Sistem · SHU / Tutup Buku",
    sistem_batal: "Sistem · Batal / Audit",
    sistem_online: "Sistem · Online / Kantin",
    desktop: "Manual (Data Lama Desktop)",
}

/** Badge penanda transaksi M (Manual) vs S (Posting Sistem). */
export function BadgeSumberProses({ kode }: { kode: string | null | undefined }) {
    const info = (kode && BADGE_SUMBER_PROSES[kode]) || BADGE_SUMBER_PROSES.manual
    const ket = (kode && KET_SUMBER[kode]) || KET_SUMBER.manual
    return (
        <span title={ket} className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider", WARNA[info.color] ?? WARNA.gray)}>
            {info.label}
        </span>
    )
}
