import { NextResponse } from "next/server"
import { bacaDokumenAgunan, DokumenSalah } from "@kopkar/backend/src/anggota/dokumen-agunan.ts"
import { MENU } from "@/config/akses"
import { pool } from "@/lib/db"
import { GalatSesi, operatorAktif } from "@/lib/operator"

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
    try {
        await operatorAktif([MENU.pengajuan])
        const { id } = await context.params
        const dokId = Number(id)
        if (!Number.isInteger(dokId) || dokId <= 0) {
            return NextResponse.json({ error: "ID dokumen tidak valid" }, { status: 400 })
        }
        const { rows: [dok] } = await pool.query<{ nama_file: string; path_disk: string }>(
            "SELECT nama_file, path_disk FROM pinjaman_dokumen WHERE id = $1",
            [dokId],
        )
        if (!dok) return NextResponse.json({ error: "Dokumen tidak ditemukan" }, { status: 404 })

        const { buffer, mime } = await bacaDokumenAgunan(dok.path_disk)
        const unduh = new URL(req.url).searchParams.get("download") === "1"
        const disp = unduh ? "attachment" : "inline"
        const namaAman = dok.nama_file.replace(/["\\]/g, "_")
        return new NextResponse(new Uint8Array(buffer), {
            status: 200,
            headers: {
                "Content-Type": mime,
                "Content-Disposition": `${disp}; filename="${namaAman}"`,
                "Cache-Control": "private, no-store",
            },
        })
    } catch (e) {
        if (e instanceof GalatSesi) return NextResponse.json({ error: e.message }, { status: 401 })
        if (e instanceof DokumenSalah) return NextResponse.json({ error: e.message }, { status: 400 })
        console.error("unduh dokumen agunan gagal:", e)
        return NextResponse.json({ error: "Gagal membaca berkas agunan" }, { status: 500 })
    }
}
