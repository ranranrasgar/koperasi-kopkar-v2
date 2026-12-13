"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ATURAN_URUT, SUMBER_PINJAMAN } from "@kopkar/backend/src/kupon-umum.ts"
import type { Syarat } from "@kopkar/backend/src/kupon.ts"
import { simpanProgramAction } from "@/app/actions/kupon"
import type { Hasil } from "@/app/actions/transaksi"
import { PilihGambar } from "@/components/notifikasi/PilihGambar"
import { Field, HasilTransaksi, SubmitButton, useAksiForm } from "@/components/transaksi/common"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

export interface IsianProgramAwal {
    id: number; nama: string; hadiah: string; tglDari: string; tglSampai: string; tglKedaluwarsa: string
    syarat: Syarat; aturanUrut: string; gambar: string | null
}

/** Form program kupon (tambah / ubah draf). opsiStatus = status_staff anggota yang ada. */
export function FormProgram({ awal, opsiStatus, onSelesai }: { awal: IsianProgramAwal | null; opsiStatus: string[]; onSelesai: (h?: Hasil) => void }) {
    const router = useRouter()
    const { hasil, onSubmit, pending } = useAksiForm(async (p: Hasil, f: FormData) => {
        const h = await simpanProgramAction(p, f)
        if (h?.ok) { router.refresh(); onSelesai(h) }
        return h
    })
    const [staffPilih, setStaffPilih] = useState(!!awal?.syarat.statusStaff)
    return (
        <form onSubmit={onSubmit} className="space-y-3">
            {awal && <input type="hidden" name="id" value={awal.id} />}
            <Field label="Nama program" htmlFor="kp-nama">
                <Input id="kp-nama" name="nama" maxLength={100} required defaultValue={awal?.nama ?? ""} placeholder="Kupon Sembako Akhir Tahun" />
            </Field>
            <Field label="Hadiah" htmlFor="kp-hadiah" hint="Tampil di kupon anggota.">
                <Textarea id="kp-hadiah" name="hadiah" rows={2} maxLength={500} required defaultValue={awal?.hadiah ?? ""} placeholder="Paket sembako: beras 5 kg, minyak 2 L, gula 1 kg" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Pinjaman cair dari" htmlFor="kp-dari"><Input id="kp-dari" type="date" name="tglDari" required defaultValue={awal?.tglDari} /></Field>
                <Field label="sampai" htmlFor="kp-sampai"><Input id="kp-sampai" type="date" name="tglSampai" required defaultValue={awal?.tglSampai} /></Field>
                <Field label="Kupon berlaku sampai" htmlFor="kp-exp"><Input id="kp-exp" type="date" name="tglKedaluwarsa" required defaultValue={awal?.tglKedaluwarsa} /></Field>
            </div>
            <fieldset className="space-y-2 rounded-md border p-3 text-sm">
                <legend className="px-1 font-semibold">Syarat tambahan (opsional)</legend>
                <p className="text-muted-foreground">Sumber pinjaman (kosong = semua):</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {SUMBER_PINJAMAN.map((s) => (
                        <label key={s} className="flex items-center gap-2">
                            <input type="checkbox" name="sumber" value={s} defaultChecked={awal?.syarat.sumber.includes(s)} /> {s}
                        </label>
                    ))}
                </div>
                <Field label="Plafon minimal per pinjaman (Rp, kosong = tanpa batas)" htmlFor="kp-plafon">
                    <Input id="kp-plafon" name="plafonMin" inputMode="numeric" defaultValue={awal?.syarat.plafonMin ?? ""} placeholder="0" />
                </Field>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                    <label className="flex items-center gap-2"><input type="radio" name="staffMode" value="semua" checked={!staffPilih} onChange={() => setStaffPilih(false)} /> Semua status anggota</label>
                    <label className="flex items-center gap-2"><input type="radio" name="staffMode" value="pilih" checked={staffPilih} onChange={() => setStaffPilih(true)} /> Hanya status:</label>
                    {staffPilih && opsiStatus.map((s) => (
                        <label key={s} className="flex items-center gap-2">
                            <input type="checkbox" name="statusStaff" value={s} defaultChecked={awal?.syarat.statusStaff?.includes(s)} /> {s}
                        </label>
                    ))}
                </div>
            </fieldset>
            <Field label="Pembagian ke sesi berdasarkan urutan" htmlFor="kp-urut">
                <select id="kp-urut" name="aturanUrut" defaultValue={awal?.aturanUrut ?? "nama"} className="h-9 w-full rounded-md border bg-background px-3 text-sm">
                    {Object.entries(ATURAN_URUT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
            </Field>
            <Field label="Gambar (opsional)" hint="Tampil di kupon anggota; dikecilkan otomatis.">
                <PilihGambar gambarAda={awal?.gambar} />
            </Field>
            <HasilTransaksi hasil={hasil} />
            <div className="flex gap-2">
                <SubmitButton pending={pending}>{awal ? "Simpan" : "Buat program"}</SubmitButton>
                <button type="button" onClick={() => onSelesai()} className="h-9 rounded-md px-4 text-sm text-muted-foreground hover:bg-muted">Batal</button>
            </div>
        </form>
    )
}
