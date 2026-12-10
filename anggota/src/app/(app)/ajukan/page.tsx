import type { Metadata } from "next"
import { jenisBelumLunas, jenisKreditUntuk, pengajuanSaya } from "@kopkar/backend/src/anggota/pengajuan.ts"
import { batasPlafon } from "@kopkar/backend/src/posting/plafon.ts"
import { Kartu, Kosong } from "@/components/ui"
import { wajibAnggota } from "@/lib/anggota"
import { poolAngka } from "@/lib/db"
import { profil } from "@/lib/data"
import { hariIni, rupiah, tanggal } from "@/lib/format"
import { FormAjukan } from "./FormAjukan"

export const metadata: Metadata = { title: "Ajukan Pinjaman" }

const STATUS: Record<string, { teks: string; kelas: string }> = {
    P: { teks: "Menunggu", kelas: "bg-tunggu/15 text-tunggu" },
    Y: { teks: "Disetujui", kelas: "bg-masuk/15 text-masuk" },
    N: { teks: "Ditolak", kelas: "bg-keluar/15 text-keluar" },
}

export default async function AjukanPage() {
    const a = await wajibAnggota()
    const [jenis, daftar, data, belumLunas] = await Promise.all([
        jenisKreditUntuk(poolAngka, a.anggotaId), pengajuanSaya(poolAngka, a.anggotaId, 20), profil(a.anggotaId), jenisBelumLunas(poolAngka, a.anggotaId),
    ])
    const hari = hariIni()
    const batas = new Date(Date.parse(`${hari}T00:00:00Z`) + 365 * 86400000).toISOString().slice(0, 10)

    return (
        <main>
            <div className="px-5 pt-2">
                {jenis.length === 0
                    ? <Kartu><Kosong judul="Belum ada jenis pinjaman" isi="Saat ini belum ada jenis pinjaman yang bisa diajukan lewat aplikasi." /></Kartu>
                    : <FormAjukan hariIni={hari} batasTanggal={batas}
                        namaMenunggu={daftar.filter((x) => x.status === "P").map((x) => x.nama_kredit ?? "")}
                        produk={jenis.map((j) => ({ kode: j.kode, nama: j.nama, persenBunga: j.persenBunga, perAngsuran: j.perAngsuran,
                            anuitas: j.anuitas, pakaiAgunan: j.pakaiAgunan,
                            maksCicilan: j.maksCicilan, persenAdm: j.persenAdm, persenProvisi: j.persenProvisi,
                            kunciSisa: j.kunciSisa, belumLunas: j.kunciSisa && belumLunas.has(j.id),
                            minPlafond: Number(j.minPlafond) || 0,
                            batas: batasPlafon(j, data?.rp_grade ?? 0)?.batas ?? null, sumberBatas: batasPlafon(j, data?.rp_grade ?? 0)?.sumber ?? null }))} />}

                <h2 className="mb-1 mt-9 text-[0.9375rem] font-semibold">Pengajuan saya</h2>
                {daftar.length === 0 ? <Kartu><Kosong judul="Belum ada pengajuan" /></Kartu> : (
                    <Kartu className="divide-y divide-garis">
                        {daftar.map((p) => {
                            const s = STATUS[p.status] ?? { teks: p.status, kelas: "bg-garis text-redup" }
                            const tahap = p.tahap ?? "verifikasi"
                            const ditolak = p.status === "N" || tahap === "ditolak"
                            const tahapan = [
                                { k: "verifikasi", l: "Verifikasi" },
                                { k: "appraisal", l: "Appraisal" },
                                { k: "pengikatan", l: "APHT" },
                                { k: "siap_cair", l: "Siap Cair" },
                                { k: "cair", l: "Cair" },
                            ]
                            const idxAktif = tahapan.findIndex((t) => t.k === tahap)
                            return (
                                <div key={p.id} className="px-5 py-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="truncate text-[0.9375rem] font-medium">{p.nama_kredit ?? "Pinjaman"}</p>
                                            <p className="truncate text-xs text-redup">
                                                {tanggal(p.tgl_realisasi)} · {p.lama_angsuran} bulan{p.keterangan ? ` · ${p.keterangan}` : ""}
                                            </p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <p className="angka text-[0.9375rem] font-semibold">{rupiah(Number(p.rp_pinjaman_pokok))}</p>
                                            <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold ${s.kelas}`}>{s.teks}</span>
                                        </div>
                                    </div>
                                    {p.pakai_agunan && (
                                        <div className="mt-2.5 rounded-xl bg-utama-lembut px-3 py-2">
                                            <div className="flex items-center justify-between gap-1 text-[0.6875rem] font-medium">
                                                {ditolak ? (
                                                    <span className="font-semibold text-keluar">Pengajuan beragunan ditolak</span>
                                                ) : (
                                                    tahapan.map((t, i) => (
                                                        <span key={t.k} className={`flex-1 text-center ${i <= idxAktif ? "font-semibold text-utama" : "text-redup"}`}>
                                                            {i + 1}. {t.l}
                                                        </span>
                                                    ))
                                                )}
                                            </div>
                                            {!ditolak && (
                                                <div className="mt-1.5 grid grid-cols-5 gap-1">
                                                    {tahapan.map((t, i) => (
                                                        <span key={t.k} className={`h-1 rounded-full ${i <= idxAktif ? "bg-utama" : "bg-garis"}`} />
                                                    ))}
                                                </div>
                                            )}
                                            {p.catatan_analis && <p className="mt-1.5 text-xs text-redup">Catatan: {p.catatan_analis}</p>}
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </Kartu>
                )}
            </div>
        </main>
    )
}
