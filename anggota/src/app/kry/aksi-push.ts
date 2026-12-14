"use server"

import { langgananValid } from "@kopkar/backend/src/anggota/push.ts"
import { hapusLanggananKaryawan, simpanLanggananKaryawan } from "@kopkar/backend/src/karyawan/push.ts"
import { pool } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"

// Langganan Web Push perangkat karyawan (dipanggil NotifikasiOtomatis dan tombol Keluar di aplikasi kry.). Tidak ikut mode uji:
// langganan perangkat bukan transaksi.

export async function aktifkanPushKaryawanAction(langganan: unknown): Promise<{ ok: boolean }> {
    const k = await karyawanSesi()
    if (!k || !langgananValid(langganan)) return { ok: false }
    await simpanLanggananKaryawan(pool, k.id, langganan)
    return { ok: true }
}

export async function matikanPushKaryawanAction(endpoint: string): Promise<{ ok: boolean }> {
    const k = await karyawanSesi()
    if (!k) return { ok: false }
    await hapusLanggananKaryawan(pool, k.id, String(endpoint))
    return { ok: true }
}
