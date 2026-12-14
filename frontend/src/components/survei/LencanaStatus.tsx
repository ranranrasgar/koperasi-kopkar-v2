import { LABEL_STATUS_SURVEI } from "@kopkar/backend/src/karyawan/survei.ts"

const WARNA: Record<string, string> = {
    dikirim: "bg-amber-100 text-amber-800", diterima: "bg-emerald-100 text-emerald-800", dikembalikan: "bg-red-100 text-red-700", batal: "bg-muted text-muted-foreground",
}
/** Status tugas survei berwarna. */
export function LencanaStatus({ status }: { status: string }) {
    return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${WARNA[status] ?? "bg-blue-100 text-blue-800"}`}>{LABEL_STATUS_SURVEI[status] ?? status}</span>
}

