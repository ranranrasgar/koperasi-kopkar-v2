import { NextResponse } from "next/server"
import { MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { GalatSesi, operatorAktif } from "@/lib/operator"

/** Foto selfie absen karyawan (masuk/pulang), hanya untuk operator dengan izin Absensi Karyawan. */
export async function GET(_: Request, context: { params: Promise<{ id: string; jenis: string }> }) {
    try {
        await operatorAktif([MENU.absensi])
        const { id, jenis } = await context.params
        if (!/^\d+$/.test(id) || (jenis !== "masuk" && jenis !== "pulang")) return new NextResponse("Tidak ditemukan", { status: 404 })
        const f = (await pool.query<{ isi: Buffer; mime: string }>("SELECT isi, mime FROM absensi_karyawan_foto WHERE absensi_id = $1 AND jenis = $2", [id, jenis])).rows[0]
        if (!f) return new NextResponse("Foto sudah dihapus atau tidak ada", { status: 404 })
        return new NextResponse(new Uint8Array(f.isi), { headers: { "Content-Type": f.mime, "Cache-Control": "private, no-store" } })
    } catch (e) {
        if (e instanceof GalatSesi) return new NextResponse(e.message, { status: 401 })
        throw e
    }
}
