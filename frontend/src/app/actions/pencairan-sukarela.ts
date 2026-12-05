"use server"

import { revalidatePath } from "next/cache"
import { cairkanPencairanSukarela, putuskanPencairanSukarela } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"
import { kirimNotifikasi, MAKS_ISI, MAKS_JUDUL } from "@kopkar/backend/src/anggota/push.ts"
import { bacaTemplat, isiTemplat } from "@kopkar/backend/src/anggota/templat-notif.ts"
import { catatAksi } from "@/lib/aktivitas"
import { modeUji, pool, tx } from "@/lib/db"
import { formatTanggal } from "@/lib/format"
import { GalatSesi, operatorAktif, wajibAksi } from "@/lib/operator"
import { MENU } from "@/config/akses"

export type HasilAksiSukarela = { ok: true; pesan: string } | { ok: false; error: string }

const rp = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`

/** Setujui (menunggu -> siap_cair) atau tolak (menunggu/siap_cair -> ditolak) pengajuan pencairan sukarela + kirim notifikasi. */
export async function putuskanPencairanSukarelaAction(id: number, setuju: boolean, alasanTolak?: string): Promise<HasilAksiSukarela> {
    try {
        const o = await operatorAktif([MENU.pengajuanSukarela])
        wajibAksi(o, [MENU.pengajuanSukarela], "ubah")
        const h = await tx((db) => putuskanPencairanSukarela(db, id, { setuju, alasanTolak, opr: o.nama }))
        const pesan = `Pengajuan pencairan sukarela ${h.nama} (${rp(h.jumlah)}) ${setuju ? "disetujui (Siap Dicairkan)" : "ditolak"}`
        await catatAksi(MENU.pengajuanSukarela, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath("/dashboard/savings/requests")

        const t = await bacaTemplat(pool)
        const kunci = setuju ? "pencairan_sukarela_disetujui" : "pencairan_sukarela_ditolak"
        const nilai = {
            nama: h.nama.trim(),
            jumlah: rp(h.jumlah),
            rekening: h.rekening,
            alasan: h.alasanTolak ? `Alasan: ${h.alasanTolak}` : "Hubungi pengurus koperasi untuk keterangan.",
            tanggal: "",
            no_bukti: "",
        }
        await kirimNotifikasi(pool, h.anggotaId, {
            judul: isiTemplat(t[`${kunci}.judul`], nilai).slice(0, MAKS_JUDUL),
            isi: isiTemplat(t[`${kunci}.isi`], nilai).slice(0, MAKS_ISI),
            url: "/simpanan/cairkan",
            jenisEmail: "pencairan_sukarela",
        }).catch((e) => console.error("kirim notifikasi pencairan sukarela gagal:", e))

        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof GalatSesi)) console.error("putuskan pencairan sukarela gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal memproses pengajuan" }
    }
}

/** Tandai pengajuan siap_cair menjadi cair: otomatis posting Pengambilan Simpanan (SMPK) + Jurnal Umum + kirim push notifikasi. */
export async function cairkanPencairanSukarelaAction(
    id: number, input: { tanggal: string; kasPerkiraanId: number; deskripsi?: string },
): Promise<HasilAksiSukarela> {
    try {
        const o = await operatorAktif([MENU.pengajuanSukarela])
        wajibAksi(o, [MENU.pengajuanSukarela], "ubah")
        if (!Number.isSafeInteger(input.kasPerkiraanId) || input.kasPerkiraanId < 1) {
            return { ok: false, error: "Pilih akun kas / bank sumber transfer" }
        }
        const h = await tx((db) => cairkanPencairanSukarela(db, id, {
            tanggal: input.tanggal,
            kasPerkiraanId: input.kasPerkiraanId,
            opr: o.nama,
            deskripsi: input.deskripsi,
        }))
        const pesan = `Pencairan sukarela ${h.nama} (${rp(h.jumlah)}) dicairkan dengan bukti ${h.noBukti}`
        await catatAksi(MENU.pengajuanSukarela, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath("/dashboard/savings/requests")
        revalidatePath("/dashboard/savings")

        const t = await bacaTemplat(pool)
        const nilai = {
            nama: h.nama.trim(),
            jumlah: rp(h.jumlah),
            rekening: h.rekening,
            alasan: "",
            tanggal: formatTanggal(h.tanggal, "long"),
            no_bukti: h.noBukti,
        }
        await kirimNotifikasi(pool, h.anggotaId, {
            judul: isiTemplat(t["pencairan_sukarela_cair.judul"], nilai).slice(0, MAKS_JUDUL),
            isi: isiTemplat(t["pencairan_sukarela_cair.isi"], nilai).slice(0, MAKS_ISI),
            url: "/simpanan/cairkan",
            jenisEmail: "pencairan_sukarela",
        }).catch((e) => console.error("kirim notifikasi cair sukarela gagal:", e))

        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof GalatSesi)) console.error("cairkan pencairan sukarela gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal mencairkan pengajuan" }
    }
}
