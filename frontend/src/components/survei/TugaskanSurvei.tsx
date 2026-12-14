"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Send } from "lucide-react"
import { tugaskanSurveiAction } from "@/app/actions/survei"
import { Field, selectClass, SubmitButton } from "@/components/transaksi/common"
import { Input } from "@/components/ui/input"
import { ModalForm } from "@/components/ui/Modal"
import { beriTahu } from "@/components/ui/Tanya"
import type { JenisBerkas } from "@kopkar/backend/src/karyawan/survei.ts"

/** Tombol Tugaskan untuk satu pengajuan: pilih karyawan, batas waktu, catatan, dan berkas yang diminta (bawaan dari master). */
export function TugaskanSurvei({ pengajuanId, pemohon, surveyor, jenis }: {
    pengajuanId: string; pemohon: string; surveyor: { id: string; kode: string; nama: string }[]; jenis: JenisBerkas[]
}) {
    const router = useRouter()
    const [buka, setBuka] = useState(false)
    const [sibuk, mulai] = useTransition()
    const kirim = (f: FormData) => mulai(async () => {
        const h = await tugaskanSurveiAction(f)
        void beriTahu(h.ok ? h.pesan : h.error, { ok: h.ok })
        if (h.ok) { setBuka(false); router.refresh() }
    })
    return (
        <>
            <button type="button" onClick={() => setBuka(true)}
                className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700">
                <Send className="h-3.5 w-3.5" /> Tugaskan
            </button>
            <ModalForm open={buka} onOpenChange={setBuka} judul={`Tugaskan survei: ${pemohon}`}
                keterangan="Karyawan menerima tugas di aplikasi karyawan (menu Tugas survei).">
                <form action={kirim} className="space-y-4">
                    <input type="hidden" name="pengajuan_id" value={pengajuanId} />
                    <Field label="Karyawan (surveyor)" htmlFor="karyawan_id" hint={surveyor.length ? undefined : "Belum ada karyawan aktif dengan akun aplikasi. Buat akun di Data Karyawan."}>
                        <select id="karyawan_id" name="karyawan_id" required className={selectClass} defaultValue="">
                            <option value="" disabled>Pilih karyawan</option>
                            {surveyor.map((s) => <option key={s.id} value={s.id}>{s.kode} · {s.nama}</option>)}
                        </select>
                    </Field>
                    <Field label="Batas waktu" htmlFor="batas_waktu"><Input id="batas_waktu" name="batas_waktu" type="date" /></Field>
                    <Field label="Catatan untuk surveyor" htmlFor="catatan">
                        <textarea id="catatan" name="catatan" rows={2} maxLength={1000} className={`${selectClass} h-auto py-2`} placeholder="mis. hubungi pemohon dulu, akses lewat gang samping" />
                    </Field>
                    <fieldset className="space-y-1.5">
                        <legend className="text-xs font-semibold text-muted-foreground">Berkas yang harus diambil</legend>
                        {jenis.length === 0 && <p className="text-xs text-amber-700">Belum ada jenis berkas aktif. Tambahkan di bagian Jenis Berkas Survei.</p>}
                        {jenis.map((j) => (
                            <div key={j.id} className="flex items-center gap-3 rounded-md border px-3 py-1.5 text-sm">
                                <label className="flex flex-1 items-center gap-2">
                                    <input type="checkbox" name="berkas" value={j.id} defaultChecked /> {j.nama}
                                    <span className="text-xs text-muted-foreground">({j.tipe})</span>
                                </label>
                                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <input type="checkbox" name={`wajib_${j.id}`} defaultChecked={j.wajib_bawaan} /> wajib
                                </label>
                            </div>
                        ))}
                    </fieldset>
                    <div className="flex justify-end"><SubmitButton pending={sibuk}>Tugaskan</SubmitButton></div>
                </form>
            </ModalForm>
        </>
    )
}
