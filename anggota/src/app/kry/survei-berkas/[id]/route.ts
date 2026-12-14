import { NextResponse } from "next/server"
import { bacaBerkasSurvei } from "@kopkar/backend/src/karyawan/survei.ts"
import { pool } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"

/** Foto/dokumen survei milik tugas karyawan yang masuk (pratinjau di HP). */
export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
    const k = await karyawanSesi()
    if (!k) return new NextResponse("Silakan masuk", { status: 401 })
    const { id } = await context.params
    const b = /^\d+$/.test(id) ? await bacaBerkasSurvei(pool, Number(id), k.id) : null
    if (!b) return new NextResponse("Tidak ditemukan", { status: 404 })
    return new NextResponse(new Uint8Array(b.isi), { headers: { "Content-Type": b.mime, "Cache-Control": "private, max-age=3600" } })
}
