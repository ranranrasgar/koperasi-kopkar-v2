"use server"

import { revalidatePath } from "next/cache"
import { ajukanCuti, batalkanCutiKaryawan, GalatCuti, MAKS_LAMPIRAN_CUTI } from "@kopkar/backend/src/karyawan/cuti.ts"
import { cobaLagi, pesanTunggu } from "@/lib/batas"
import { modeUji, tx } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"

// Cuti/izin dari aplikasi karyawan. karyawanId dari sesi; ikut mode uji. Jangan redirect() di sini (lihat aksi.ts).

export type HasilCuti = { ok: true; pesan: string } | { ok: false; error: string }

async function jalankan(fn: (karyawanId: number) => Parameters<typeof tx>[0]): Promise<HasilCuti> {
    const k = await karyawanSesi()
    if (!k || k.wajibGantiPassword) return { ok: false, error: "Sesi berakhir. Silakan masuk lagi." }
    try {
        const pesan = await tx(fn(k.id)) as string
        revalidatePath("/kry/cuti")
        return { ok: true, pesan: (await modeUji()) ? `MODE UJI, tidak tersimpan: ${pesan}` : pesan }
    } catch (e) {
        if (e instanceof GalatCuti) return { ok: false, error: e.message }
        console.error("cuti karyawan gagal:", e)
        return { ok: false, error: "Gagal menyimpan. Coba lagi." }
    }
}

export async function ajukanCutiAction(f: FormData): Promise<HasilCuti> {
    const k = await karyawanSesi()
    const tunggu = k ? cobaLagi(`kry-cuti:${k.id}`, 10, 15 * 60_000) : null
    if (tunggu) return { ok: false, error: pesanTunggu(tunggu) }
    const berkas = f.get("lampiran")
    if (berkas instanceof File && berkas.size > MAKS_LAMPIRAN_CUTI) return { ok: false, error: "Lampiran terlalu besar (maksimal 3 MB)" }
    const lampiran = berkas instanceof File && berkas.size > 0 ? new Uint8Array(await berkas.arrayBuffer()) : null
    return jalankan((karyawanId) => (db) => ajukanCuti(db, karyawanId, {
        jenis: String(f.get("jenis") ?? ""), dari: String(f.get("dari") ?? ""), sampai: String(f.get("sampai") ?? ""), alasan: String(f.get("alasan") ?? ""), lampiran,
    }))
}

export async function batalkanCutiAction(id: number): Promise<HasilCuti> {
    return jalankan((karyawanId) => (db) => batalkanCutiKaryawan(db, karyawanId, id))
}
