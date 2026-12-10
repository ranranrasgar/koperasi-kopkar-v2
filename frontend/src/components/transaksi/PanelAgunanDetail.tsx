"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react"
import { hitungPelunasanDipercepatAction, lunasiDipercepatAction, ubahStatusRoyaAction } from "@/app/actions/transaksi"
import { InputUang } from "@/components/ui/InputUang"
import { ModalForm } from "@/components/ui/Modal"
import { beriTahu } from "@/components/ui/Tanya"
import { formatAngka, formatTanggal, hariIni } from "@/lib/format"
import type { AgunanPinjamanDetail } from "@/lib/queries/pinjaman-detail"
import { Field, HasilTransaksi, KasSelect, SubmitButton, useAksiForm, type Akun } from "./common"

const LABEL_ROYA: Record<string, string> = {
    terikat: "Terikat APHT",
    proses_roya: "Proses Roya",
    selesai: "Roya Selesai (Sertifikat Diserahkan)",
}

export function PanelAgunanDetail({
    noPinjaman,
    pinjamanTunaiId,
    lunas,
    batalCair,
    anuitas,
    agunan,
    akunKas,
    bolehBayar,
    bolehUbahRoya,
}: {
    noPinjaman: string
    pinjamanTunaiId: number
    lunas: boolean
    batalCair: boolean
    anuitas: boolean
    agunan: AgunanPinjamanDetail | null
    akunKas: Akun[]
    bolehBayar: boolean
    bolehUbahRoya: boolean
}) {
    const router = useRouter()
    const [bukaLunas, setBukaLunas] = useState(false)
    const [tglLunas, setTglLunas] = useState(hariIni())
    const [estimasi, setEstimasi] = useState<Awaited<ReturnType<typeof hitungPelunasanDipercepatAction>>>(null)
    const [jasaBerjalan, setJasaBerjalan] = useState("0")
    const [biayaRoyaLunas, setBiayaRoyaLunas] = useState(agunan?.biaya_roya ? String(Math.round(agunan.biaya_roya)) : "0")
    const { hasil, onSubmit, pending } = useAksiForm(lunasiDipercepatAction)

    // Form status roya
    const [statusRoya, setStatusRoya] = useState<"terikat" | "proses_roya" | "selesai">(agunan?.status_roya ?? "terikat")
    const [tglRoya, setTglRoya] = useState(agunan?.tgl_roya ?? hariIni())
    const [biayaRoya, setBiayaRoya] = useState(agunan?.biaya_roya ? String(Math.round(agunan.biaya_roya)) : "0")
    const [sibukRoya, mulaiRoya] = useTransition()

    useEffect(() => {
        if (!bukaLunas) return
        let batal = false
        hitungPelunasanDipercepatAction(noPinjaman, tglLunas).then((r) => {
            if (batal) return
            setEstimasi(r)
            if (r) setJasaBerjalan(String(r.jasaBerjalan))
        })
        return () => { batal = true }
    }, [bukaLunas, noPinjaman, tglLunas])

    useEffect(() => {
        if (hasil?.ok) {
            router.refresh()
        }
    }, [hasil, router])

    if (!agunan && !anuitas) return null

    const rp = (v: number | null | undefined) => `Rp ${formatAngka(Number(v ?? 0))}`
    const totalBayar = (estimasi?.sisaPokok ?? 0) + (Number(jasaBerjalan) || 0)

    const simpanRoya = () => {
        mulaiRoya(async () => {
            const h = await ubahStatusRoyaAction(noPinjaman, pinjamanTunaiId, statusRoya, statusRoya === "selesai" ? tglRoya || null : null, Number(biayaRoya) || 0)
            if (h) void beriTahu(h.ok ? h.pesan : h.error, { ok: !!h.ok })
            if (h?.ok) router.refresh()
        })
    }

    return (
        <>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/30 p-4 shadow-sm dark:border-emerald-900/50 dark:bg-emerald-950/10">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                    <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-200">
                        <ShieldCheck className="h-4 w-4" />
                        <span>{agunan ? "Info Agunan, APHT & Status Roya" : "Pinjaman Anuitas"}</span>
                    </div>
                    <div className="flex items-center gap-2">
                        {agunan && (
                            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                                {LABEL_ROYA[agunan.status_roya] ?? agunan.status_roya}
                            </span>
                        )}
                        {!lunas && !batalCair && bolehBayar && (
                            <button type="button" onClick={() => setBukaLunas(true)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 print:hidden">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Pelunasan Dipercepat
                            </button>
                        )}
                    </div>
                </div>

                {agunan && (
                    <div className="mt-3 space-y-4">
                        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-4">
                            <div><dt className="text-[11px] uppercase text-muted-foreground">Sertifikat</dt><dd className="font-medium">{agunan.jenis_sertifikat ?? "-"} · {agunan.no_sertifikat ?? "-"}</dd></div>
                            <div><dt className="text-[11px] uppercase text-muted-foreground">Atas Nama</dt><dd className="font-medium">{agunan.atas_nama ?? "-"} ({agunan.hubungan_pemilik ?? "-"})</dd></div>
                            <div><dt className="text-[11px] uppercase text-muted-foreground">Nilai Pasar / Maks LTV</dt><dd className="tabular-nums">{rp(agunan.nilai_pasar)} / {rp(agunan.nilai_maks_ltv)}</dd></div>
                            <div><dt className="text-[11px] uppercase text-muted-foreground">APHT & Notaris</dt><dd>{agunan.no_apht || "-"} {agunan.notaris ? `(${agunan.notaris})` : ""}</dd></div>
                            <div className="col-span-2"><dt className="text-[11px] uppercase text-muted-foreground">Alamat Agunan</dt><dd>{agunan.alamat_agunan || "-"}</dd></div>
                            <div><dt className="text-[11px] uppercase text-muted-foreground">Biaya APHT / Asuransi</dt><dd className="tabular-nums">{rp(agunan.biaya_pengikatan)} / {rp(agunan.premi_asuransi)}</dd></div>
                            <div><dt className="text-[11px] uppercase text-muted-foreground">Tgl & Biaya Roya</dt><dd className="tabular-nums">{agunan.tgl_roya ? formatTanggal(agunan.tgl_roya, "long") : "-"} · {rp(agunan.biaya_roya)}</dd></div>
                        </dl>

                        {bolehUbahRoya && (
                            <div className="flex flex-wrap items-end gap-3 border-t pt-3 text-xs print:hidden">
                                <label className="block">
                                    <span className="mb-1 block text-muted-foreground">Status Roya</span>
                                    <select value={statusRoya} onChange={(e) => setStatusRoya(e.target.value as "terikat" | "proses_roya" | "selesai")}
                                        className="h-8 rounded-md border bg-background px-2 text-xs">
                                        <option value="terikat">Terikat APHT</option>
                                        <option value="proses_roya">Proses Roya</option>
                                        <option value="selesai">Roya Selesai</option>
                                    </select>
                                </label>
                                {statusRoya === "selesai" && (
                                    <label className="block">
                                        <span className="mb-1 block text-muted-foreground">Tanggal Roya Selesai</span>
                                        <input type="date" value={tglRoya} onChange={(e) => setTglRoya(e.target.value)}
                                            className="h-8 rounded-md border bg-background px-2 text-xs" />
                                    </label>
                                )}
                                <label className="block w-40">
                                    <span className="mb-1 block text-muted-foreground">Biaya Roya (Rp)</span>
                                    <InputUang value={biayaRoya} onChange={setBiayaRoya} className="h-8 text-right text-xs" />
                                </label>
                                <button type="button" disabled={sibukRoya} onClick={simpanRoya}
                                    className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-3 font-medium hover:bg-muted disabled:opacity-50">
                                    {sibukRoya && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    Simpan Status Roya
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <ModalForm open={bukaLunas} onOpenChange={setBukaLunas} kunci={false} lebar="sm:max-w-[34rem]"
                judul={`Pelunasan Dipercepat: ${noPinjaman}`}
                keterangan="Pelunasan dipercepat tanpa penalti: hanya membayar sisa pokok ditambah jasa berjalan s/d tanggal lunas.">
                <form onSubmit={onSubmit} className="space-y-4 text-sm">
                    <input type="hidden" name="noPinjaman" value={noPinjaman} />
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Tanggal Pelunasan" htmlFor="tanggal">
                            <input id="tanggal" name="tanggal" type="date" required value={tglLunas} onChange={(e) => setTglLunas(e.target.value)}
                                className="h-9 w-full rounded-md border bg-background px-3 text-sm" />
                        </Field>
                        <Field label="Masuk ke Kas / Bank">
                            <KasSelect akun={akunKas} defaultValue={akunKas[0]?.id} />
                        </Field>
                    </div>

                    {estimasi && (
                        <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-xs">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Sisa Pokok Buku</span>
                                <span className="font-semibold tabular-nums">{rp(estimasi.sisaPokok)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Jasa berjalan ({estimasi.hariBerjalan} hari sejak {formatTanggal(estimasi.tglAcuan)})</span>
                                <span className="tabular-nums">{rp(estimasi.jasaBerjalan)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Penalti Pelunasan Dipercepat</span>
                                <span className="font-semibold text-green-700">Rp 0 (Bebas Penalti)</span>
                            </div>
                        </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Jasa Berjalan Dibayar (Rp)" htmlFor="jasaBerjalan">
                            <InputUang id="jasaBerjalan" name="jasaBerjalan" value={jasaBerjalan} onChange={setJasaBerjalan} />
                        </Field>
                        <Field label="Biaya Roya / Notaris (Rp, catatan)" htmlFor="biayaRoya">
                            <InputUang id="biayaRoya" name="biayaRoya" value={biayaRoyaLunas} onChange={setBiayaRoyaLunas} />
                        </Field>
                    </div>

                    <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50/60 px-3 py-2 font-semibold">
                        <span>Total Pelunasan</span>
                        <span className="text-base tabular-nums">{rp(totalBayar)}</span>
                    </div>

                    <HasilTransaksi hasil={hasil} />

                    <div className="flex justify-end gap-2 pt-1">
                        <button type="button" onClick={() => setBukaLunas(false)} className="h-9 rounded-md border px-3 text-sm">Tutup</button>
                        {!hasil?.ok && <SubmitButton pending={pending} disabled={!estimasi || estimasi.sisaPokok <= 0}>Proses Pelunasan</SubmitButton>}
                    </div>
                </form>
            </ModalForm>
        </>
    )
}
