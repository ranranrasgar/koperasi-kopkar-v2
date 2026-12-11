"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Trash2, Undo2 } from "lucide-react"
import { batalBuktiAction, batalPinjamanAction, cekBatalLintasBulanAction, hapusPasanganBatalAction, hapusSemuaPasanganBatalAction } from "@/app/actions/transaksi"
import { ModalForm } from "@/components/ui/Modal"
import { formatTanggal } from "@/lib/format"
import { beriTahu, tanyaYa } from "@/components/ui/Tanya"

/**
 * Form alasan pembatalan. Transaksi asal tetap ada; pembalik dibuat oleh backend/src/posting/koreksi.ts.
 * `seluruhPinjaman`: `no` adalah nomor pinjaman tunai, dan semua angsurannya beserta pencairannya dibatalkan sekaligus.
 */
export function FormBatal({ no, onSelesai, seluruhPinjaman = false }: { no: string; onSelesai: () => void; seluruhPinjaman?: boolean }) {
    const [alasan, setAlasan] = useState("")
    const [pesan, setPesan] = useState<string | null>(null)
    const [lintasBulan, setLintasBulan] = useState<string | null>(null)
    const [bolehHapusPermanen, setBolehHapusPermanen] = useState(false)
    const [hapusPermanen, setHapusPermanen] = useState(false)
    const [sibuk, mulai] = useTransition()
    useEffect(() => {
        let batal = false
        cekBatalLintasBulanAction(no).then((r) => {
            if (batal || !r) return
            if (!seluruhPinjaman && r.tanggalAsal) setLintasBulan(r.tanggalAsal)
            setBolehHapusPermanen(r.bolehHapusPermanen)
        })
        return () => { batal = true }
    }, [no, seluruhPinjaman])
    const kirim = async () => {
        const konfirmasi = hapusPermanen
            ? `HAPUS PERMANEN ${seluruhPinjaman ? `pinjaman ${no} beserta seluruh angsurannya` : no}? Baris transaksi dan jurnalnya akan dihapus agar bulan asal bersih (arsip tetap tersimpan di Audit Data). Tindakan ini tidak bisa diurungkan.`
            : (seluruhPinjaman
                ? `Batalkan pinjaman ${no} beserta SEMUA angsurannya? Pembalik bertanggal hari ini dibuat untuk setiap angsuran dan pencairannya, dan ini tidak bisa diurungkan.`
                : `Batalkan ${no}? Transaksi pembalik bertanggal hari ini akan dibuat, dan ini tidak bisa diurungkan.`)
        if (!(await tanyaYa(konfirmasi))) return
        mulai(async () => {
            const h = seluruhPinjaman ? await batalPinjamanAction(no, alasan, hapusPermanen) : await batalBuktiAction(no, alasan, hapusPermanen)
            setPesan(h?.ok ? h.pesan : h?.error ?? "Gagal membatalkan")
            if (h?.ok) onSelesai()
        })
    }
    return (
        <div className="space-y-2 rounded-md border p-3 text-sm">
            <h3 className="font-semibold">{seluruhPinjaman ? "Batalkan pinjaman" : "Batalkan transaksi"}</h3>
            <p className="text-muted-foreground">{seluruhPinjaman
                ? "Untuk pinjaman yang salah input atau dibatalkan anggota. Semua angsuran dibatalkan dari yang terakhir, lalu pencairannya."
                : "Secara bawaan transaksi asal tetap tersimpan dan sistem membuat pembalik bertanggal hari ini beserta jurnal kebalikannya."}</p>
            {lintasBulan && !hapusPermanen && (
                <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                    <b>Perhatian beda bulan:</b> Bukti asal bertanggal <b>{formatTanggal(lintasBulan)}</b>, sedangkan pembalik tercatat bertanggal hari ini. Mutasi bulanan pada Bank Book/laporan bulan asal akan bergeser sampai diselaraskan.
                </p>
            )}
            {bolehHapusPermanen && (
                <label className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50/60 p-2.5 text-xs dark:border-red-900/40 dark:bg-red-950/20">
                    <input type="checkbox" checked={hapusPermanen} onChange={(e) => setHapusPermanen(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border" />
                    <span>
                        <b className="text-red-700 dark:text-red-300">Hapus Permanen (Tahun Buku Berjalan)</b> — hapus baris transaksi & jurnalnya agar mutasi Bank/Neraca bulan asal langsung bersih tanpa pembalik lintas bulan (arsip data lama tetap tersimpan di <b>Audit Data</b>).
                    </span>
                </label>
            )}
            <label className="block"><span className="mb-1 block text-xs font-semibold text-muted-foreground">Alasan (minimal 10 karakter)</span>
                <textarea value={alasan} onChange={(e) => setAlasan(e.target.value)} maxLength={255} rows={2} className="w-full rounded-md border bg-background px-3 py-2" /></label>
            {pesan && <p role="alert">{pesan}</p>}
            <div className="flex justify-end">
                <button type="button" onClick={kirim} disabled={sibuk || alasan.trim().length < 10}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                    {sibuk ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} {hapusPermanen ? "Hapus Permanen" : (seluruhPinjaman ? "Batalkan Pinjaman" : "Batalkan Transaksi")}</button>
            </div>
        </div>
    )
}

/** Tombol pembatalan satu bukti, untuk detail pinjaman. `ikon`: tombol kecil tanpa teks untuk baris tabel. `seluruhPinjaman`: lihat FormBatal. */
export function TombolBatalBukti({ no, label, ikon = false, seluruhPinjaman = false }: { no: string; label: string; ikon?: boolean; seluruhPinjaman?: boolean }) {
    const [buka, setBuka] = useState(false)
    const router = useRouter()
    return (
        <>
            {ikon
                ? <button type="button" onClick={() => setBuka(true)} title={label} aria-label={`${label} ${no}`} className="rounded p-1.5 text-red-600 hover:bg-muted"><Undo2 className="h-4 w-4" /></button>
                : <button type="button" onClick={() => setBuka(true)} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-red-300 bg-background px-3 text-sm font-medium text-red-700 shadow-sm hover:bg-red-50"><Undo2 className="h-4 w-4" /> {label}</button>}
            <ModalForm open={buka} onOpenChange={setBuka} kunci={false} judul={`${label}: ${no}`}>
                <FormBatal no={no} seluruhPinjaman={seluruhPinjaman} onSelesai={() => { setBuka(false); router.refresh() }} />
            </ModalForm>
        </>
    )
}

/** Pembatalan lewat nomor bukti di Audit Data, untuk transaksi yang tidak punya halaman detail (mis. KPR). */
export function BatalLewatNomor() {
    const [no, setNo] = useState("")
    const [buka, setBuka] = useState(false)
    const router = useRouter()
    return (
        <section className="rounded-md border p-3 text-sm print:hidden">
            <h2 className="font-semibold">Batalkan transaksi lewat nomor bukti</h2>
            <p className="mt-1 text-muted-foreground">Untuk simpanan, angsuran (hanya yang terakhir), serta pencairan pinjaman dan KPR yang belum punya angsuran.</p>
            <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (no.trim()) setBuka(true) }}>
                <input value={no} onChange={(e) => setNo(e.target.value)} placeholder="Nomor bukti atau nomor pinjaman" aria-label="Nomor bukti" className="h-9 w-72 rounded-md border bg-background px-3 font-mono text-xs" />
                <button type="submit" disabled={!no.trim()} className="h-9 rounded-md border border-red-300 px-3 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">Lanjut</button>
            </form>
            <ModalForm open={buka} onOpenChange={setBuka} kunci={false} judul={`Batalkan ${no.trim()}`}>
                <FormBatal no={no.trim()} onSelesai={() => { setBuka(false); setNo(""); router.refresh() }} />
            </ModalForm>
        </section>
    )
}

/** Tombol di Riwayat Koreksi Audit Data untuk menghapus permanen pasangan bukti batal + pembalik pada tahun buku berjalan (superadmin). */
export function TombolHapusPasanganBatal({ id, noBukti, pembalik }: { id: number; noBukti: string; pembalik: string | null }) {
    const [sibuk, mulai] = useTransition()
    const router = useRouter()
    const jalankan = async () => {
        if (!(await tanyaYa(`Hapus permanen pasangan pembatalan ${noBukti}${pembalik ? ` dan pembaliknya (${pembalik})` : ""}? Kedua baris jurnal dan transaksi akan dihapus agar saldo bulanan bersih (riwayat tetap tersimpan di Audit Data).`))) return
        mulai(async () => {
            const h = await hapusPasanganBatalAction(id)
            if (h) void beriTahu(h.ok ? h.pesan : h.error, { ok: !!h.ok })
            if (h?.ok) router.refresh()
        })
    }
    return (
        <button type="button" onClick={jalankan} disabled={sibuk} title="Hapus permanen pasangan asal + pembalik"
            className="inline-flex h-7 items-center gap-1 rounded border border-red-300 px-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
            {sibuk ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
            Hapus Permanen
        </button>
    )
}

export function TombolBersihkanSemuaBatal({ jumlah }: { jumlah: number }) {
    const [sibuk, mulai] = useTransition()
    const router = useRouter()
    if (jumlah <= 0) return null
    const jalankan = async () => {
        if (!(await tanyaYa(`Hapus permanen SEMUA (${jumlah}) pasangan transaksi batal pada tahun buku berjalan? Seluruh baris jurnal dan transaksi pasangannya akan dibersihkan, dan arsipnya tetap tersimpan di Audit Data.`))) return
        mulai(async () => {
            const h = await hapusSemuaPasanganBatalAction()
            if (h) void beriTahu(h.ok ? h.pesan : h.error, { ok: !!h.ok })
            if (h?.ok) router.refresh()
        })
    }
    return (
        <button type="button" onClick={jalankan} disabled={sibuk}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">
            {sibuk ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Hapus Permanen Semua ({jumlah})
        </button>
    )
}
