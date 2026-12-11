"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, Power, PowerOff } from "lucide-react"
import { aturTrainingAction, type HasilMode } from "@/app/actions/mode"
import { cn } from "@/lib/utils"
import { tanyaYa } from "@/components/ui/Tanya"

/** Saklar dua posisi untuk menyalakan / mematikan container admin-training di VPS. */
export function SaklarTraining({ aktif, errorAwal }: { aktif: boolean; errorAwal?: string }) {
    const router = useRouter()
    const [hasil, setHasil] = useState<HasilMode | null>(errorAwal ? { ok: false, error: errorAwal } : null)
    const [pending, startTransition] = useTransition()

    const pilih = async (nyalakan: boolean) => {
        if (nyalakan === aktif || pending) return
        const tanya = nyalakan
            ? "Nyalakan Server Training (training.kopkarmjsmattel.com)?\n\nContainer admin-training akan dijalankan memakai database kopkar_uji."
            : "Matikan Server Training (training.kopkarmjsmattel.com)?\n\nSitus training tidak bisa diakses sementara, dan RAM VPS akan kembali lega."
        if (!(await tanyaYa(tanya))) return
        startTransition(async () => {
            setHasil(await aturTrainingAction(nyalakan))
            router.refresh()
        })
    }

    const tombol = (nyalakan: boolean, Ikon: typeof Power, judul: string, ket: string) => {
        const terpilih = aktif === nyalakan
        return (
            <button
                type="button"
                role="radio"
                aria-checked={terpilih}
                disabled={pending}
                onClick={() => pilih(nyalakan)}
                className={cn(
                    "relative z-10 flex flex-1 items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors disabled:cursor-not-allowed",
                    terpilih
                        ? nyalakan
                            ? "text-green-950 dark:text-green-100"
                            : "text-slate-900 dark:text-slate-100"
                        : "text-muted-foreground hover:text-foreground",
                )}
            >
                <Ikon className="h-5 w-5 shrink-0" />
                <span>
                    <span className="block font-semibold">{judul}</span>
                    <span className="block text-xs opacity-80">{ket}</span>
                </span>
            </button>
        )
    }

    return (
        <div className="space-y-4">
            <div role="radiogroup" aria-label="Status server training" className="relative flex rounded-xl border bg-muted/40 p-1">
                <span
                    aria-hidden
                    className={cn(
                        "absolute inset-y-1 w-[calc(50%-0.25rem)] rounded-lg shadow-sm transition-all duration-300",
                        aktif ? "left-1 bg-green-100 dark:bg-green-500/25" : "left-[calc(50%+0rem)] bg-slate-200 dark:bg-slate-700/60",
                    )}
                />
                {tombol(true, Power, "Aktif (ON)", "training.kopkarmjsmattel.com menyala")}
                {tombol(false, PowerOff, "Nonaktif (OFF)", "Dimatikan untuk menghemat RAM")}
            </div>

            {aktif && (
                <p className="text-xs text-muted-foreground">
                    Alamat training:{" "}
                    <a
                        href="https://training.kopkarmjsmattel.com"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 underline"
                    >
                        https://training.kopkarmjsmattel.com <ExternalLink className="h-3 w-3" />
                    </a>
                </p>
            )}

            {pending && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> {aktif ? "Mematikan" : "Menyalakan"} server training...
                </p>
            )}

            {hasil &&
                (hasil.ok ? (
                    <div role="status" className="flex items-center gap-2 rounded-md border border-green-300 bg-green-50 dark:bg-green-500/10 p-2.5 text-sm text-green-700 dark:text-green-400">
                        <CheckCircle2 className="h-4 w-4 shrink-0" /> {hasil.pesan}
                    </div>
                ) : (
                    <div role="alert" className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 dark:bg-red-500/10 p-2.5 text-sm text-red-700 dark:text-red-400">
                        <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /> {hasil.error}
                    </div>
                ))}
        </div>
    )
}
