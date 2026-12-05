import type { Metadata } from "next"
import { pengajuanSukarelaSaya, ringkasSukarelaAnggota } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"
import { Blok, Kartu, Kepala, Kosong } from "@/components/ui"
import { wajibAnggota } from "@/lib/anggota"
import { pool } from "@/lib/db"
import { rupiah, tanggal } from "@/lib/format"
import { FormCairkan } from "./FormCairkan"

export const metadata: Metadata = { title: "Pencairan Simpanan Sukarela" }

const LABEL_STATUS: Record<string, { label: string; cls: string }> = {
    menunggu: { label: "Menunggu", cls: "bg-amber-100 text-amber-800" },
    siap_cair: { label: "Diproses / Siap Cair", cls: "bg-blue-100 text-blue-800" },
    cair: { label: "Sudah Cair", cls: "bg-emerald-100 text-emerald-800" },
    ditolak: { label: "Ditolak", cls: "bg-red-100 text-red-800" },
}

export default async function CairkanSukarelaPage() {
    const a = await wajibAnggota()
    const [info, riwayat] = await Promise.all([
        ringkasSukarelaAnggota(pool, a.anggotaId),
        pengajuanSukarelaSaya(pool, a.anggotaId, 20),
    ])

    return (
        <main className="pb-10">
            <Kepala judul="Pencairan Sukarela" sub="Ajukan pencairan simpanan sukarela online" kembali="/simpanan" />
            <div className="space-y-6 px-5">
                <Blok>
                    <p className="text-sm text-redup">Saldo simpanan sukarela</p>
                    <p className="angka mt-1 text-[1.75rem] font-bold leading-tight tracking-tight">{rupiah(info.saldo)}</p>
                    {info.sedangDiajukan > 0 && (
                        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-garis pt-3 text-xs">
                            <div>
                                <dt className="text-redup">Sedang diajukan</dt>
                                <dd className="angka mt-0.5 text-sm font-semibold">{rupiah(info.sedangDiajukan)}</dd>
                            </div>
                            <div>
                                <dt className="text-redup">Saldo tersedia</dt>
                                <dd className="angka mt-0.5 text-sm font-semibold text-utama">{rupiah(info.tersedia)}</dd>
                            </div>
                        </dl>
                    )}
                </Blok>

                <FormCairkan info={info} />

                <section>
                    <h2 className="mb-2 text-[0.9375rem] font-semibold">Riwayat pengajuan</h2>
                    {riwayat.length === 0 ? (
                        <Kartu><Kosong judul="Belum ada pengajuan" isi="Pengajuan pencairan simpanan sukarela Anda akan tampil di sini." /></Kartu>
                    ) : (
                        <Kartu className="divide-y divide-garis">
                            {riwayat.map((r) => {
                                const st = LABEL_STATUS[r.status] ?? LABEL_STATUS.menunggu
                                return (
                                    <div key={r.id} className="space-y-1.5 px-4 py-3.5">
                                        <div className="flex items-start justify-between gap-3">
                                            <div>
                                                <p className="angka text-[0.9375rem] font-bold">{rupiah(r.jumlah)}</p>
                                                <p className="text-xs text-redup">{tanggal(r.dibuat_pada.slice(0, 10))}</p>
                                            </div>
                                            <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                                        </div>
                                        {r.keterangan && <p className="text-xs text-redup">{r.keterangan}</p>}
                                        {r.alasan_tolak && <p className="text-xs text-keluar">Alasan: {r.alasan_tolak}</p>}
                                        {r.no_bukti && (
                                            <p className="text-xs text-masuk">
                                                Cair {r.tgl_cair ? tanggal(r.tgl_cair) : ""} · No. {r.no_bukti}
                                            </p>
                                        )}
                                    </div>
                                )
                            })}
                        </Kartu>
                    )}
                </section>
            </div>
        </main>
    )
}
