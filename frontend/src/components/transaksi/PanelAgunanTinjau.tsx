"use client"

import { useState, useTransition } from "react"
import { Download, ExternalLink, FileText, Loader2, Save, ShieldCheck, TriangleAlert } from "lucide-react"
import type { DokumenPinjaman } from "@kopkar/backend/src/anggota/dokumen-agunan.ts"
import { simpanAgunanPengajuanAction } from "@/app/actions/pengajuan"
import { InputUang } from "@/components/ui/InputUang"
import { beriTahu } from "@/components/ui/Tanya"
import { formatRupiah } from "@/lib/format"
import type { AgunanPengajuan } from "@/lib/queries/pinjaman-riwayat"

const LABEL_DOK: Record<string, string> = {
    ktp: "KTP Pemohon & Pasangan",
    kk_nikah: "Kartu Keluarga / Buku Nikah",
    slip_gaji: "Slip Gaji 3 Bulan Terakhir",
    rab_usaha: "RAB / Dokumen Usaha",
    sertifikat: "Sertifikat Agunan (SHM/SHGB)",
    foto_agunan: "Foto Objek Agunan",
    apht: "Akta APHT / Pengikatan",
}

const LABEL_TUJUAN: Record<string, string> = {
    renovasi: "Renovasi / Pembangunan Rumah",
    usaha: "Modal Usaha Produktif",
    keluarga: "Kebutuhan Keluarga",
}

const TAHAP_PILIHAN = [
    { v: "verifikasi", l: "1. Verifikasi Berkas" },
    { v: "appraisal", l: "2. Appraisal Agunan" },
    { v: "pengikatan", l: "3. Pengikatan APHT & Notaris" },
    { v: "siap_cair", l: "4. Siap Dicairkan" },
    { v: "ditolak", l: "Ditolak" },
]

export function PanelAgunanTinjau({
    pengajuanId,
    pokokDiajukan,
    angsuranBaru,
    angsuranKoperasiAktif,
    agunan,
    dokumen,
    onSaved,
}: {
    pengajuanId: number
    pokokDiajukan: number
    angsuranBaru: number
    angsuranKoperasiAktif: number
    agunan: AgunanPengajuan
    dokumen: DokumenPinjaman[]
    onSaved: () => void
}) {
    const [penghasilan, setPenghasilan] = useState(String(Math.round(agunan.penghasilan_bersih || 0)))
    const [kewajiban, setKewajiban] = useState(String(Math.round(agunan.kewajiban_lain || 0)))
    const [jenisSert, setJenisSert] = useState(agunan.jenis_sertifikat || "SHM")
    const [noSert, setNoSert] = useState(agunan.no_sertifikat || "")
    const [atasNama, setAtasNama] = useState(agunan.atas_nama || "")
    const [hubungan, setHubungan] = useState(agunan.hubungan_pemilik || "anggota")
    const [shgbExp, setShgbExp] = useState(agunan.shgb_berlaku_sampai || "")
    const [alamat, setAlamat] = useState(agunan.alamat_agunan || "")
    const [luasTanah, setLuasTanah] = useState(agunan.luas_tanah ? String(agunan.luas_tanah) : "")
    const [luasBangunan, setLuasBangunan] = useState(agunan.luas_bangunan ? String(agunan.luas_bangunan) : "")
    const [nilaiPasar, setNilaiPasar] = useState(agunan.nilai_pasar ? String(Math.round(agunan.nilai_pasar)) : "")
    const [penilai, setPenilai] = useState(agunan.penilai || "")
    const [tglPenilaian, setTglPenilaian] = useState(agunan.tgl_penilaian || new Date().toISOString().slice(0, 10))
    const [tahap, setTahap] = useState(agunan.tahap || "verifikasi")
    const [catatan, setCatatan] = useState(agunan.catatan_analis || "")
    const [kirimNotif, setKirimNotif] = useState(true)
    const [sibuk, mulai] = useTransition()

    const nPenghasilan = Number(penghasilan) || 0
    const nKewajiban = Number(kewajiban) || 0
    const nPasar = Number(nilaiPasar) || 0

    const totalBeban = angsuranKoperasiAktif + nKewajiban + angsuranBaru
    const dsr = nPenghasilan > 0 ? (totalBeban / nPenghasilan) * 100 : null
    const dsrLolos = dsr !== null && dsr <= 35

    const maksLtv = nPasar > 0 ? Math.round(nPasar * 0.6) : null
    const ltvPersen = nPasar > 0 ? (pokokDiajukan / nPasar) * 100 : null
    const ltvLolos = maksLtv !== null && pokokDiajukan <= maksLtv

    const simpan = () => {
        mulai(async () => {
            const h = await simpanAgunanPengajuanAction({
                pengajuanId,
                penghasilanBersih: nPenghasilan,
                kewajibanLain: nKewajiban,
                jenisSertifikat: jenisSert,
                noSertifikat: noSert,
                atasNama,
                hubunganPemilik: hubungan,
                shgbBerlakuSampai: jenisSert === "SHGB" ? shgbExp || null : null,
                alamatAgunan: alamat,
                luasTanah: luasTanah.trim() ? Number(luasTanah) : null,
                luasBangunan: luasBangunan.trim() ? Number(luasBangunan) : null,
                nilaiPasar: nPasar > 0 ? nPasar : null,
                penilai: penilai.trim() || null,
                tglPenilaian: tglPenilaian || null,
                tahap,
                catatanAnalis: catatan.trim() || null,
                kirimNotif,
            })
            void beriTahu(h.ok ? h.pesan : h.error, { ok: h.ok })
            if (h.ok) onSaved()
        })
    }

    return (
        <section className="space-y-4 rounded-md border border-emerald-200 bg-emerald-50/30 p-3.5 text-sm dark:border-emerald-900/50 dark:bg-emerald-950/10" aria-label="Verifikasi Agunan dan DSR">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Panel Verifikasi Beragunan (MJS Sejahtera)</span>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                    Tujuan: {LABEL_TUJUAN[agunan.tujuan || ""] ?? agunan.tujuan ?? "-"}
                </span>
            </div>

            {agunan.rencana_penggunaan && (
                <p className="rounded bg-background/80 px-3 py-2 text-xs text-muted-foreground">
                    <strong className="text-foreground">Rencana penggunaan:</strong> {agunan.rencana_penggunaan}
                </p>
            )}

            {/* Dokumen Persyaratan */}
            <div className="space-y-2 rounded-md border bg-background p-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Berkas Persyaratan ({dokumen.length})</h4>
                {dokumen.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Belum ada berkas terunggah.</p>
                ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                        {dokumen.map((d) => (
                            <div key={d.id} className="flex items-center justify-between gap-2 rounded border px-2.5 py-2 text-xs">
                                <div className="flex min-w-0 items-center gap-2">
                                    <FileText className="h-4 w-4 shrink-0 text-emerald-600" />
                                    <div className="min-w-0">
                                        <div className="truncate font-medium">{LABEL_DOK[d.jenis_dokumen] ?? d.jenis_dokumen}</div>
                                        <div className="truncate text-[11px] text-muted-foreground">
                                            {d.nama_file} · {Math.max(1, Math.round(Number(d.ukuran_byte) / 1024))} KB
                                        </div>
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                    <a href={`/api/agunan/dokumen/${d.id}`} target="_blank" rel="noopener noreferrer"
                                        className="inline-flex h-7 items-center gap-1 rounded border px-2 font-medium hover:bg-muted" title="Lihat berkas">
                                        <ExternalLink className="h-3 w-3" />Lihat
                                    </a>
                                    <a href={`/api/agunan/dokumen/${d.id}?download=1`}
                                        className="inline-flex h-7 items-center gap-1 rounded border px-2 font-medium hover:bg-muted" title="Unduh berkas">
                                        <Download className="h-3 w-3" />
                                    </a>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Kalkulator DSR <= 35% & Appraisal LTV <= 60% */}
            <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-2.5 rounded-md border bg-background p-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Kalkulator DSR (Maks. 35%)</h4>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">Penghasilan bersih / bln</span>
                            <InputUang className="text-right" value={penghasilan} onChange={setPenghasilan} />
                        </label>
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">Kewajiban luar / bln</span>
                            <InputUang className="text-right" value={kewajiban} onChange={setKewajiban} />
                        </label>
                    </div>
                    <dl className="space-y-1 border-t pt-2 text-xs">
                        <div className="flex justify-between"><dt className="text-muted-foreground">Angsuran koperasi aktif</dt><dd className="tabular-nums">{formatRupiah(angsuranKoperasiAktif)}</dd></div>
                        <div className="flex justify-between"><dt className="text-muted-foreground">Angsuran pengajuan ini</dt><dd className="tabular-nums">{formatRupiah(angsuranBaru)}</dd></div>
                        <div className="flex justify-between"><dt className="text-muted-foreground">Kewajiban luar</dt><dd className="tabular-nums">{formatRupiah(nKewajiban)}</dd></div>
                        <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total beban / bulan</dt><dd className="tabular-nums">{formatRupiah(totalBeban)}</dd></div>
                    </dl>
                    {dsr !== null && (
                        <div className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-xs font-semibold ${dsrLolos ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                            {!dsrLolos && <TriangleAlert className="h-3.5 w-3.5 shrink-0" />}
                            <span>DSR: {dsr.toFixed(1)}% {dsrLolos ? "(Memenuhi batas <= 35%)" : "(Melebihi batas 35%)"}</span>
                        </div>
                    )}
                </div>

                <div className="space-y-2.5 rounded-md border bg-background p-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Appraisal Agunan & LTV (Maks. 60%)</h4>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <label className="block sm:col-span-2">
                            <span className="mb-1 block text-xs text-muted-foreground">Nilai pasar hasil taksiran (Rp)</span>
                            <InputUang className="text-right" value={nilaiPasar} onChange={setNilaiPasar} />
                        </label>
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">Penilai / Surveyor</span>
                            <input type="text" value={penilai} onChange={(e) => setPenilai(e.target.value)}
                                className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" placeholder="Nama penilai" />
                        </label>
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">Tanggal appraisal</span>
                            <input type="date" value={tglPenilaian} onChange={(e) => setTglPenilaian(e.target.value)}
                                className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" />
                        </label>
                    </div>
                    {maksLtv !== null && ltvPersen !== null ? (
                        <div className="space-y-1 border-t pt-2 text-xs">
                            <div className="flex justify-between"><span className="text-muted-foreground">Maks. plafon (60% LTV)</span><span className="font-semibold tabular-nums">{formatRupiah(maksLtv)}</span></div>
                            <div className={`flex items-center gap-2 rounded px-2.5 py-1.5 font-semibold ${ltvLolos ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                                {!ltvLolos && <TriangleAlert className="h-3.5 w-3.5 shrink-0" />}
                                <span>LTV Pengajuan: {ltvPersen.toFixed(1)}% {ltvLolos ? "(Memenuhi batas <= 60%)" : "(Melebihi plafon LTV 60%)"}</span>
                            </div>
                        </div>
                    ) : (
                        <p className="text-xs text-muted-foreground">Isi nilai pasar hasil survei/appraisal untuk menghitung batas LTV 60%.</p>
                    )}
                </div>
            </div>

            {/* Data Sertifikat & Tahap */}
            <div className="space-y-3 rounded-md border bg-background p-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Data Objek Agunan & Progres Tahapan</h4>
                <div className="grid gap-2 sm:grid-cols-4">
                    <label className="block">
                        <span className="mb-1 block text-xs text-muted-foreground">Sertifikat</span>
                        <select value={jenisSert} onChange={(e) => setJenisSert(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
                            <option value="SHM">SHM</option>
                            <option value="SHGB">SHGB</option>
                        </select>
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs text-muted-foreground">Nomor Sertifikat</span>
                        <input type="text" value={noSert} onChange={(e) => setNoSert(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" />
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs text-muted-foreground">Atas Nama</span>
                        <input type="text" value={atasNama} onChange={(e) => setAtasNama(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" />
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs text-muted-foreground">Kepemilikan</span>
                        <select value={hubungan} onChange={(e) => setHubungan(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs">
                            <option value="anggota">Anggota</option>
                            <option value="pasangan">Pasangan</option>
                        </select>
                    </label>
                    {jenisSert === "SHGB" && (
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">SHGB s.d.</span>
                            <input type="date" value={shgbExp} onChange={(e) => setShgbExp(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" />
                        </label>
                    )}
                    <label className="block sm:col-span-2">
                        <span className="mb-1 block text-xs text-muted-foreground">Alamat Agunan</span>
                        <input type="text" value={alamat} onChange={(e) => setAlamat(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">LT (m²)</span>
                            <input type="text" value={luasTanah} onChange={(e) => setLuasTanah(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs text-right" />
                        </label>
                        <label className="block">
                            <span className="mb-1 block text-xs text-muted-foreground">LB (m²)</span>
                            <input type="text" value={luasBangunan} onChange={(e) => setLuasBangunan(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs text-right" />
                        </label>
                    </div>
                </div>

                <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                    <label className="block">
                        <span className="mb-1 block text-xs font-medium">Tahap Pengajuan Beragunan</span>
                        <select value={tahap} onChange={(e) => setTahap(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2.5 text-xs font-medium">
                            {TAHAP_PILIHAN.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
                        </select>
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs font-medium">Catatan Analis (tampil ke anggota)</span>
                        <input type="text" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Contoh: Jadwal survei Jumat 10.00"
                            className="h-9 w-full rounded-md border bg-background px-2.5 text-xs" />
                    </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input type="checkbox" checked={kirimNotif} onChange={(e) => setKirimNotif(e.target.checked)} className="h-4 w-4 rounded border" />
                        Kirim notifikasi Push & Email progres tahap ke anggota
                    </label>
                    <button type="button" disabled={sibuk} onClick={simpan}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        {sibuk ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        Simpan Analisa & Tahap
                    </button>
                </div>
            </div>
        </section>
    )
}
