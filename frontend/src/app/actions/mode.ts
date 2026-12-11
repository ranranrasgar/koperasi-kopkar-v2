"use server"

import { catatAksi } from "@/lib/aktivitas"
import { revalidatePath } from "next/cache"
import { modeUjiTerkunci, query } from "@/lib/db"
import { GalatSesi, operatorAktif } from "@/lib/operator"
import { ubahStatusTraining } from "@/lib/training-ctl"
import { MENU } from "@/config/akses"

export type HasilMode = { ok: true; pesan: string } | { ok: false; error: string }

/**
 * Saklar mode uji/live. Sengaja tidak lewat tx(): perubahan mode harus tersimpan walaupun sedang mode uji.
 * Berlaku langsung untuk semua operator, karena tx() membaca mode di setiap transaksi.
 */
export async function aturModeAction(uji: boolean): Promise<HasilMode> {
    try {
        const o = await operatorAktif([MENU.modeAplikasi])
        if (modeUjiTerkunci !== null)
            return { ok: false, error: "Mode dikunci oleh KOPKAR_UJI_ROLLBACK di .env.local server; hapus baris itu dan jalankan ulang server untuk memakai saklar" }
        await query(`INSERT INTO pengaturan_web (kunci, nilai, diubah_oleh, diubah_pada) VALUES ('mode_uji', $1, $2, now())
            ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai, diubah_oleh = EXCLUDED.diubah_oleh, diubah_pada = now()`, [uji ? "1" : "0", o.nama])
        revalidatePath("/", "layout")
        await catatAksi("Mode Uji / Live", `Mode diubah ke ${uji ? "UJI" : "LIVE"}`, o)
        return { ok: true, pesan: uji ? "Mode UJI aktif: transaksi berikutnya dibatalkan dan tidak tersimpan" : "Mode LIVE aktif: transaksi berikutnya tersimpan permanen" }
    } catch (e) {
        if ((e as { code?: string }).code === "42P01") return { ok: false, error: "Tabel pengaturan belum dipasang; jalankan npm run pengaturan:pasang" }
        if (!(e instanceof GalatSesi)) console.error("atur mode gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal mengubah mode" }
    }
}

/** Menyalakan atau mematikan container admin-training (training.kopkarmjsmattel.com). */
export async function aturTrainingAction(nyalakan: boolean): Promise<HasilMode> {
    try {
        const o = await operatorAktif([MENU.modeAplikasi])
        const r = await ubahStatusTraining(nyalakan)
        if (!r.ok) return { ok: false, error: r.error }
        revalidatePath("/dashboard/settings/mode")
        await catatAksi("Server Training", `Container admin-training ${nyalakan ? "dinyalakan" : "dimatikan"}`, o)
        return {
            ok: true,
            pesan: nyalakan
                ? "Server training AKTIF. Dapat diakses di https://training.kopkarmjsmattel.com"
                : "Server training NONAKTIF. RAM VPS kembali lega.",
        }
    } catch (e) {
        if (!(e instanceof GalatSesi)) console.error("atur training gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal mengubah status server training" }
    }
}
