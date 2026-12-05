"use client"

import { useActionState, useState } from "react"
import { AlertCircle, CheckCircle2, CreditCard, Loader2 } from "lucide-react"
import type { RingkasSukarelaAnggota } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"
import { ajukanPencairanSukarelaAction, type HasilCairkanSukarela } from "@/app/actions/pencairan-sukarela"
import { rupiah } from "@/lib/format"

const formatInput = (v: string) => {
    const d = v.replace(/\D/g, "")
    return d ? Number(d).toLocaleString("id-ID") : ""
}

export function FormCairkan({ info }: { info: RingkasSukarelaAnggota }) {
    const [state, action, pending] = useActionState<HasilCairkanSukarela, FormData>(ajukanPencairanSukarelaAction, null)
    const [jumlahTeks, setJumlahTeks] = useState("")
    const [keterangan, setKeterangan] = useState("")

    const jumlah = Number(jumlahTeks.replace(/\D/g, "") || "0")
    const { minPencairan, maksPencairan } = info.aturan
    const batasAtas = maksPencairan > 0 ? Math.min(info.tersedia, maksPencairan) : info.tersedia
    const tidakAdaRek = !info.bankNoRek

    const pilihCepat = (nilai: number) => {
        const bulat = Math.floor(nilai / 1000) * 1000
        const target = Math.min(Math.max(bulat, minPencairan || 0), batasAtas)
        if (target > 0) setJumlahTeks(target.toLocaleString("id-ID"))
    }

    const aturanLabel = minPencairan > 0 && maksPencairan > 0
        ? `Min. ${rupiah(minPencairan)} · Maks. ${rupiah(maksPencairan)}`
        : minPencairan > 0
            ? `Minimal pencairan ${rupiah(minPencairan)}`
            : maksPencairan > 0
                ? `Maksimal pencairan ${rupiah(maksPencairan)}`
                : "Tanpa batas minimal/maksimal (sesuai saldo tersedia)"

    return (
        <form action={action} className="space-y-4">
            <div className="rounded-2xl border border-garis bg-permukaan p-4">
                <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-utama-lembut text-utama">
                        <CreditCard size={19} strokeWidth={1.75} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-xs text-redup">Rekening tujuan transfer</p>
                        {tidakAdaRek ? (
                            <p className="mt-0.5 text-sm font-medium text-keluar">Belum terdaftar — hubungi pengurus koperasi</p>
                        ) : (
                            <>
                                <p className="angka mt-0.5 text-sm font-semibold">{[info.bankNama, info.bankNoRek].filter(Boolean).join(" · ")}</p>
                                {info.bankAtasNama && <p className="truncate text-xs text-redup">a.n. {info.bankAtasNama}</p>}
                            </>
                        )}
                    </div>
                </div>
            </div>

            {state && (
                <div role="alert" className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-sm ${state.ok ? "border-masuk/30 bg-masuk/10 text-masuk" : "border-keluar/30 bg-keluar/10 text-keluar"}`}>
                    {state.ok ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <AlertCircle size={18} className="mt-0.5 shrink-0" />}
                    <span>{state.ok ? state.pesan : state.error}</span>
                </div>
            )}

            <div className="space-y-2">
                <label htmlFor="jumlah" className="block text-sm font-medium">Nominal pencairan</label>
                <div className="relative">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-redup">Rp</span>
                    <input
                        id="jumlah"
                        name="jumlah"
                        type="text"
                        inputMode="numeric"
                        required
                        disabled={pending || tidakAdaRek || batasAtas <= 0}
                        value={jumlahTeks}
                        onChange={(e) => setJumlahTeks(formatInput(e.target.value))}
                        placeholder="0"
                        className="angka h-12 w-full rounded-xl border border-garis bg-permukaan pl-11 pr-4 text-lg font-bold focus:border-utama focus:outline-none"
                    />
                </div>
                <p className="text-xs text-redup">{aturanLabel}</p>

                {batasAtas > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                        {[
                            { label: "25%", val: batasAtas * 0.25 },
                            { label: "50%", val: batasAtas * 0.5 },
                            { label: "Maksimal", val: batasAtas },
                        ].map((p) => (
                            <button
                                key={p.label}
                                type="button"
                                disabled={pending || tidakAdaRek}
                                onClick={() => p.label === "Maksimal" ? setJumlahTeks(batasAtas.toLocaleString("id-ID")) : pilihCepat(p.val)}
                                className="h-8 rounded-full border border-garis bg-permukaan px-3 text-xs font-medium active:bg-garis/40"
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className="space-y-1.5">
                <label htmlFor="keterangan" className="block text-sm font-medium">Keterangan <span className="font-normal text-redup">(opsional)</span></label>
                <input
                    id="keterangan"
                    name="keterangan"
                    type="text"
                    maxLength={200}
                    disabled={pending || tidakAdaRek}
                    value={keterangan}
                    onChange={(e) => setKeterangan(e.target.value)}
                    placeholder="Contoh: Kebutuhan keluarga"
                    className="h-11 w-full rounded-xl border border-garis bg-permukaan px-3.5 text-sm focus:border-utama focus:outline-none"
                />
            </div>

            <button
                type="submit"
                disabled={pending || tidakAdaRek || jumlah <= 0 || batasAtas <= 0}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-utama text-sm font-semibold text-pada-utama transition-opacity disabled:opacity-50"
            >
                {pending ? <Loader2 size={18} className="animate-spin" /> : null}
                {pending ? "Mengirim pengajuan..." : "Ajukan Pencairan Sukarela"}
            </button>
        </form>
    )
}
