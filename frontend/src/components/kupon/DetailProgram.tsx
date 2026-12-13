"use client"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Bell, Pencil, Plus, Trash2 } from "lucide-react"
import { hexWarna, WARNA_SESI } from "@kopkar/backend/src/kupon-umum.ts"
import type { InfoKupon, RekapSesi } from "@kopkar/backend/src/kupon.ts"
import {
    batalkanProgramAction, geserAction, hapusProgramAction, hapusSesiAction, keluarkanAction, kirimPengingatAction,
    saringAction, selesaikanAction, simpanSesiAction, tambahManualAction, terbitkanAction,
} from "@/app/actions/kupon"
import type { Hasil } from "@/app/actions/transaksi"
import { TombolEkspor } from "@/components/laporan/TombolEkspor"
import { Field, HasilTransaksi, SubmitButton, useAksiForm } from "@/components/transaksi/common"
import { Input } from "@/components/ui/input"
import { ModalForm } from "@/components/ui/Modal"
import { tanyaIsian, tanyaYa } from "@/components/ui/Tanya"
import { TombolCetak } from "@/components/ui/TombolCetak"
import { FormProgram, type IsianProgramAwal } from "./FormProgram"
import { statusTampil, tglIndo } from "./KartuKupon"

export interface Sesi { id: number; nama: string; tanggal: string; jamMulai: string; jamSelesai: string; lokasi: string; warna: string; kuota: number; urut: number }
export interface Izin { tambah: boolean; ubah: boolean; hapus: boolean }

const tombol = "inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50"
const Swatch = ({ warna }: { warna: string | null }) => <span className="inline-block h-3 w-3 rounded-full align-middle" style={{ backgroundColor: hexWarna(warna) }} />

function useAksi() {
    const router = useRouter()
    const [hasil, setHasil] = useState<Hasil>(null)
    const [sibuk, mulai] = useTransition()
    const jalan = (fn: () => Promise<Hasil>) => mulai(async () => { const h = await fn(); setHasil(h); if (h?.ok) router.refresh() })
    return { hasil, setHasil, sibuk, jalan }
}

// ---------- Tombol program ----------

export function AksiProgram({ program, rekap, opsiStatus, izin }: { program: IsianProgramAwal & { status: string }; rekap: RekapSesi[]; opsiStatus: string[]; izin: Izin }) {
    const { hasil, setHasil, sibuk, jalan } = useAksi()
    const [ubah, setUbah] = useState(false)
    const terbit = async () => {
        const rinci = rekap.map((r) => `${r.nama}: ${r.jumlah}`).join(", ")
        const total = rekap.reduce((n, r) => n + r.jumlah, 0)
        if (await tanyaYa(`Terbitkan ${total} kupon (${rinci})? Anggota langsung menerima notifikasi. Program tidak bisa diubah atau dihapus lagi.`, { judul: "Terbitkan kupon" }))
            jalan(() => terbitkanAction(program.id))
    }
    const batal = async () => {
        const a = await tanyaIsian("Alasan pembatalan (dikirim ke anggota):", { judul: "Batalkan program", minimal: 5 })
        if (a !== null) jalan(() => batalkanProgramAction(program.id, a))
    }
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
                {program.status === "draf" && <>
                    {izin.ubah && <button type="button" className={tombol} onClick={() => { setHasil(null); setUbah(true) }}><Pencil className="h-4 w-4" /> Ubah program</button>}
                    {izin.tambah && <button type="button" className={tombol} disabled={sibuk} onClick={async () => {
                        if (await tanyaYa("Saring ulang anggota dan bagi ke sesi? Geseran manual dan anggota yang dikeluarkan akan diatur ulang (tambahan manual tetap).", { judul: "Saring & Bagi" }))
                            jalan(() => saringAction(program.id))
                    }}>Saring &amp; Bagi</button>}
                    {izin.tambah && <button type="button" className={`${tombol} border-primary bg-primary text-primary-foreground hover:bg-primary/90`} disabled={sibuk} onClick={terbit}>Terbitkan</button>}
                    {izin.hapus && <button type="button" className={`${tombol} text-red-600`} disabled={sibuk} onClick={async () => {
                        if (await tanyaYa(`Hapus program "${program.nama}" beserta sesi dan daftar anggotanya?`, { judul: "Hapus program" })) {
                            const h = await hapusProgramAction(program.id)
                            if (h?.ok) window.location.href = "/dashboard/kupon"; else setHasil(h)
                        }
                    }}><Trash2 className="h-4 w-4" /> Hapus</button>}
                </>}
                {program.status === "terbit" && izin.ubah && <>
                    <button type="button" className={tombol} disabled={sibuk} onClick={async () => {
                        if (await tanyaYa("Tutup program? Penukaran dan geser kupon dihentikan.", { judul: "Selesaikan program" })) jalan(() => selesaikanAction(program.id))
                    }}>Selesaikan</button>
                    <button type="button" className={`${tombol} text-red-600`} disabled={sibuk} onClick={batal}>Batalkan program</button>
                </>}
                {program.status === "batal" && izin.hapus && <button type="button" className={`${tombol} text-red-600`} disabled={sibuk} onClick={async () => {
                    if (await tanyaYa(`Hapus program "${program.nama}" yang sudah dibatalkan beserta seluruh kupon dan riwayat penukarannya? Tidak bisa dikembalikan.`, { judul: "Hapus program" })) {
                        const h = await hapusProgramAction(program.id)
                        if (h?.ok) window.location.href = "/dashboard/kupon"; else setHasil(h)
                    }
                }}><Trash2 className="h-4 w-4" /> Hapus</button>}
            </div>
            <ModalForm open={ubah} onOpenChange={setUbah} lebar="sm:max-w-2xl" judul="Ubah program kupon">
                {ubah && <FormProgram awal={program} opsiStatus={opsiStatus} onSelesai={(h) => { if (h) setHasil(h); setUbah(false) }} />}
            </ModalForm>
            <HasilTransaksi hasil={ubah ? null : hasil} />
        </div>
    )
}

// ---------- Sesi ----------

function FormSesi({ programId, awal, urutBaru, onSelesai }: { programId: number; awal: Sesi | null; urutBaru: number; onSelesai: (h?: Hasil) => void }) {
    const router = useRouter()
    const { hasil, onSubmit, pending } = useAksiForm(async (p: Hasil, f: FormData) => {
        const h = await simpanSesiAction(p, f)
        if (h?.ok) { router.refresh(); onSelesai(h) }
        return h
    })
    return (
        <form onSubmit={onSubmit} className="space-y-3">
            <input type="hidden" name="programId" value={programId} />
            {awal && <input type="hidden" name="id" value={awal.id} />}
            <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nama sesi" htmlFor="ks-nama"><Input id="ks-nama" name="nama" maxLength={50} required defaultValue={awal?.nama ?? `Sesi ${urutBaru}`} /></Field>
                <Field label="Urutan pembagian" htmlFor="ks-urut"><Input id="ks-urut" name="urut" type="number" defaultValue={awal?.urut ?? urutBaru} /></Field>
                <Field label="Tanggal" htmlFor="ks-tgl"><Input id="ks-tgl" name="tanggal" type="date" required defaultValue={awal?.tanggal} /></Field>
                <Field label="Kuota (orang)" htmlFor="ks-kuota"><Input id="ks-kuota" name="kuota" type="number" min={1} required defaultValue={awal?.kuota ?? 100} /></Field>
                <Field label="Jam mulai" htmlFor="ks-mulai"><Input id="ks-mulai" name="jamMulai" type="time" required defaultValue={awal?.jamMulai ?? "08:00"} /></Field>
                <Field label="Jam selesai" htmlFor="ks-selesai"><Input id="ks-selesai" name="jamSelesai" type="time" required defaultValue={awal?.jamSelesai ?? "12:00"} /></Field>
            </div>
            <Field label="Lokasi" htmlFor="ks-lokasi"><Input id="ks-lokasi" name="lokasi" maxLength={100} required defaultValue={awal?.lokasi ?? ""} placeholder="Aula Koperasi" /></Field>
            <fieldset className="text-sm">
                <legend className="mb-1 font-medium">Warna kupon</legend>
                <div className="flex flex-wrap gap-3">
                    {WARNA_SESI.map((w, i) => (
                        <label key={w.kunci} className="flex items-center gap-1.5">
                            <input type="radio" name="warna" value={w.kunci} required defaultChecked={awal ? awal.warna === w.kunci : i === (urutBaru - 1) % WARNA_SESI.length} />
                            <span className="inline-block h-5 w-5 rounded" style={{ backgroundColor: w.hex }} /> {w.nama}
                        </label>
                    ))}
                </div>
            </fieldset>
            <HasilTransaksi hasil={hasil} />
            <div className="flex gap-2">
                <SubmitButton pending={pending}>{awal ? "Simpan" : "Tambah sesi"}</SubmitButton>
                <button type="button" onClick={() => onSelesai()} className="h-9 rounded-md px-4 text-sm text-muted-foreground hover:bg-muted">Batal</button>
            </div>
        </form>
    )
}

export function DaftarSesi({ programId, status, sesi, rekap, izin }: { programId: number; status: string; sesi: Sesi[]; rekap: RekapSesi[]; izin: Izin }) {
    const { hasil, setHasil, sibuk, jalan } = useAksi()
    const [form, setForm] = useState<Sesi | "baru" | null>(null)
    const bisaAtur = status === "draf" || status === "terbit"
    const isi = new Map(rekap.map((r) => [r.sesiId, r]))
    const tanpa = isi.get(null)
    return (
        <div className="space-y-3">
            {bisaAtur && izin.tambah && <button type="button" className={tombol} onClick={() => { setHasil(null); setForm("baru") }}><Plus className="h-4 w-4" /> Tambah sesi</button>}
            <ModalForm open={form !== null} onOpenChange={(b) => { if (!b) setForm(null) }} lebar="sm:max-w-[36rem]" judul={form === "baru" ? "Tambah sesi" : "Ubah sesi"}>
                {form !== null && <FormSesi programId={programId} awal={form === "baru" ? null : form} urutBaru={sesi.length + 1} onSelesai={(h) => { if (h) setHasil(h); setForm(null) }} />}
            </ModalForm>
            <HasilTransaksi hasil={form === null ? hasil : null} />
            {sesi.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada sesi penukaran.</p> : (
                <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left"><tr>
                            <th className="p-2">Sesi</th><th className="p-2">Jadwal</th><th className="p-2">Lokasi</th>
                            <th className="p-2 text-right">Isi / kuota</th><th className="p-2 text-right">Ditukar</th><th className="p-2" />
                        </tr></thead>
                        <tbody>
                            {sesi.map((s) => {
                                const r = isi.get(s.id)
                                const lebih = (r?.jumlah ?? 0) > s.kuota
                                return (
                                    <tr key={s.id} className="border-t">
                                        <td className="p-2 font-medium"><Swatch warna={s.warna} /> {s.nama}</td>
                                        <td className="p-2">{tglIndo(s.tanggal)}, {s.jamMulai}–{s.jamSelesai}</td>
                                        <td className="p-2">{s.lokasi}</td>
                                        <td className={`p-2 text-right ${lebih ? "font-semibold text-red-600" : ""}`}>{r?.jumlah ?? 0} / {s.kuota}</td>
                                        <td className="p-2 text-right">{r?.ditukar ?? 0}</td>
                                        <td className="p-2 text-right whitespace-nowrap">
                                            {status === "terbit" && izin.ubah && <button type="button" title="Kirim pengingat ke yang belum menukar" disabled={sibuk} className="rounded p-1.5 hover:bg-muted"
                                                onClick={async () => { if (await tanyaYa(`Kirim pengingat ke anggota ${s.nama} yang belum menukar?`, { judul: "Kirim pengingat" })) jalan(() => kirimPengingatAction(s.id)) }}><Bell className="h-4 w-4" /></button>}
                                            {bisaAtur && izin.ubah && <button type="button" title="Ubah sesi" className="rounded p-1.5 hover:bg-muted" onClick={() => { setHasil(null); setForm(s) }}><Pencil className="h-4 w-4" /></button>}
                                            {bisaAtur && izin.hapus && <button type="button" title="Hapus sesi" disabled={sibuk} className="rounded p-1.5 text-red-600 hover:bg-muted"
                                                onClick={async () => { if (await tanyaYa(`Hapus ${s.nama}? Anggota di dalamnya menjadi tanpa sesi.`, { judul: "Hapus sesi" })) jalan(() => hapusSesiAction(s.id)) }}><Trash2 className="h-4 w-4" /></button>}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {tanpa && tanpa.jumlah > 0 && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                {tanpa.jumlah} anggota belum mendapat sesi. Tambah kuota atau sesi lalu Saring &amp; Bagi, atau geser mereka di daftar anggota.</p>}
        </div>
    )
}

// ---------- Anggota ----------

export function DaftarAnggotaKupon({ programId, status, sesi, kupon, izin }: { programId: number; status: string; sesi: Sesi[]; kupon: InfoKupon[]; izin: Izin }) {
    const { hasil, setHasil, sibuk, jalan } = useAksi()
    const [filterSesi, setFilterSesi] = useState("semua")
    const [cari, setCari] = useState("")
    const [pilih, setPilih] = useState<Set<number>>(new Set())
    const [tujuan, setTujuan] = useState("")
    const [tambah, setTambah] = useState(false)
    const bisaAtur = (status === "draf" || status === "terbit") && izin.ubah
    const tampil = useMemo(() => kupon.filter((k) =>
        (filterSesi === "semua" || (filterSesi === "tanpa" ? k.sesiId === null : String(k.sesiId) === filterSesi))
        && (!cari || k.nama.toLowerCase().includes(cari.toLowerCase()) || k.kodeAgt.includes(cari) || (k.kode ?? "").includes(cari.toUpperCase()))), [kupon, filterSesi, cari])
    const bisaGeser = (k: InfoKupon) => k.status === "draf" || k.status === "aktif"
    const ubahPilih = (id: number, on: boolean) => setPilih((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
    const geser = () => {
        if (!tujuan || !pilih.size) return
        jalan(async () => { const h = await geserAction(programId, [...pilih], Number(tujuan)); if (h?.ok) setPilih(new Set()); return h })
    }
    const keluarkan = async (k: InfoKupon) => {
        const a = await tanyaIsian(`Alasan mengeluarkan ${k.nama} dari program:`, { judul: k.status === "aktif" ? "Batalkan kupon" : "Keluarkan anggota", minimal: 3 })
        if (a !== null) jalan(() => keluarkanAction(programId, k.id, a))
    }
    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
                <select aria-label="Saring sesi" value={filterSesi} onChange={(e) => setFilterSesi(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
                    <option value="semua">Semua sesi</option>
                    {sesi.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
                    <option value="tanpa">Tanpa sesi</option>
                </select>
                <Input aria-label="Cari anggota" placeholder="Cari nama / kode" value={cari} onChange={(e) => setCari(e.target.value)} className="h-9 w-56" />
                {bisaAtur && <>
                    <select aria-label="Sesi tujuan" value={tujuan} onChange={(e) => setTujuan(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
                        <option value="">Geser ke…</option>
                        {sesi.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
                    </select>
                    <button type="button" className={tombol} disabled={sibuk || !tujuan || !pilih.size} onClick={geser}>Geser {pilih.size || ""}</button>
                </>}
                {(status === "draf" || status === "terbit") && izin.tambah && sesi.length > 0 &&
                    <button type="button" className={tombol} onClick={() => { setHasil(null); setTambah(true) }}><Plus className="h-4 w-4" /> Tambah manual</button>}
            </div>
            <ModalForm open={tambah} onOpenChange={setTambah} judul="Tambah anggota manual" keterangan="Anggota aktif mana pun boleh ditambahkan; alasannya dicatat.">
                {tambah && <FormTambahManual programId={programId} sesi={sesi} onSelesai={(h) => { if (h) setHasil(h); setTambah(false) }} />}
            </ModalForm>
            <HasilTransaksi hasil={tambah ? null : hasil} />
            <p className="text-sm text-muted-foreground">{tampil.length} dari {kupon.length} baris</p>
            <div className="max-h-[32rem] overflow-auto rounded-lg border">
                <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted text-left"><tr>
                        {bisaAtur && <th className="p-2"><input type="checkbox" aria-label="Pilih semua" onChange={(e) => setPilih(e.target.checked ? new Set(tampil.filter(bisaGeser).map((k) => k.id)) : new Set())} /></th>}
                        <th className="p-2">Anggota</th><th className="p-2">Sesi</th><th className="p-2">Kode</th><th className="p-2">Status</th><th className="p-2">Keterangan</th>{bisaAtur && <th className="p-2" />}
                    </tr></thead>
                    <tbody>
                        {tampil.map((k) => (
                            <tr key={k.id} className="border-t">
                                {bisaAtur && <td className="p-2"><input type="checkbox" aria-label={`Pilih ${k.nama}`} disabled={!bisaGeser(k)} checked={pilih.has(k.id)} onChange={(e) => ubahPilih(k.id, e.target.checked)} /></td>}
                                <td className="p-2"><span className="font-medium">{k.nama}</span> <span className="text-muted-foreground">{k.kodeAgt}</span></td>
                                <td className="p-2">{k.sesi ? <><Swatch warna={k.warna} /> {k.sesi}</> : <span className="text-amber-600">Tanpa sesi</span>}</td>
                                <td className="p-2 font-mono">{k.kode ?? "—"}</td>
                                <td className="p-2">{statusTampil(k)}</td>
                                <td className="p-2 text-muted-foreground">{[k.manual ? "Manual" : null, k.alasan, k.ditukarPada ? `Ditukar ${k.ditukarPada} (${k.ditukarOleh})` : null].filter(Boolean).join(" · ")}</td>
                                {bisaAtur && <td className="p-2 text-right">{bisaGeser(k) && <button type="button" title="Keluarkan" disabled={sibuk} className="rounded p-1.5 text-red-600 hover:bg-muted" onClick={() => keluarkan(k)}><Trash2 className="h-4 w-4" /></button>}</td>}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}

function FormTambahManual({ programId, sesi, onSelesai }: { programId: number; sesi: Sesi[]; onSelesai: (h?: Hasil) => void }) {
    const router = useRouter()
    const { hasil, onSubmit, pending } = useAksiForm(async (_: Hasil, f: FormData) => {
        const h = await tambahManualAction(programId, String(f.get("kodeAgt") ?? ""), Number(f.get("sesiId")), String(f.get("alasan") ?? ""))
        if (h?.ok) { router.refresh(); onSelesai(h) }
        return h
    })
    return (
        <form onSubmit={onSubmit} className="space-y-3">
            <Field label="Kode anggota" htmlFor="tm-kode"><Input id="tm-kode" name="kodeAgt" required placeholder="0123-4567" /></Field>
            <Field label="Sesi" htmlFor="tm-sesi">
                <select id="tm-sesi" name="sesiId" required className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    {sesi.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}
                </select>
            </Field>
            <Field label="Alasan" htmlFor="tm-alasan"><Input id="tm-alasan" name="alasan" required maxLength={255} /></Field>
            <HasilTransaksi hasil={hasil} />
            <SubmitButton pending={pending}>Tambahkan</SubmitButton>
        </form>
    )
}

// ---------- Laporan ----------

export function LaporanProgram({ nama, rekap, kupon }: { nama: string; rekap: RekapSesi[]; kupon: InfoKupon[] }) {
    const bagian = [
        { judul: "Rekap per sesi", baris: [["Sesi", "Tanggal", "Kuota", "Kupon", "Ditukar", "Belum", "Di luar sesi"],
            ...rekap.map((r) => [r.nama, r.tanggal ?? "-", String(r.kuota), String(r.jumlah), String(r.ditukar), String(r.jumlah - r.ditukar), String(r.diLuarSesi)])] },
        { judul: "Daftar kupon", baris: [["Sesi", "Kode anggota", "Nama", "Kode kupon", "Status", "Ditukar", "Petugas", "Diambil oleh"],
            ...kupon.filter((k) => k.status !== "dikeluarkan").map((k) => [k.sesi ?? "-", k.kodeAgt, k.nama, k.kode ?? "-", statusTampil(k), k.ditukarPada ?? "", k.ditukarOleh ?? "", k.diambilOleh ?? ""])] },
    ]
    return (
        <div className="space-y-3">
            <div className="flex gap-2">
                <TombolCetak bagian={bagian} judul={`Laporan Kupon: ${nama}`} />
                <TombolEkspor nama={`kupon-${nama}`} bagian={bagian} judul={`Laporan Kupon: ${nama}`} />
            </div>
            <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left"><tr>{bagian[0].baris[0].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
                    <tbody>
                        {rekap.map((r) => (
                            <tr key={r.sesiId ?? "tanpa"} className="border-t">
                                <td className="p-2 font-medium"><Swatch warna={r.warna} /> {r.nama}</td><td className="p-2">{r.tanggal ?? "-"}</td>
                                <td className="p-2">{r.kuota}</td><td className="p-2">{r.jumlah}</td><td className="p-2">{r.ditukar}</td>
                                <td className="p-2">{r.jumlah - r.ditukar}</td><td className="p-2">{r.diLuarSesi}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}
