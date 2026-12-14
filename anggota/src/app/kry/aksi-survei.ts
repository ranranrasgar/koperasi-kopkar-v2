"use server"

import { revalidatePath } from "next/cache"
import { GalatSurvei, hapusBerkasSurvei, MAKS_BERKAS_SURVEI, simpanSurvei, unggahBerkasSurvei } from "@kopkar/backend/src/karyawan/survei.ts"
import type { Db } from "@kopkar/backend/src/db.ts"
import { modeUji, tx } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"

// Server action tugas survei aplikasi karyawan. karyawanId selalu dari sesi; kepemilikan tugas diperiksa di backend.
// Mengikuti mode uji seperti absen. Jangan redirect() di sini (lihat catatan di aksi.ts).

export type HasilSurvei = { ok: true; pesan: string } | { ok: false; error: string }

async function jalankan(fn: (karyawanId: number) => (db: Db) => Promise<string>, tugasId?: number): Promise<HasilSurvei> {
    const k = await karyawanSesi()
    if (!k || k.wajibGantiPassword) return { ok: false, error: "Sesi berakhir. Silakan masuk lagi." }
    try {
        const pesan = await tx(fn(k.id))
        if (tugasId) revalidatePath(`/kry/survei/${tugasId}`)
        return { ok: true, pesan: (await modeUji()) ? `MODE UJI, tidak tersimpan: ${pesan}` : pesan }
    } catch (e) {
        if (e instanceof GalatSurvei) return { ok: false, error: e.message }
        console.error("survei karyawan gagal:", e)
        return { ok: false, error: "Gagal menyimpan. Coba lagi." }
    }
}

/** Unggah satu foto/dokumen (dikompres di HP). uuid dari HP supaya unggah ulang setelah sinyal putus tidak dobel. */
export async function unggahBerkasSurveiAction(f: FormData): Promise<HasilSurvei> {
    const berkas = f.get("berkas")
    if (!(berkas instanceof File) || berkas.size === 0) return { ok: false, error: "Pilih foto atau dokumen dulu" }
    if (berkas.size > MAKS_BERKAS_SURVEI) return { ok: false, error: "Berkas terlalu besar (maksimal 3 MB)" }
    const isi = new Uint8Array(await berkas.arrayBuffer())
    const tugasId = Number(f.get("tugas_id"))
    return jalankan((karyawanId) => (db) => unggahBerkasSurvei(db, karyawanId, {
        tugasId, jenisBerkasId: Number(f.get("jenis_berkas_id")), isi, uuid: String(f.get("uuid") ?? ""), lat: f.get("lat"), lng: f.get("lng"),
    }), tugasId)
}

export async function hapusBerkasSurveiAction(berkasId: number, tugasId: number): Promise<HasilSurvei> {
    return jalankan((karyawanId) => (db) => hapusBerkasSurvei(db, karyawanId, berkasId), tugasId)
}

/** Simpan isian (draf) atau kirim ke admin. */
export async function simpanSurveiAction(f: FormData, kirim: boolean): Promise<HasilSurvei> {
    const tugasId = Number(f.get("tugas_id"))
    return jalankan((karyawanId) => (db) => simpanSurvei(db, karyawanId, {
        tugasId, taksiran: String(f.get("taksiran") ?? ""), dasar: String(f.get("dasar") ?? ""), kondisi: String(f.get("kondisi") ?? ""),
        lat: f.get("lat"), lng: f.get("lng"),
    }, kirim), tugasId)
}
