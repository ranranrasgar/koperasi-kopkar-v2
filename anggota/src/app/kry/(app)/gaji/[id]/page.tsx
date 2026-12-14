import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { KODE_HADIR, type KodeHadir } from "@kopkar/backend/src/gaji/hitung.ts"
import { rincianGajiKaryawan } from "@kopkar/backend/src/karyawan/gaji.ts"
import { Baris, JudulBagian, Kartu, Kepala } from "@/components/ui"
import { tanggalPanjang } from "@/lib/absen-karyawan"
import { pool } from "@/lib/db"
import { rupiah } from "@/lib/format"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Slip gaji" }

const URUT_HADIR: KodeHadir[] = ["ATN", "RD", "ANN", "MED", "MAT", "UNP", "ABS"]

/** Rincian satu periode gaji: slip (bila final), kehadiran, dan lembur. Semua dari data admin, hanya dibaca. */
export default async function SlipGajiPage({ params }: { params: Promise<{ id: string }> }) {
    const k = await wajibKaryawan()
    const { id } = await params
    const r = /^\d+$/.test(id) ? await rincianGajiKaryawan(pool, k.id, Number(id)) : null
    if (!r) notFound()
    const { periode: p, slip: s, hadir, lembur } = r
    const g = s?.gaji
    const kurang = (v: number) => `− ${rupiah(v)}`
    return (
        <main className="px-5">
            <Kepala judul={tanggalPanjang(`${p.periode}-01`, { month: "long", year: "numeric" })}
                sub={`${tanggalPanjang(p.dari, { day: "numeric", month: "short" })} – ${tanggalPanjang(p.sampai, { day: "numeric", month: "short", year: "numeric" })}`} kembali="/gaji" />

            {g ? (
                <section className="hero rounded-[var(--radius-kartu)] p-5">
                    <p className="relative text-xs font-semibold uppercase tracking-[0.12em] opacity-80">Gaji bersih</p>
                    <p className="angka relative mt-1 text-[2rem] font-bold leading-tight">{rupiah(g.gajiBersih)}</p>
                    <div className="relative mt-4 grid grid-cols-2 gap-2">
                        <div className="rounded-2xl bg-white/12 px-4 py-3"><p className="text-xs opacity-75">Pendapatan</p><p className="angka mt-0.5 font-bold">{rupiah(g.gajiKotor)}</p></div>
                        <div className="rounded-2xl bg-white/12 px-4 py-3"><p className="text-xs opacity-75">Potongan</p><p className="angka mt-0.5 font-bold">{rupiah(g.totalPotongan)}</p></div>
                    </div>
                </section>
            ) : (
                <p className="rounded-xl bg-tunggu/15 px-4 py-3 text-sm font-medium text-tunggu">
                    {p.status === "final" ? "Slip periode ini tidak memuat nama Anda." : "Periode ini masih dihitung admin. Slip tampil setelah periode difinalkan; kehadiran dan lembur di bawah bisa masih berubah."}
                </p>
            )}

            {g && s && <>
                <JudulBagian>Pendapatan</JudulBagian>
                <Kartu className="px-5"><dl className="divide-y divide-garis">
                    <Baris label="Upah minimum" nilai={rupiah(s.umk)} />
                    {s.tunjJabatan > 0 && <Baris label="Tunj. jabatan" nilai={rupiah(s.tunjJabatan)} />}
                    {g.potUmk + g.potTunjJabatan > 0 && <Baris label={`Potongan tidak hadir (${g.hariPotong} hari)`} nilai={kurang(g.potUmk + g.potTunjJabatan)} warna="text-keluar" />}
                    <Baris label={`Transport (${g.hk} hari)`} nilai={rupiah(g.transport)} />
                    <Baris label={`Makan (${g.hk} hari)`} nilai={rupiah(g.makan)} />
                    {g.uangLembur > 0 && <Baris label={`Lembur (${s.jamBobot.toLocaleString("id-ID")} jam berbobot)`} nilai={rupiah(g.uangLembur)} />}
                    {g.cadResiko > 0 && <Baris label="Cadangan risiko" nilai={rupiah(g.cadResiko)} />}
                    {g.thr > 0 && <Baris label="THR" nilai={rupiah(g.thr)} />}
                    {g.tunjLain > 0 && <Baris label="Tunjangan lain" nilai={rupiah(g.tunjLain)} />}
                    <Baris label="Jumlah pendapatan" nilai={rupiah(g.gajiKotor)} tegas />
                </dl></Kartu>

                <JudulBagian>Potongan</JudulBagian>
                <Kartu className="px-5"><dl className="divide-y divide-garis">
                    <Baris label="BPJS JHT" nilai={rupiah(g.jht)} />
                    {g.jp > 0 && <Baris label="Jaminan Pensiun" nilai={rupiah(g.jp)} />}
                    <Baris label="BPJS Kesehatan" nilai={rupiah(g.kes)} />
                    <Baris label={`PPh 21 (TER ${g.kategoriTer} ${g.tarifTer.toLocaleString("id-ID")}%)`} nilai={rupiah(g.pph21)} />
                    {g.potKoperasi > 0 && <Baris label="Potongan koperasi" nilai={rupiah(g.potKoperasi)} />}
                    {g.potLain > 0 && <Baris label={`Lain-lain${s.ketPotLain ? ` (${s.ketPotLain})` : ""}`} nilai={rupiah(g.potLain)} />}
                    <Baris label="Jumlah potongan" nilai={rupiah(g.totalPotongan)} tegas />
                </dl></Kartu>
                {(s.bank || s.noRek) && <p className="mt-2 text-xs text-redup">Ditransfer ke {[s.bank, s.noRek].filter(Boolean).join(" ")}{s.atasNamaRek ? ` a.n. ${s.atasNamaRek}` : ""}.</p>}
            </>}

            <JudulBagian>Kehadiran</JudulBagian>
            {Object.keys(hadir).length === 0 ? <p className="text-sm text-redup">Kehadiran periode ini belum diisi admin.</p> : (
                <div className="grid grid-cols-3 gap-2">
                    {URUT_HADIR.filter((kd) => hadir[kd]).map((kd) => (
                        <div key={kd} className="rounded-2xl border border-garis bg-permukaan px-3 py-3">
                            <p className={`angka text-2xl font-bold leading-none ${kd === "ABS" || kd === "UNP" ? "text-keluar" : ""}`}>{hadir[kd]}</p>
                            <p className="mt-1 text-xs text-redup">{KODE_HADIR[kd].replace(/ \(.\)$/, "")}</p>
                        </div>
                    ))}
                </div>
            )}

            <JudulBagian>Lembur</JudulBagian>
            {lembur.length === 0 ? <p className="pb-4 text-sm text-redup">Tidak ada lembur pada periode ini.</p> : (
                <Kartu className="mb-4">
                    <ul className="divide-y divide-garis">
                        {lembur.map((l) => (
                            <li key={l.tanggal} className="flex items-center gap-3 px-5 py-3">
                                <div className="min-w-0 flex-1">
                                    <p className="font-medium">{tanggalPanjang(l.tanggal)}</p>
                                    <p className="truncate text-xs text-redup">{l.mulai}–{l.selesai} · hari {l.jenis_hari}{l.keterangan ? ` · ${l.keterangan}` : ""}</p>
                                </div>
                                <div className="text-right">
                                    <p className="angka font-semibold">{l.jam.toLocaleString("id-ID")} jam</p>
                                    <p className="text-xs text-redup">bobot {l.jam_bobot.toLocaleString("id-ID")}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </Kartu>
            )}
        </main>
    )
}
