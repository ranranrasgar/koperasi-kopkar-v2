"use client"

import { useCallback, useState, useTransition } from "react"
import { CheckCheck, Pencil, Trash2 } from "lucide-react"
import { hapusAbsenAction, hapusAbsenKaryawanAction, tinjauAbsenKaryawanAction, ubahAbsenAction, ubahAbsenKaryawanAction } from "@/app/actions/absensi"
import { useBolehAksi } from "@/components/layout/SidebarContext"
import { FormEdit, type FieldSpec } from "@/components/master/FormEdit"
import { ModalForm } from "@/components/ui/Modal"
import { MENU } from "@/config/akses"
import type { BarisAbsensi } from "@/lib/queries/absensi"
import { beriTahu, tanyaYa } from "@/components/ui/Tanya"

const fields: FieldSpec[] = [
    { name: "id", label: "", hidden: true },
    { name: "masuk", label: "Jam masuk", type: "time", required: true },
    { name: "pulang", label: "Jam pulang", type: "time", hint: "Kosongkan bila belum pulang." },
]

/**
 * Koreksi dan hapus satu baris absensi, sesuai izin ubah/hapus menu Absensi. `karyawan`: baris absensi aplikasi karyawan,
 * dengan tombol Tinjau untuk absen bertanda yang belum ditinjau.
 */
export function AksiAbsen({ item, karyawan, perluTinjau }: { item: Pick<BarisAbsensi, "id" | "nama" | "tanggal" | "masuk" | "pulang">; karyawan?: boolean; perluTinjau?: boolean }) {
    const boleh = useBolehAksi()
    const [ubah, setUbah] = useState(false)
    const [sibuk, mulai] = useTransition()
    const selesai = useCallback(() => { setTimeout(() => setUbah(false), 800) }, [])
    const hapus = async () => {
        if (!(await tanyaYa(`Hapus absensi ${item.nama} tanggal ${item.tanggal}?`))) return
        mulai(async () => {
            const r = await (karyawan ? hapusAbsenKaryawanAction : hapusAbsenAction)(Number(item.id))
            if (r && !r.ok) void beriTahu(r.error, { ok: false })
        })
    }
    const tinjau = () => mulai(async () => {
        const r = await tinjauAbsenKaryawanAction(Number(item.id))
        void beriTahu(r.ok ? r.pesan : r.error, { ok: r.ok })
    })
    return (
        <>
            {perluTinjau && boleh([MENU.absensi], "ubah") && <button type="button" title="Tandai sudah ditinjau" onClick={tinjau} disabled={sibuk}
                className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40"><CheckCheck className="h-4 w-4" /> Tinjau</button>}
            {boleh([MENU.absensi], "ubah") && <button type="button" title="Ubah absensi" aria-label={`Ubah absensi ${item.nama}`} onClick={() => setUbah(true)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted"><Pencil className="h-4 w-4" /></button>}
            {boleh([MENU.absensi], "hapus") && <button type="button" title="Hapus absensi" aria-label={`Hapus absensi ${item.nama}`} onClick={hapus} disabled={sibuk}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-red-600 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>}
            <ModalForm open={ubah} onOpenChange={setUbah} judul={`Ubah Absensi: ${item.nama}`} keterangan={`Tanggal ${item.tanggal}`}>
                {ubah && <FormEdit fields={fields} nilai={{ id: item.id, masuk: item.masuk, pulang: item.pulang }} aksi={karyawan ? ubahAbsenKaryawanAction : ubahAbsenAction} onSelesai={selesai} />}
            </ModalForm>
        </>
    )
}
