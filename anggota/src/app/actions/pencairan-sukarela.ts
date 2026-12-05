"use server"

import { revalidatePath } from "next/cache"
import { catatAktivitas } from "@kopkar/backend/src/aktivitas.ts"
import { beritahuAdmin } from "@kopkar/backend/src/anggota/notif-admin.ts"
import { ajukanPencairanSukarela } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"
import { anggotaSesi } from "@/lib/anggota"
import { modeUji, pool, tx } from "@/lib/db"

export type HasilCairkanSukarela = { ok: true; pesan: string; uji: boolean } | { ok: false; error: string } | null

const MENU_PENGAJUAN_SUKARELA = "Pengajuan Pencairan Sukarela (web)"
const terakhir = new Map<number, number>()
const JEDA_MS = 5000

export async function ajukanPencairanSukarelaAction(_: HasilCairkanSukarela, f: FormData): Promise<HasilCairkanSukarela> {
    const a = await anggotaSesi()
    if (!a) return { ok: false, error: "Sesi berakhir. Silakan masuk kembali." }
    if (a.anggotaId === null) return { ok: false, error: "Akun Anda belum terdaftar sebagai anggota." }
    if (Date.now() - (terakhir.get(a.userId) ?? 0) < JEDA_MS) return { ok: false, error: "Tunggu sebentar sebelum mengirim lagi." }
    terakhir.set(a.userId, Date.now())

    const jumlah = Number(String(f.get("jumlah") ?? "").replace(/\D/g, "") || "0")
    const keterangan = String(f.get("keterangan") ?? "")
    try {
        const id = a.anggotaId
        const hasil = await tx((db) => ajukanPencairanSukarela(db, id, { jumlah, keterangan }))
        if (!hasil.ok) return hasil
        revalidatePath("/simpanan/cairkan")
        revalidatePath("/simpanan")
        const uji = await modeUji()
        await catatAktivitas(pool, {
            kanal: "pwa",
            penggunaId: a.userId,
            nama: a.nama,
            aksi: "simpan",
            modul: "Pencairan Sukarela",
            ket: `${uji ? "[Mode uji] " : ""}Mengajukan pencairan sukarela Rp ${jumlah.toLocaleString("id-ID")}`,
        })
        if (!uji) {
            try {
                await beritahuAdmin(pool, {
                    menu: MENU_PENGAJUAN_SUKARELA,
                    judul: "Pengajuan pencairan sukarela",
                    url: "/dashboard/savings/requests",
                    isi: `${a.nama} mengajukan pencairan simpanan sukarela sebesar Rp ${jumlah.toLocaleString("id-ID")}.`,
                })
            } catch (e) {
                console.error("kabari admin pencairan sukarela gagal:", e)
            }
        }
        return {
            ok: true,
            uji,
            pesan: uji
                ? "Mode uji: pengajuan diperiksa tetapi tidak disimpan."
                : "Pengajuan pencairan sukarela terkirim. Pengurus koperasi akan segera memprosesnya.",
        }
    } catch (e) {
        console.error("ajukan pencairan sukarela gagal:", e)
        return { ok: false, error: "Pengajuan gagal dikirim. Coba lagi beberapa saat lagi." }
    }
}
