"use server"

import { revalidatePath } from "next/cache"
import { batalkanCutiAdmin, GalatCuti, setujuiCuti, tolakCuti } from "@kopkar/backend/src/karyawan/cuti.ts"
import type { Db } from "@kopkar/backend/src/db.ts"
import { MENU } from "@/config/akses"
import { catatAksi } from "@/lib/aktivitas"
import { modeUji, tx } from "@/lib/db"
import { GalatSesi, operatorAktif, wajibAksi } from "@/lib/operator"

// Cuti Karyawan (admin): putuskan pengajuan cuti/izin dari aplikasi karyawan. Aturan di backend/src/karyawan/cuti.ts.

async function jalankan(fn: (db: Db, opr: string) => Promise<string>): Promise<{ ok: true; pesan: string } | { ok: false; error: string }> {
    try {
        const o = await operatorAktif([MENU.cutiKaryawan])
        wajibAksi(o, [MENU.cutiKaryawan], "ubah")
        const pesan = await tx((db) => fn(db, o.nama))
        await catatAksi(MENU.cutiKaryawan, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath("/dashboard/kepegawaian/cuti")
        revalidatePath("/dashboard/attendance")
        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof GalatCuti) && !(e instanceof GalatSesi)) console.error("cuti karyawan gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal menyimpan" }
    }
}

export async function setujuiCutiAction(id: number) {
    return jalankan((db, opr) => setujuiCuti(db, id, opr))
}
export async function tolakCutiAction(id: number, alasan: string) {
    return jalankan((db, opr) => tolakCuti(db, id, alasan, opr))
}
export async function batalkanCutiAction(id: number) {
    return jalankan((db, opr) => batalkanCutiAdmin(db, id, opr))
}
