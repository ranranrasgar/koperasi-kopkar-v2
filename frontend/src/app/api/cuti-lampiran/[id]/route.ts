import { NextResponse } from "next/server"
import { bacaLampiranCuti } from "@kopkar/backend/src/karyawan/cuti.ts"
import { MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { GalatSesi, operatorAktif } from "@/lib/operator"

/** Surat dokter / lampiran cuti karyawan, hanya untuk operator dengan izin Cuti Karyawan. */
export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
    try {
        await operatorAktif([MENU.cutiKaryawan])
        const { id } = await context.params
        const b = /^\d+$/.test(id) ? await bacaLampiranCuti(pool, Number(id)) : null
        if (!b) return new NextResponse("Tidak ditemukan", { status: 404 })
        return new NextResponse(new Uint8Array(b.isi), { headers: { "Content-Type": b.mime, "Cache-Control": "private, no-store" } })
    } catch (e) {
        if (e instanceof GalatSesi) return new NextResponse(e.message, { status: 401 })
        throw e
    }
}
