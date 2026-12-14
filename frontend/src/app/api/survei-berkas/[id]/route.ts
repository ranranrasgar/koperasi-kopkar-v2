import { NextResponse } from "next/server"
import { bacaBerkasSurvei } from "@kopkar/backend/src/karyawan/survei.ts"
import { MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { GalatSesi, operatorAktif } from "@/lib/operator"

/** Foto/dokumen hasil survei, hanya untuk operator dengan izin Penugasan Survei. */
export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
    try {
        await operatorAktif([MENU.penugasanSurvei])
        const { id } = await context.params
        if (!/^\d+$/.test(id)) return new NextResponse("Tidak ditemukan", { status: 404 })
        const b = await bacaBerkasSurvei(pool, Number(id))
        if (!b) return new NextResponse("Tidak ditemukan", { status: 404 })
        return new NextResponse(new Uint8Array(b.isi), { headers: { "Content-Type": b.mime, "Cache-Control": "private, max-age=3600" } })
    } catch (e) {
        if (e instanceof GalatSesi) return new NextResponse(e.message, { status: 401 })
        throw e
    }
}
