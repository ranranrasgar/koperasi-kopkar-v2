import { hexWarna, LABEL_STATUS_KUPON } from "@kopkar/backend/src/kupon-umum.ts"
import type { InfoKupon } from "@kopkar/backend/src/kupon.ts"

export const tglIndo = (t: string | null) =>
    t ? new Date(`${t}T00:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "-"

/** Status yang tampil: kupon aktif yang sudah lewat tanggal kedaluwarsa ditulis Kedaluwarsa. */
export const statusTampil = (k: Pick<InfoKupon, "status" | "kedaluwarsa">) =>
    k.status === "aktif" && k.kedaluwarsa ? "Kedaluwarsa" : LABEL_STATUS_KUPON[k.status] ?? k.status

/** Kupon bergaya tiket untuk layar admin (Tukar Kupon, pratinjau). Warna = warna sesi. */
export function KartuKupon({ k, besar = false }: { k: InfoKupon; besar?: boolean }) {
    return (
        <div className="overflow-hidden rounded-xl border shadow-sm">
            <div className="flex items-center justify-between px-4 py-2 text-white" style={{ backgroundColor: hexWarna(k.warna) }}>
                <span className="text-sm font-bold uppercase tracking-wide">{k.sesi ?? "Tanpa sesi"}</span>
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold">{statusTampil(k)}</span>
            </div>
            <div className="space-y-1 p-4">
                <p className={besar ? "text-2xl font-bold" : "text-lg font-bold"}>{k.nama}</p>
                <p className="text-sm text-muted-foreground">{k.kodeAgt} · {k.program}</p>
                <p className="text-sm">{k.hadiah}</p>
                <p className="text-sm text-muted-foreground">{tglIndo(k.tanggal)} · {k.jamMulai}–{k.jamSelesai} · {k.lokasi}</p>
                <p className="font-mono text-base font-semibold tracking-wider">{k.kode ?? "—"}</p>
                {k.status === "ditukar" && (
                    <p className="text-sm text-muted-foreground">Ditukar {k.ditukarPada} oleh {k.ditukarOleh}{k.diambilOleh ? `, diambil oleh ${k.diambilOleh}` : ""}{k.diLuarSesi ? " (di luar sesi)" : ""}</p>
                )}
            </div>
        </div>
    )
}
