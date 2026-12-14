"use server"

import { revalidatePath } from "next/cache"
import {
    batalkanSurvei, GalatSurvei, kembalikanSurvei, simpanJenisBerkas, terimaSurvei, tugaskanSurvei,
} from "@kopkar/backend/src/karyawan/survei.ts"
import { kabarSurvei, kabarSurveiPengajuan } from "@kopkar/backend/src/karyawan/push.ts"
import type { Db } from "@kopkar/backend/src/db.ts"
import { MENU, type AksiIzin } from "@/config/akses"
import { catatAksi } from "@/lib/aktivitas"
import { modeUji, pool, tx } from "@/lib/db"
import { GalatSesi, operatorAktif, wajibAksi } from "@/lib/operator"
import type { HasilSimpan } from "@/app/actions/master"

// Penugasan Survei (admin). Aturan di backend/src/karyawan/survei.ts; di sini izin, form, dan catatan aktivitas.

/** kabar: push ke HP surveyor setelah tersimpan (tidak dalam mode uji). */
async function jalankan(aksi: AksiIzin, fn: (db: Db, opr: string) => Promise<string>, kabar?: () => Promise<void>): Promise<Exclude<HasilSimpan, null>> {
    try {
        const o = await operatorAktif([MENU.penugasanSurvei])
        wajibAksi(o, [MENU.penugasanSurvei], aksi)
        const pesan = await tx((db) => fn(db, o.nama))
        await catatAksi(MENU.penugasanSurvei, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath("/dashboard/kepegawaian/survei", "layout")
        await kabar?.()
        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof GalatSurvei) && !(e instanceof GalatSesi)) console.error("penugasan survei gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal menyimpan" }
    }
}

export async function tugaskanSurveiAction(f: FormData) {
    return jalankan("tambah", (db, opr) => tugaskanSurvei(db, {
        pengajuanId: Number(f.get("pengajuan_id")), karyawanId: Number(f.get("karyawan_id")),
        batasWaktu: String(f.get("batas_waktu") ?? "") || null, catatan: String(f.get("catatan") ?? ""),
        berkas: f.getAll("berkas").map((v) => ({ id: Number(v), wajib: f.get(`wajib_${v}`) === "on" })),
    }, opr), () => kabarSurveiPengajuan(pool, Number(f.get("pengajuan_id"))))
}

/** Tambah/ubah master jenis berkas survei (DaftarEdit). */
export async function simpanJenisBerkasAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    const id = Number(f.get("id") || 0)
    return jalankan(id ? "ubah" : "tambah", (db) => simpanJenisBerkas(db, {
        id: id || undefined, nama: String(f.get("nama") ?? ""), tipe: String(f.get("tipe") ?? ""), wajib: f.get("wajib_bawaan") === "on",
        urut: String(f.get("urut") ?? "0"), aktif: f.get("aktif") === "on",
    }))
}

export async function terimaSurveiAction(id: number, nilai: string, catatan: string) {
    return jalankan("ubah", (db, opr) => terimaSurvei(db, id, nilai, catatan, opr))
}

export async function kembalikanSurveiAction(id: number, catatan: string) {
    return jalankan("ubah", (db, opr) => kembalikanSurvei(db, id, catatan, opr), () => kabarSurvei(pool, id))
}

export async function batalkanSurveiAction(id: number) {
    return jalankan("hapus", (db, opr) => batalkanSurvei(db, id, opr))
}
