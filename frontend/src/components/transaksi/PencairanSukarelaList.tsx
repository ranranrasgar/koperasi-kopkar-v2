"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Banknote, Check, Copy, Loader2, Search, Settings2, SlidersHorizontal, X } from "lucide-react"
import { cairkanPencairanSukarelaAction, putuskanPencairanSukarelaAction, type HasilAksiSukarela } from "@/app/actions/pencairan-sukarela"
import type { BarisPengajuanSukarela, RingkasStatusSukarela } from "@/lib/queries/pencairan-sukarela"
import type { Akun } from "@/lib/queries/akuntansi"
import type { AturanPencairanSukarela } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"
import { formatRupiah, formatTanggal } from "@/lib/format"
import { ModalForm } from "@/components/ui/Modal"
import { beriTahu, tanyaIsian, tanyaYa } from "@/components/ui/Tanya"
import { KasSelect } from "./common"

const STATUS: Record<string, { label: string; cls: string }> = {
    menunggu: { label: "Menunggu", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400" },
    siap_cair: { label: "Siap Dicairkan", cls: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-400" },
    cair: { label: "Sudah Cair", cls: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-400" },
    ditolak: { label: "Ditolak", cls: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-400" },
}

const TABS = [
    { key: "menunggu", label: "Menunggu" },
    { key: "siap_cair", label: "Siap Dicairkan" },
    { key: "cair", label: "Sudah Cair" },
    { key: "ditolak", label: "Ditolak" },
    { key: "semua", label: "Semua" },
] as const

export function PencairanSukarelaList({
    baris,
    ringkas,
    akunKas,
    aturan,
    hariIni,
    bolehUbah,
}: {
    baris: BarisPengajuanSukarela[]
    ringkas: RingkasStatusSukarela
    akunKas: Akun[]
    aturan: AturanPencairanSukarela
    hariIni: string
    bolehUbah: boolean
}) {
    const router = useRouter()
    const pathname = usePathname()
    const sp = useSearchParams()
    const statusAktif = sp.get("status") ?? "menunggu"
    const [cari, setCari] = useState(sp.get("search") ?? "")
    const [sibukId, setSibukId] = useState<number | null>(null)
    const [hasil, setHasil] = useState<HasilAksiSukarela | null>(null)
    const [modalCair, setModalCair] = useState<BarisPengajuanSukarela | null>(null)
    const [tglCair, setTglCair] = useState(hariIni)
    const [kasId, setKasId] = useState<number>(() => {
        const ocbc = akunKas.find((a) => a.kode_perkiraan === "1.1.01.41") ?? akunKas[0]
        return ocbc ? Number(ocbc.id) : 0
    })
    const [ketCair, setKetCair] = useState("")
    const [isPending, startTransition] = useTransition()

    const ubahQuery = (patch: Record<string, string | null>) => {
        const p = new URLSearchParams(sp.toString())
        for (const [k, v] of Object.entries(patch)) {
            if (v === null || v === "") p.delete(k)
            else p.set(k, v)
        }
        startTransition(() => router.push(`${pathname}${p.toString() ? `?${p.toString()}` : ""}`))
    }

    const salin = async (teks: string, label: string) => {
        try {
            await navigator.clipboard.writeText(teks)
            void beriTahu(`${label} (${teks}) disalin`, { ok: true })
        } catch {
            void beriTahu(`Salin manual: ${teks}`, { ok: true })
        }
    }

    const setujui = async (p: BarisPengajuanSukarela) => {
        if (!(await tanyaYa(`Setujui pengajuan pencairan sukarela ${p.nama} sebesar ${formatRupiah(p.jumlah)}?\n\nStatus akan berubah menjadi Siap Dicairkan dan notifikasi dikirim ke anggota.`))) return
        setSibukId(p.id)
        startTransition(async () => {
            const r = await putuskanPencairanSukarelaAction(p.id, true)
            setHasil(r)
            setSibukId(null)
            router.refresh()
        })
    }

    const tolak = async (p: BarisPengajuanSukarela) => {
        const alasan = await tanyaIsian(
            `Tolak pengajuan pencairan sukarela ${p.nama} sebesar ${formatRupiah(p.jumlah)}?\n\nTulis alasan penolakan (akan ikut dikirim ke notifikasi anggota):`,
            { judul: "Tolak pengajuan", tombol: "Tolak", bahaya: true, wajib: false, label: "Alasan penolakan (opsional)" },
        )
        if (alasan === null) return
        setSibukId(p.id)
        startTransition(async () => {
            const r = await putuskanPencairanSukarelaAction(p.id, false, alasan)
            setHasil(r)
            setSibukId(null)
            router.refresh()
        })
    }

    const bukaModalCair = (p: BarisPengajuanSukarela) => {
        setModalCair(p)
        setTglCair(hariIni)
        setKetCair(p.keterangan ? `Pencairan online: ${p.keterangan}` : "Pencairan simpanan sukarela online")
    }

    const konfirmasiCair = (e: React.FormEvent) => {
        e.preventDefault()
        if (!modalCair) return
        const target = modalCair
        setSibukId(target.id)
        startTransition(async () => {
            const r = await cairkanPencairanSukarelaAction(target.id, {
                tanggal: tglCair,
                kasPerkiraanId: kasId,
                deskripsi: ketCair,
            })
            setHasil(r)
            setSibukId(null)
            if (r.ok) setModalCair(null)
            router.refresh()
        })
    }

    const aturanTeks = aturan.minPencairan > 0 || aturan.maksPencairan > 0
        ? `Aturan saat ini: min ${aturan.minPencairan > 0 ? formatRupiah(aturan.minPencairan) : "bebas"}, maks ${aturan.maksPencairan > 0 ? formatRupiah(aturan.maksPencairan) : "bebas"}.`
        : "Aturan min/maks belum dibatasi (0 = bebas)."

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight">Pengajuan Pencairan Sukarela</h1>
                    <p className="text-sm text-muted-foreground">
                        Kelola pengajuan pencairan simpanan sukarela online dari anggota. {aturanTeks}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Link href="/dashboard/settings/jenis-simpanan" className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-muted">
                        <SlidersHorizontal className="h-4 w-4" /> Aturan Min/Maks
                    </Link>
                    <Link href="/dashboard/settings" className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-muted">
                        <Settings2 className="h-4 w-4" /> Template Notifikasi
                    </Link>
                </div>
            </div>

            {hasil && (
                <div role="alert" className={`rounded-md border px-3 py-2 text-sm ${hasil.ok ? "border-green-300 bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300" : "border-red-300 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300"}`}>
                    {hasil.ok ? hasil.pesan : hasil.error}
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                    {TABS.map((t) => {
                        const aktif = statusAktif === t.key
                        const count = ringkas[t.key]
                        return (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => ubahQuery({ status: t.key === "menunggu" ? null : t.key })}
                                className={`inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors ${aktif ? "border-blue-600 bg-blue-600 text-white" : "bg-background hover:bg-muted"}`}
                            >
                                <span>{t.label}</span>
                                <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${aktif ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"}`}>
                                    {count}
                                </span>
                            </button>
                        )
                    })}
                </div>

                <form
                    onSubmit={(e) => { e.preventDefault(); ubahQuery({ search: cari.trim() || null }) }}
                    className="flex items-center gap-2"
                >
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <input
                            type="text"
                            value={cari}
                            onChange={(e) => setCari(e.target.value)}
                            placeholder="Cari nama / kode / KPK / rek..."
                            className="h-9 w-64 rounded-md border border-input bg-background pl-8 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                    </div>
                    <button type="submit" className="h-9 rounded-md border px-3 text-sm font-medium hover:bg-muted">Cari</button>
                </form>
            </div>

            <div className="overflow-x-auto rounded-lg border bg-background">
                <table className="w-full text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                        <tr>
                            <th className="px-3 py-2.5 text-left">Tanggal</th>
                            <th className="px-3 py-2.5 text-left">Anggota</th>
                            <th className="px-3 py-2.5 text-left">Rekening Tujuan</th>
                            <th className="px-3 py-2.5 text-right">Nominal</th>
                            <th className="px-3 py-2.5 text-right">Saldo Sukarela</th>
                            <th className="px-3 py-2.5 text-left">Keterangan</th>
                            <th className="px-3 py-2.5 text-center">Status</th>
                            <th className="px-3 py-2.5 text-right">Aksi</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {baris.length === 0 ? (
                            <tr>
                                <td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">
                                    Tidak ada pengajuan pencairan sukarela pada status ini.
                                </td>
                            </tr>
                        ) : baris.map((p) => {
                            const st = STATUS[p.status] ?? STATUS.menunggu
                            const sibuk = sibukId === p.id || isPending
                            const saldoKurang = (p.status === "menunggu" || p.status === "siap_cair") && p.saldo_sukarela < p.jumlah
                            return (
                                <tr key={p.id} className="hover:bg-muted/30">
                                    <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                                        <div>{p.dibuat_pada}</div>
                                        {p.tgl_cair && <div className="text-muted-foreground">Cair: {formatTanggal(p.tgl_cair)}</div>}
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <div className="font-medium">{p.nama}</div>
                                        <div className="font-mono text-xs text-muted-foreground">{p.kode_agt}{p.nik ? ` · ${p.nik}` : ""}</div>
                                    </td>
                                    <td className="px-3 py-2.5 text-xs">
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono font-medium">{p.bank_no_rek || "-"}</span>
                                            {p.bank_no_rek && (
                                                <button type="button" onClick={() => salin(p.bank_no_rek!, "No. rekening")} title="Salin nomor rekening" className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                                                    <Copy className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                        <div className="text-muted-foreground">{[p.bank_nama, p.bank_atas_nama].filter(Boolean).join(" · ") || "-"}</div>
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">
                                        {formatRupiah(p.jumlah)}
                                    </td>
                                    <td className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap ${saldoKurang ? "font-semibold text-red-600" : "text-muted-foreground"}`}>
                                        {formatRupiah(p.saldo_sukarela)}
                                        {saldoKurang && <div className="text-[11px]">Saldo kurang</div>}
                                    </td>
                                    <td className="px-3 py-2.5 max-w-[16rem] text-xs">
                                        <div className="line-clamp-2">{p.keterangan || "-"}</div>
                                        {p.alasan_tolak && <div className="mt-0.5 text-red-600">Ditolak: {p.alasan_tolak}</div>}
                                        {p.no_bukti && <div className="mt-0.5 font-mono text-green-700 dark:text-green-400">Bukti: {p.no_bukti}</div>}
                                    </td>
                                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                                    </td>
                                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                        {bolehUbah && p.status === "menunggu" && (
                                            <div className="inline-flex items-center gap-1.5">
                                                <button type="button" disabled={sibuk} onClick={() => setujui(p)}
                                                    className="inline-flex h-8 items-center gap-1 rounded-md bg-green-600 px-2.5 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50">
                                                    {sibukId === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Setujui
                                                </button>
                                                <button type="button" disabled={sibuk} onClick={() => tolak(p)}
                                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-red-300 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-500/40 dark:text-red-400">
                                                    <X className="h-3.5 w-3.5" /> Tolak
                                                </button>
                                            </div>
                                        )}
                                        {bolehUbah && p.status === "siap_cair" && (
                                            <div className="inline-flex items-center gap-1.5">
                                                <button type="button" disabled={sibuk || saldoKurang} onClick={() => bukaModalCair(p)}
                                                    className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                                                    <Banknote className="h-3.5 w-3.5" /> Cairkan
                                                </button>
                                                <button type="button" disabled={sibuk} onClick={() => tolak(p)} title="Batalkan persetujuan"
                                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-red-300 px-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-500/40 dark:text-red-400">
                                                    <X className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        )}
                                        {p.status === "cair" && (
                                            <span className="text-xs text-muted-foreground">{p.dicairkan_oleh || "-"}</span>
                                        )}
                                        {p.status === "ditolak" && (
                                            <span className="text-xs text-muted-foreground">{p.diproses_oleh || "-"}</span>
                                        )}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>

            <ModalForm open={!!modalCair} onOpenChange={(b) => { if (!b) setModalCair(null) }} judul="Konfirmasi Pencairan Simpanan Sukarela"
                keterangan="Setelah transfer manual ke rekening anggota selesai, simpan di sini untuk memposting Pengambilan Simpanan (SMPK) & Jurnal Umum serta mengirim notifikasi cair ke anggota.">
                {modalCair && (
                    <form onSubmit={konfirmasiCair} className="space-y-4 text-sm">
                        <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 rounded-md bg-muted/50 p-3 text-xs">
                            <dt className="text-muted-foreground">Anggota</dt><dd className="font-semibold">{modalCair.nama} ({modalCair.kode_agt})</dd>
                            <dt className="text-muted-foreground">Rekening Tujuan</dt><dd className="font-mono font-semibold">{[modalCair.bank_nama, modalCair.bank_no_rek].filter(Boolean).join(" ") || "-"} {modalCair.bank_atas_nama ? `a.n. ${modalCair.bank_atas_nama}` : ""}</dd>
                            <dt className="text-muted-foreground">Nominal Cair</dt><dd className="font-bold text-blue-700 dark:text-blue-400">{formatRupiah(modalCair.jumlah)}</dd>
                            <dt className="text-muted-foreground">Saldo Sukarela</dt><dd className="tabular-nums">{formatRupiah(modalCair.saldo_sukarela)}</dd>
                        </dl>

                        <label className="block space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Tanggal Pencairan / Transfer</span>
                            <input type="date" required value={tglCair} onChange={(e) => setTglCair(e.target.value)}
                                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm" />
                        </label>

                        <div className="space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Akun Bank / Kas Sumber Transfer</span>
                            <KasSelect akun={akunKas} defaultValue={kasId} onPilih={(a) => setKasId(a ? Number(a.id) : 0)} />
                        </div>

                        <label className="block space-y-1">
                            <span className="text-xs font-medium text-muted-foreground">Keterangan Bukti Simpanan</span>
                            <input type="text" maxLength={200} value={ketCair} onChange={(e) => setKetCair(e.target.value)}
                                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm" />
                        </label>

                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setModalCair(null)} className="h-9 rounded-md border px-4 text-sm">Batal</button>
                            <button type="submit" disabled={sibukId === modalCair.id || !kasId}
                                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                                {sibukId === modalCair.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
                                Konfirmasi Sudah Cair & Kirim Notif
                            </button>
                        </div>
                    </form>
                )}
            </ModalForm>
        </div>
    )
}
