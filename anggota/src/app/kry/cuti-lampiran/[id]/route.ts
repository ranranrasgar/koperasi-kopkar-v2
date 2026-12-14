import { NextResponse } from "next/server"
import { bacaLampiranCuti } from "@kopkar/backend/src/karyawan/cuti.ts"
import { pool } from "@/lib/db"
import { karyawanSesi } from "@/lib/karyawan"

/** Lampiran pengajuan cuti milik karyawan yang masuk. */
export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
    const k = await karyawanSesi()
    if (!k) return new NextResponse("Silakan masuk", { status: 401 })
    const { id } = await context.params
    const b = /^\d+$/.test(id) ? await bacaLampiranCuti(pool, Number(id), k.id) : null
    if (!b) return new NextResponse("Tidak ditemukan", { status: 404 })
    return new NextResponse(new Uint8Array(b.isi), { headers: { "Content-Type": b.mime, "Cache-Control": "private, no-store" } })
}
