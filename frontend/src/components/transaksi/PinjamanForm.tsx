"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputUang } from "@/components/ui/InputUang"
import { batasPlafon, pesanPlafon } from "@kopkar/backend/src/posting/plafon.ts"
import { cairkanPinjamanAction, pratinjauPinjamanAction, riwayatAnggotaAction } from "@/app/actions/transaksi"
import type { RiwayatAnggota } from "@/lib/queries/pinjaman-riwayat"
import { RiwayatAnggotaPanel, RingkasRisiko } from "./RiwayatAnggota"
import type { AnggotaRingkas } from "@/lib/queries/anggota"
import { formatRupiah, formatAngka2 } from "@/lib/format"
import { AnggotaPicker, Field, FormCard, HasilTransaksi, JadwalTable, KasSelect, SubmitButton, selectClass, useAksiForm, type Akun } from "./common"

export interface JenisKreditOpsi {
    kode_kredit: string; nama_kredit: string; group_pinjaman: string; bunga_kredit: number; bunga_per: string
    mak_cicilan: number; persen_adm: number; persen_provisi: number; jatuh_tempo: number; hide: boolean
    kunci_staff: boolean; kunci_sisa: boolean; kunci_grade: boolean; maks_plafond: number; min_plafond: number; pakai_agunan: boolean
}

type Pratinjau = Awaited<ReturnType<typeof pratinjauPinjamanAction>>

/** Kas/bank bawaan pencairan: Bank OCBC NISP. Operator tetap bisa memilih akun lain; bila akun ini tidak ada, pilihan pertama. */
const KAS_BAWAAN = "1.1.01.41"

/** Isi awal dari pengajuan kredit yang disetujui. */
export interface AwalPinjaman extends AnggotaRingkas {
    kode_kredit: string; pokok: string; lama: number; persen_bunga: string
    pengajuan_id?: number; no_apht?: string | null; tgl_apht?: string | null; notaris?: string | null
    biaya_pengikatan?: number | null; premi_asuransi?: number | null
}

export function PinjamanForm({ jenis, akunKas, hariIni, awal, bolehUbahBunga = false }: { jenis: JenisKreditOpsi[]; akunKas: Akun[]; hariIni: string; awal?: AwalPinjaman; bolehUbahBunga?: boolean }) {
    const sp = useSearchParams()
    const kembali = sp.get("kembali") || (awal ? "/dashboard/loans/apply?status=Y" : "/dashboard/loans/apply")
    const { hasil, onSubmit, pending } = useAksiForm(cairkanPinjamanAction)
    const [anggota, setAnggota] = useState<AnggotaRingkas | null>(awal ?? null)
    const [kodeKredit, setKodeKredit] = useState(awal?.kode_kredit ?? jenis[0]?.kode_kredit ?? "")
    const [tanggal, setTanggal] = useState(hariIni)
    const [pokok, setPokok] = useState(awal ? String(Number(awal.pokok)) : "")
    const [lama, setLama] = useState(awal ? String(awal.lama) : "")
    const [persenBunga, setPersenBunga] = useState(awal ? String(Number(awal.persen_bunga)) : "")
    const [keterangan, setKeterangan] = useState("")
    const [noApht, setNoApht] = useState(awal?.no_apht ?? "")
    const [tglApht, setTglApht] = useState(awal?.tgl_apht ?? hariIni)
    const [notaris, setNotaris] = useState(awal?.notaris ?? "")
    const [biayaPengikatan, setBiayaPengikatan] = useState(awal?.biaya_pengikatan ? String(Math.round(awal.biaya_pengikatan)) : "0")
    const [premiAsuransi, setPremiAsuransi] = useState(awal?.premi_asuransi ? String(Math.round(awal.premi_asuransi)) : "0")
    const [aphtTerikat, setAphtTerikat] = useState(false)
    const [pratinjau, setPratinjau] = useState<Pratinjau>(null)
    const form = useRef<HTMLFormElement>(null)
    const [riwayat, setRiwayat] = useState<RiwayatAnggota | null>(null)
    const [memuat, setMemuat] = useState(false)
    const jk = jenis.find((j) => j.kode_kredit === kodeKredit)

    useEffect(() => {
        if (!anggota) { setRiwayat(null); return }
        let batal = false
        setMemuat(true)
        riwayatAnggotaAction(anggota.kode_agt).then((r) => { if (!batal) { setRiwayat(r); setMemuat(false) } })
        return () => { batal = true }
    }, [anggota])

    /*
     * Jenis kredit menurut aturan di Pengaturan Jenis Pinjaman dan status anggota, sama dengan aplikasi anggota (PWA): staff dan non-staff
     * hanya melihat jenisnya, jenis yang mengunci tunggakan tidak tersedia selama pinjaman jenis itu masih berjalan, dan jenis berplafon grade
     * tidak tersedia bila grade anggota belum diisi. Jenis bertanda "Tidak untuk mobile" tetap boleh dipilih operator tetapi dipisah.
     */
    const kelompok = useMemo(() => {
        const tersedia: JenisKreditOpsi[] = [], operator: JenisKreditOpsi[] = [], tidak: { j: JenisKreditOpsi; alasan: string }[] = []
        if (!riwayat) return { tersedia, operator, tidak }
        const staff = (riwayat.anggota.status_staff ?? "").trim() === "Staff"
        for (const j of jenis) {
            const b = batasPlafon({ kunciGrade: j.kunci_grade, maksPlafond: j.maks_plafond }, riwayat.anggota.rp_grade)
            if (j.kunci_staff !== staff) tidak.push({ j, alasan: j.kunci_staff ? "hanya untuk anggota Staff" : "bukan untuk anggota Staff" })
            else if (j.kunci_sisa && riwayat.daftar.some((p) => p.jenis === "tunai" && p.kode_kredit === j.kode_kredit && p.status !== "Lunas")) tidak.push({ j, alasan: "masih ada pinjaman jenis ini yang berjalan" })
            else if (b?.batas === 0) tidak.push({ j, alasan: "grade anggota belum diisi" })
            else if (j.hide) operator.push(j)
            else tersedia.push(j)
        }
        return { tersedia, operator, tidak }
    }, [jenis, riwayat])
    // Pilihan awal dari pengajuan yang disetujui dipertahankan; selain itu pindah ke jenis pertama yang tersedia bila pilihan sekarang tidak berlaku.
    useEffect(() => {
        if (!riwayat) return
        const boleh = [...kelompok.tersedia, ...kelompok.operator]
        if (boleh.some((j) => j.kode_kredit === kodeKredit) || (awal && kodeKredit === awal.kode_kredit)) return
        setKodeKredit(boleh[0]?.kode_kredit ?? "")
    }, [riwayat, kelompok, kodeKredit, awal])
    const batas = jk && riwayat ? batasPlafon({ kunciGrade: jk.kunci_grade, maksPlafond: jk.maks_plafond }, riwayat.anggota.rp_grade) : null
    const pesanBatas = jk && Number(pokok) > 0 ? pesanPlafon(Number(pokok), batas, "anggota", jk.min_plafond) : null
    // Jenis yang terpilih (mis. dari pengajuan) tetapi tidak tersedia untuk anggota ini: pilihan nonaktif tidak ikut terkirim, jadi dicegah dengan alasannya.
    const terkunci = kelompok.tidak.find((x) => x.j.kode_kredit === kodeKredit)
    const pesanKunci = terkunci ? `${terkunci.j.kode_kredit} ${terkunci.j.nama_kredit} tidak bisa dicairkan untuk anggota ini: ${terkunci.alasan}. ${terkunci.alasan.startsWith("masih ada") ? "Selesaikan dulu pinjaman itu atau pilih jenis kredit lain." : "Pilih jenis kredit lain."}` : null

    useEffect(() => {
        let batal = false
        const t = setTimeout(() => {
            if (!pokok || !lama) { setPratinjau(null); return }
            pratinjauPinjamanAction({ kodeKredit, tglPinjaman: tanggal, pokok, lama: Number(lama), persenBunga: bolehUbahBunga ? persenBunga || undefined : undefined })
                .then((p) => { if (!batal) setPratinjau(p) })
        }, 300)
        return () => { batal = true; clearTimeout(t) }
    }, [kodeKredit, tanggal, pokok, lama, persenBunga])

    useEffect(() => {
        if (hasil?.ok) { setPokok(""); setLama(""); setPersenBunga(""); setKeterangan(""); setNoApht(""); setNotaris(""); setBiayaPengikatan("0"); setPremiAsuransi("0"); setAphtTerikat(false); setAnggota(null) }
    }, [hasil])

    return (
        <div className="space-y-4">
            <div>
                <Button asChild variant="outline" size="sm" className="h-9 font-medium shadow-sm">
                    <Link href={kembali}>
                        <ArrowLeft className="mr-1.5 h-4 w-4" /> Kembali ke Pengajuan
                    </Link>
                </Button>
            </div>
            <div className="grid gap-6 lg:grid-cols-5">
                <div className="lg:col-span-3 space-y-6">
                    <FormCard title="Pencairan Pinjaman Tunai"
                    description="Mencatat header pinjaman, baris pencairan, jadwal tagih, dan jurnal (debit piutang, kredit kas) dalam satu transaksi.">
                    <form ref={form} onSubmit={onSubmit} className="space-y-4">
                        {awal?.pengajuan_id && <input type="hidden" name="pengajuanId" value={awal.pengajuan_id} />}
                        <Field label="Anggota" htmlFor="anggota">
                            <AnggotaPicker value={anggota} onChange={setAnggota} />
                        </Field>
                        <RingkasRisiko data={riwayat} memuat={memuat} />
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Jenis Kredit" htmlFor="kodeKredit" className="sm:col-span-2">
                                <select id="kodeKredit" name="kodeKredit" required className={selectClass} value={kodeKredit} disabled={!riwayat}
                                    onChange={(e) => setKodeKredit(e.target.value)}>
                                    {!riwayat && <option value="">{anggota ? "Memuat jenis kredit anggota…" : "Pilih anggota dulu"}</option>}
                                    {riwayat && kelompok.tersedia.length === 0 && kelompok.operator.length === 0 && <option value="">Tidak ada jenis kredit yang tersedia</option>}
                                    {kelompok.tersedia.length > 0 && (
                                        <optgroup label="Tersedia (sama seperti di aplikasi anggota)">
                                            {kelompok.tersedia.map((j) => <option key={j.kode_kredit} value={j.kode_kredit}>{j.kode_kredit} - {j.nama_kredit} ({j.group_pinjaman})</option>)}
                                        </optgroup>)}
                                    {kelompok.operator.length > 0 && (
                                        <optgroup label="Khusus operator (tidak tampil di aplikasi anggota)">
                                            {kelompok.operator.map((j) => <option key={j.kode_kredit} value={j.kode_kredit}>{j.kode_kredit} - {j.nama_kredit} ({j.group_pinjaman})</option>)}
                                        </optgroup>)}
                                    {kelompok.tidak.length > 0 && (
                                        <optgroup label="Tidak tersedia untuk anggota ini">
                                            {kelompok.tidak.map(({ j, alasan }) => <option key={j.kode_kredit} value={j.kode_kredit} disabled>{j.kode_kredit} - {j.nama_kredit}: {alasan}</option>)}
                                        </optgroup>)}
                                </select>
                            </Field>
                            <Field label="Tanggal Pencairan" htmlFor="tanggal" hint="Tanggal dana keluar; jatuh tempo angsuran dihitung dari tanggal ini.">
                                <Input id="tanggal" name="tanggal" type="date" required value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
                            </Field>
                            <Field label="Pokok Pinjaman (Rp)" htmlFor="pokok"
                                hint={batas ? `Maksimal ${formatRupiah(batas.batas)} (${batas.sumber === "grade" ? "grade anggota" : "maksimal plafond jenis ini"})` : undefined}>
                                <InputUang id="pokok" name="pokok" required value={pokok} onChange={setPokok} />
                            </Field>
                            <Field label="Lama Angsuran (kali)" htmlFor="lama"
                                hint={jk && jk.mak_cicilan > 0 ? `Maksimum ${jk.mak_cicilan} kali` : undefined}>
                                <Input id="lama" name="lama" type="number" min="1" step="1" max={jk && jk.mak_cicilan > 0 ? jk.mak_cicilan : undefined}
                                    required value={lama} onChange={(e) => setLama(e.target.value)} />
                            </Field>
                            <Field label="Bunga (%)" htmlFor="persenBunga"
                                hint={bolehUbahBunga
                                    ? (jk ? `Bawaan ${formatAngka2(jk.bunga_kredit)}% ${jk.bunga_per.toLowerCase()}; kosongkan untuk memakai bawaan` : undefined)
                                    : "Mengikuti pengaturan jenis kredit; hanya admin yang boleh mengubah bunga"}>
                                <Input id="persenBunga" name="persenBunga" type="number" min="0" step="any" placeholder={jk ? String(jk.bunga_kredit) : ""}
                                    value={bolehUbahBunga ? persenBunga : ""} onChange={(e) => setPersenBunga(e.target.value)}
                                    readOnly={!bolehUbahBunga} disabled={!bolehUbahBunga} className={bolehUbahBunga ? undefined : "bg-muted/50"} />
                            </Field>
                            <Field label="Dibayar dari Kas/Bank/Hutang" className="sm:col-span-2" hint="Ketik kode atau nama akun. Daftar: akun kas/bank lalu akun kewajiban (2.x).">
                                <KasSelect akun={akunKas} defaultValue={akunKas.find((a) => a.kode_perkiraan === KAS_BAWAAN)?.id} />
                            </Field>
                            <Field label="Keterangan" htmlFor="keterangan" className="sm:col-span-2" hint="Opsional, mis. tempat pencairan. Tersimpan di data pinjaman dan ikut di email informasi pencairan ke anggota.">
                                <Input id="keterangan" name="keterangan" maxLength={255} value={keterangan} onChange={(e) => setKeterangan(e.target.value)} placeholder="Mis. Pencairan dilakukan di Bank OCBC NISP" />
                            </Field>
                        </div>
                        {jk?.pakai_agunan && (
                            <section className="space-y-3 rounded-md border border-emerald-300 bg-emerald-50/40 p-3.5 text-sm dark:border-emerald-900/50 dark:bg-emerald-950/10" aria-label="Pengikatan APHT dan Asuransi">
                                <div>
                                    <h3 className="font-semibold text-emerald-900 dark:text-emerald-200">Pengikatan APHT / Notaris & Asuransi</h3>
                                    <p className="text-xs text-muted-foreground">Wajib dilengkapi dan dikonfirmasi sebelum pencairan pinjaman beragunan.</p>
                                </div>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <Field label="Nomor Akta APHT" htmlFor="noApht">
                                        <Input id="noApht" name="noApht" required maxLength={60} value={noApht} onChange={(e) => setNoApht(e.target.value)} placeholder="Contoh: APHT-012/2026" />
                                    </Field>
                                    <Field label="Tanggal Pengikatan APHT" htmlFor="tglApht">
                                        <Input id="tglApht" name="tglApht" type="date" required value={tglApht} onChange={(e) => setTglApht(e.target.value)} />
                                    </Field>
                                    <Field label="Nama Notaris / PPAT" htmlFor="notaris" className="sm:col-span-2">
                                        <Input id="notaris" name="notaris" required maxLength={100} value={notaris} onChange={(e) => setNotaris(e.target.value)} placeholder="Nama Notaris / PPAT rekanan" />
                                    </Field>
                                    <Field label="Biaya Pengikatan APHT / Notaris (Rp)" htmlFor="biayaPengikatan">
                                        <InputUang id="biayaPengikatan" name="biayaPengikatan" value={biayaPengikatan} onChange={setBiayaPengikatan} />
                                    </Field>
                                    <Field label="Premi Asuransi Jiwa & Kebakaran (Rp)" htmlFor="premiAsuransi">
                                        <InputUang id="premiAsuransi" name="premiAsuransi" value={premiAsuransi} onChange={setPremiAsuransi} />
                                    </Field>
                                </div>
                                <label className="flex items-start gap-2 pt-1 text-xs font-medium">
                                    <input type="checkbox" name="aphtTerikat" value="1" checked={aphtTerikat} onChange={(e) => setAphtTerikat(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border" />
                                    <span>Saya memastikan akta APHT/Notaris & polis asuransi sudah ditandatangani, rincian biaya telah disampaikan transparan ke anggota, dan sertifikat asli disimpan koperasi.</span>
                                </label>
                            </section>
                        )}
                        {pesanKunci && <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">{pesanKunci}</p>}
                        {pesanBatas && <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">{pesanBatas}</p>}
                        <HasilTransaksi hasil={hasil} />
                        {hasil?.ok && (
                            <div className="pt-1">
                                <Button asChild size="sm" className="bg-green-700 hover:bg-green-800 text-white font-medium shadow-sm">
                                    <Link href={kembali}>
                                        <ArrowLeft className="mr-1.5 h-4 w-4" /> Kembali ke Pengajuan Kredit
                                    </Link>
                                </Button>
                            </div>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-2">
                            <Button asChild variant="outline" size="sm" className="h-9">
                                <Link href={kembali}>
                                    <ArrowLeft className="mr-1.5 h-4 w-4" /> Batal
                                </Link>
                            </Button>
                            <SubmitButton pending={pending} disabled={!anggota || !kodeKredit || Boolean(pesanBatas) || Boolean(pesanKunci) || (Boolean(jk?.pakai_agunan) && (!aphtTerikat || !noApht.trim() || !notaris.trim()))}>Cairkan Pinjaman</SubmitButton>
                        </div>
                    </form>
                </FormCard>
            </div>
            <div className="lg:col-span-2">
                <FormCard title="Pratinjau Jadwal" description="Dihitung dengan rumus mesin posting; belum tersimpan.">
                    {pratinjau ? (
                        <div className="space-y-2 text-sm">
                            <div className="grid grid-cols-2 gap-1">
                                <span className="text-muted-foreground">Total jasa</span><span className="text-right font-semibold tabular-nums">{formatRupiah(pratinjau.jasaTotal)}</span>
                                <span className="text-muted-foreground">{pratinjau.anuitas ? "Adm (dipotong saat cair)" : "Adm (angsuran 1)"}</span><span className="text-right tabular-nums">{formatRupiah(pratinjau.adm)}</span>
                                <span className="text-muted-foreground">{pratinjau.anuitas ? "Provisi (saat cair)" : "Provisi (angsuran 1)"}</span><span className="text-right tabular-nums">{formatRupiah(pratinjau.provisi)}</span>
                                {pratinjau.anuitas && Number(pokok) > 0 && (
                                    <>
                                        <span className="font-medium text-emerald-700">Dana bersih ditransfer</span>
                                        <span className="text-right font-semibold tabular-nums text-emerald-700">{formatRupiah(Number(pokok) - pratinjau.adm - pratinjau.provisi)}</span>
                                    </>
                                )}
                            </div>
                            <JadwalTable jadwal={pratinjau.jadwal} />
                        </div>
                    ) : <p className="text-sm text-muted-foreground">Isi pokok dan lama angsuran.</p>}
                </FormCard>
            </div>
            {riwayat && <div className="lg:col-span-5"><RiwayatAnggotaPanel data={riwayat} batas={batas} /></div>}
        </div>
        </div>
    )
}
