"use server"

import { revalidatePath } from "next/cache"
import { GambarSalah, simpanGambar } from "@kopkar/backend/src/anggota/gambar.ts"
import { kirimNotifikasi } from "@kopkar/backend/src/anggota/push.ts"
import {
    batalkanProgram, batalTukar, cariKupon, daftarKuponProgram, geserKupon, hapusProgram, hapusSesi, keluarkanKupon, KuponSalah,
    saringDanBagi, selesaikanProgram, simpanProgram, simpanSesi, tambahManual, targetPengingat, terbitkan, tukarKupon,
    type AturanUrut, type HasilTukar, type InfoKupon, type Peringatan, type SumberPinjaman,
} from "@kopkar/backend/src/kupon.ts"
import { MENU, type AksiIzin } from "@/config/akses"
import { catatAksi } from "@/lib/aktivitas"
import { modeUji, pool, tx } from "@/lib/db"
import { GalatSesi, operatorAktif, wajibAksi, type Operator } from "@/lib/operator"
import type { Hasil } from "./transaksi"

// Program Kupon dan Tukar Kupon. Aturan ada di backend/src/kupon.ts; di sini hanya izin, form, catatan aktivitas, dan notifikasi.
// Notifikasi dikirim setelah transaksi tersimpan dan tidak pada mode uji.

type Kabar = { pesan: string; kabar?: () => Promise<string> }

async function jalankan(menu: string, aksi: AksiIzin | null, fn: (o: Operator) => Promise<Kabar>): Promise<Hasil> {
    try {
        const o = await operatorAktif([menu])
        if (aksi) wajibAksi(o, [menu], aksi)
        const r = await fn(o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${r.pesan}` }
        revalidatePath("/dashboard/kupon", "layout")
        await catatAksi(menu, r.pesan, o)
        let tambahan = ""
        try {
            if (r.kabar) tambahan = await r.kabar()
        } catch (e) {
            console.error("notifikasi kupon gagal:", e) // data sudah tersimpan; jangan dilaporkan sebagai gagal simpan
            tambahan = "; PERHATIAN: notifikasi gagal dikirim sebagian (kirim pengingat per sesi untuk mengulang)"
        }
        return { ok: true, pesan: r.pesan + tambahan }
    } catch (e) {
        if (!(e instanceof KuponSalah) && !(e instanceof GalatSesi) && !(e instanceof GambarSalah)) console.error("kupon gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal menyimpan" }
    }
}

const idValid = (v: unknown) => {
    const n = Number(v)
    if (!Number.isInteger(n) || n <= 0) throw new KuponSalah("Data tidak valid")
    return n
}
const tglIndo = (t: string | null) =>
    t ? new Date(`${t}T00:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "-"
const jadwal = (k: InfoKupon) => `${k.lokasi ?? "-"}, ${tglIndo(k.tanggal)} pukul ${k.jamMulai ?? ""}–${k.jamSelesai ?? ""}`

type JenisKabar = "terbit" | "geser" | "batal" | "pengingat"
const TEMPLAT: Record<JenisKabar, (k: InfoKupon) => { judul: string; isi: string }> = {
    terbit: (k) => ({ judul: `Kupon: ${k.program}`, isi: `Selamat! Anda mendapat kupon "${k.program}" (${k.hadiah}). Tukar di ${jadwal(k)}. Kode: ${k.kode}` }),
    geser: (k) => ({ judul: `Jadwal kupon berubah`, isi: `Kupon "${k.program}" (${k.kode}) kini ditukar di ${jadwal(k)}.` }),
    batal: (k) => ({ judul: `Kupon dibatalkan`, isi: `Kupon "${k.program}" (${k.kode ?? "-"}) dibatalkan${k.alasan ? `: ${k.alasan}` : ""}.` }),
    pengingat: (k) => ({ judul: `Pengingat kupon`, isi: `Jangan lupa tukar kupon "${k.program}" (${k.kode}) di ${jadwal(k)}.` }),
}

const SEKALIGUS = 10

/** Kirim notifikasi kupon ke pemiliknya, satu per kupon. Mengembalikan keterangan singkat untuk pesan hasil. */
async function kabarkan(programId: number, kuponIds: number[], jenis: JenisKabar): Promise<string> {
    if (!kuponIds.length) return ""
    const ids = new Set(kuponIds)
    const daftar = (await daftarKuponProgram(pool, programId)).filter((k) => ids.has(k.id))
    let perangkat = 0, email = 0, gagal = 0
    // Paralel per kelompok kecil supaya ratusan kupon tidak berjalan satu per satu; satu kegagalan tidak menghentikan yang lain.
    for (let i = 0; i < daftar.length; i += SEKALIGUS) {
        await Promise.all(daftar.slice(i, i + SEKALIGUS).map(async (k) => {
            const t = TEMPLAT[jenis](k)
            try {
                const h = await kirimNotifikasi(pool, k.anggotaId, { judul: t.judul.slice(0, 50), isi: t.isi, url: `/kupon/${k.id}`, jenisEmail: "kupon" })
                perangkat += h.dikirim; email += h.email
            } catch (e) {
                gagal++
                console.error(`notifikasi kupon ${k.id} gagal:`, e)
            }
        }))
    }
    return `; notifikasi ke ${daftar.length - gagal} anggota (push ${perangkat} perangkat, ${email} email diantrekan)${gagal ? `; ${gagal} GAGAL, kirim pengingat untuk mengulang` : ""}`
}

// ---------- Program ----------

export async function simpanProgramAction(_: Hasil, f: FormData): Promise<Hasil> {
    const id = f.get("id") ? Number(f.get("id")) : null
    return jalankan(MENU.programKupon, id ? "ubah" : "tambah", async (o) => {
        const plafon = String(f.get("plafonMin") ?? "").replace(/\D/g, "")
        const berkas = f.get("gambar")
        const programId = await tx(async (db) => {
            let gambarId: number | null = id ? (await db.query("SELECT gambar_id FROM kupon_program WHERE id = $1", [id])).rows[0]?.gambar_id ?? null : null
            if (berkas instanceof File && berkas.size > 0) gambarId = (await simpanGambar(db, new Uint8Array(await berkas.arrayBuffer()))).id
            else if (f.get("hapusGambar") === "on") gambarId = null
            return simpanProgram(db, {
                id: id ?? undefined,
                nama: String(f.get("nama") ?? ""), hadiah: String(f.get("hadiah") ?? ""), gambarId: gambarId == null ? null : Number(gambarId),
                tglDari: String(f.get("tglDari") ?? ""), tglSampai: String(f.get("tglSampai") ?? ""), tglKedaluwarsa: String(f.get("tglKedaluwarsa") ?? ""),
                aturanUrut: String(f.get("aturanUrut") ?? "nama") as AturanUrut,
                syarat: {
                    sumber: f.getAll("sumber").map(String) as SumberPinjaman[],
                    plafonMin: plafon ? Number(plafon) : null,
                    statusStaff: f.get("staffMode") === "pilih" ? f.getAll("statusStaff").map(String) : null,
                },
            }, o.nama)
        })
        return { pesan: id ? `Program kupon disimpan` : `Program kupon dibuat (id ${programId})` }
    })
}

export async function hapusProgramAction(id: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "hapus", async () => {
        await tx((db) => hapusProgram(db, idValid(id)))
        return { pesan: "Program kupon dihapus" }
    })
}

export async function saringAction(programId: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "tambah", async () => {
        const h = await tx((db) => saringDanBagi(db, idValid(programId)))
        return { pesan: `${h.lolos} anggota mendapat kupon${h.tanpaSesi ? `; ${h.tanpaSesi} belum mendapat sesi (tambah kuota/sesi atau geser)` : ""}` }
    })
}

export async function terbitkanAction(programId: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "tambah", async (o) => {
        const pid = idValid(programId)
        const ids = await tx((db) => terbitkan(db, pid, o.nama))
        return { pesan: `${ids.length} kupon diterbitkan`, kabar: () => kabarkan(pid, ids, "terbit") }
    })
}

export async function selesaikanAction(programId: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "ubah", async () => {
        await tx((db) => selesaikanProgram(db, idValid(programId)))
        return { pesan: "Program kupon ditutup; penukaran dihentikan" }
    })
}

export async function batalkanProgramAction(programId: number, alasan: string): Promise<Hasil> {
    return jalankan(MENU.programKupon, "ubah", async () => {
        const pid = idValid(programId)
        const ids = await tx((db) => batalkanProgram(db, pid, alasan))
        return { pesan: `Program dibatalkan; ${ids.length} kupon batal`, kabar: () => kabarkan(pid, ids, "batal") }
    })
}

// ---------- Sesi ----------

export async function simpanSesiAction(_: Hasil, f: FormData): Promise<Hasil> {
    const id = f.get("id") ? Number(f.get("id")) : null
    return jalankan(MENU.programKupon, id ? "ubah" : "tambah", async () => {
        const programId = idValid(f.get("programId"))
        // Jadwal sesi yang diubah setelah terbit dikabarkan ke pemegang kupon aktifnya (anggota Android hanya tahu lewat notifikasi).
        const jadwalSesi = `SELECT s.tanggal::text || to_char(s.jam_mulai, 'HH24:MI') || to_char(s.jam_selesai, 'HH24:MI') || s.lokasi AS j, p.status
                              FROM kupon_sesi s JOIN kupon_program p ON p.id = s.program_id WHERE s.id = $1`
        const dikabarkan = await tx(async (db) => {
            const lama = id ? (await db.query(jadwalSesi, [id])).rows[0] : null
            await simpanSesi(db, programId, {
                id: id ?? undefined, nama: String(f.get("nama") ?? ""), tanggal: String(f.get("tanggal") ?? ""),
                jamMulai: String(f.get("jamMulai") ?? ""), jamSelesai: String(f.get("jamSelesai") ?? ""), lokasi: String(f.get("lokasi") ?? ""),
                warna: String(f.get("warna") ?? ""), kuota: Number(f.get("kuota")), urut: Number(f.get("urut") ?? 0),
            })
            if (!id || !lama || lama.status !== "terbit" || (await db.query(jadwalSesi, [id])).rows[0].j === lama.j) return []
            return (await targetPengingat(db, id)).map((t) => t.kuponId)
        })
        return {
            pesan: id ? "Sesi disimpan" : "Sesi ditambahkan",
            kabar: dikabarkan.length ? () => kabarkan(programId, dikabarkan, "geser") : undefined,
        }
    })
}

export async function hapusSesiAction(sesiId: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "hapus", async () => {
        await tx((db) => hapusSesi(db, idValid(sesiId)))
        return { pesan: "Sesi dihapus" }
    })
}

export async function kirimPengingatAction(sesiId: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "ubah", async () => {
        const sid = idValid(sesiId)
        const target = await targetPengingat(pool, sid)
        if (!target.length) throw new KuponSalah("Tidak ada kupon aktif di sesi ini")
        const programId = Number((await pool.query("SELECT program_id FROM kupon_sesi WHERE id = $1", [sid])).rows[0].program_id)
        return { pesan: `Pengingat untuk ${target.length} kupon`, kabar: () => kabarkan(programId, target.map((t) => t.kuponId), "pengingat") }
    })
}

// ---------- Anggota program ----------

export async function geserAction(programId: number, kuponIds: number[], sesiId: number): Promise<Hasil> {
    return jalankan(MENU.programKupon, "ubah", async () => {
        const pid = idValid(programId)
        const { g, terbit } = await tx(async (db) => ({
            g: await geserKupon(db, kuponIds.map(idValid), idValid(sesiId)),
            terbit: (await db.query("SELECT status FROM kupon_program WHERE id = $1", [pid])).rows[0]?.status === "terbit",
        }))
        return {
            pesan: `${g.dipindah.length} kupon digeser${g.melebihiKuota ? "; PERHATIAN: sesi tujuan melebihi kuota" : ""}`,
            kabar: terbit ? () => kabarkan(pid, g.dipindah, "geser") : undefined,
        }
    })
}

export async function keluarkanAction(programId: number, kuponId: number, alasan: string): Promise<Hasil> {
    return jalankan(MENU.programKupon, "ubah", async () => {
        const pid = idValid(programId), kid = idValid(kuponId)
        const status = await tx(async (db) => {
            const awal = (await db.query("SELECT status FROM kupon WHERE id = $1 AND program_id = $2", [kid, pid])).rows[0]?.status
            if (!awal) throw new KuponSalah("Kupon tidak ada di program ini")
            await keluarkanKupon(db, kid, alasan)
            return awal as string
        })
        return { pesan: status === "aktif" ? "Kupon dibatalkan" : "Anggota dikeluarkan dari program", kabar: status === "aktif" ? () => kabarkan(pid, [kid], "batal") : undefined }
    })
}

export async function tambahManualAction(programId: number, kodeAgt: string, sesiId: number, alasan: string): Promise<Hasil> {
    return jalankan(MENU.programKupon, "tambah", async () => {
        const pid = idValid(programId)
        const { id, terbit } = await tx(async (db) => {
            const a = (await db.query("SELECT id FROM anggota WHERE kode_agt = $1", [kodeAgt.trim()])).rows[0]
            if (!a) throw new KuponSalah(`Kode anggota ${kodeAgt} tidak ditemukan`)
            return {
                id: await tambahManual(db, pid, Number(a.id), idValid(sesiId), alasan),
                terbit: (await db.query("SELECT status FROM kupon_program WHERE id = $1", [pid])).rows[0].status === "terbit",
            }
        })
        return { pesan: `Anggota ${kodeAgt} ditambahkan`, kabar: terbit ? () => kabarkan(pid, [id], "terbit") : undefined }
    })
}

// ---------- Tukar ----------

export async function cariKuponAction(q: string): Promise<InfoKupon[] | { error: string }> {
    try {
        await operatorAktif([MENU.tukarKupon])
        return await cariKupon(pool, String(q ?? "").slice(0, 60))
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal mencari" }
    }
}

/** modeUji = true: penukaran dijalankan lalu dibatalkan (tidak tersimpan); layar wajib memperingatkan petugas. */
export async function tukarAction(kuponId: number, diambilOleh: string, abaikan: Peringatan[]): Promise<(HasilTukar & { modeUji?: boolean }) | { ok: false; error: string }> {
    try {
        const o = await operatorAktif([MENU.tukarKupon])
        const h = await tx((db) => tukarKupon(db, idValid(kuponId), { oleh: o.nama, diambilOleh, abaikan }))
        if (h.ok) {
            const uji = await modeUji()
            if (!uji) revalidatePath("/dashboard/kupon", "layout")
            await catatAksi(MENU.tukarKupon, `${uji ? "MODE UJI, tidak tersimpan: " : ""}Tukar kupon ${h.kupon.kode} (${h.kupon.kodeAgt})`, o)
            return { ...h, modeUji: uji }
        }
        return h
    } catch (e) {
        if (!(e instanceof KuponSalah) && !(e instanceof GalatSesi)) console.error("tukar kupon gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal menukar" }
    }
}

export async function batalTukarAction(kuponId: number, alasan: string): Promise<Hasil> {
    return jalankan(MENU.tukarKupon, "ubah", async () => {
        await tx((db) => batalTukar(db, idValid(kuponId), alasan))
        return { pesan: "Penukaran dibatalkan; kupon aktif kembali" }
    })
}
