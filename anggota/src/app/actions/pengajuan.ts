"use server"

import { catatAktivitas } from "@kopkar/backend/src/aktivitas.ts"
import { revalidatePath } from "next/cache"
import { beritahuAdmin, MENU_PENGAJUAN } from "@kopkar/backend/src/anggota/notif-admin.ts"
import { DokumenSalah, DOKUMEN_WAJIB_ANGGOTA, JENIS_DOKUMEN, simpanDokumenAgunan, validasiDokumen, type JenisDokumen } from "@kopkar/backend/src/anggota/dokumen-agunan.ts"
import { ajukanPinjaman, type IsianAgunanPengajuan } from "@kopkar/backend/src/anggota/pengajuan.ts"
import { anggotaSesi } from "@/lib/anggota"
import { modeUji, pool, tx } from "@/lib/db"
import { hariIni } from "@/lib/format"

export type HasilAjukan = { ok: true; pesan: string; uji: boolean } | { ok: false; error: string } | null

// Pembatasan sederhana per akun (memori proses): mencegah kiriman beruntun dari tombol yang ditekan berkali-kali.
const terakhir = new Map<number, number>()
const JEDA_MS = 5000

export async function ajukanAction(_: HasilAjukan, f: FormData): Promise<HasilAjukan> {
    const a = await anggotaSesi()
    if (!a) return { ok: false, error: "Sesi berakhir. Silakan masuk kembali." }
    if (a.anggotaId === null) return { ok: false, error: "Akun Anda belum terdaftar sebagai anggota." }
    if (Date.now() - (terakhir.get(a.userId) ?? 0) < JEDA_MS) return { ok: false, error: "Tunggu sebentar sebelum mengirim lagi." }
    terakhir.set(a.userId, Date.now())

    const angka = (k: string) => Number(String(f.get(k) ?? "").replace(/\D/g, "") || "0")
    const desimal = (k: string) => {
        const s = String(f.get(k) ?? "").replace(",", ".").trim()
        const n = Number(s)
        return s && Number.isFinite(n) ? n : null
    }
    const pakaiAgunan = String(f.get("pakai_agunan") ?? "") === "1"

    try {
        const id = a.anggotaId
        const uji = await modeUji()

        let agunan: IsianAgunanPengajuan | undefined
        const berkas: { jenis: JenisDokumen; nama: string; isi: Uint8Array }[] = []

        if (pakaiAgunan) {
            agunan = {
                tujuan: String(f.get("tujuan") ?? ""),
                rencanaPenggunaan: String(f.get("rencana_penggunaan") ?? ""),
                penghasilanBersih: angka("penghasilan_bersih"),
                kewajibanLain: angka("kewajiban_lain"),
                jenisSertifikat: String(f.get("jenis_sertifikat") ?? ""),
                noSertifikat: String(f.get("no_sertifikat") ?? ""),
                atasNama: String(f.get("atas_nama") ?? ""),
                hubunganPemilik: String(f.get("hubungan_pemilik") ?? ""),
                shgbBerlakuSampai: String(f.get("shgb_berlaku_sampai") ?? "") || null,
                alamatAgunan: String(f.get("alamat_agunan") ?? ""),
                luasTanah: desimal("luas_tanah"),
                luasBangunan: desimal("luas_bangunan"),
                nilaiPasarEstimasi: angka("nilai_pasar_estimasi") || null,
            }

            for (const jenis of JENIS_DOKUMEN) {
                if (jenis === "apht") continue
                const file = f.get(`dok_${jenis}`)
                if (file instanceof File && file.size > 0) {
                    const isi = new Uint8Array(await file.arrayBuffer())
                    validasiDokumen(jenis, file.name, isi)
                    berkas.push({ jenis, nama: file.name, isi })
                }
            }
            const adaJenis = new Set(berkas.map((b) => b.jenis))
            const kurang = DOKUMEN_WAJIB_ANGGOTA.filter((w) => !adaJenis.has(w))
            if (kurang.length > 0) {
                return { ok: false, error: `Lengkapi dokumen wajib terlebih dahulu: ${kurang.map((k) => k.replace("_", " ").toUpperCase()).join(", ")}.` }
            }
        }

        // Hanya isian anggota yang dibaca; persen bunga dan biaya diambil dari jenis kredit di server.
        const hasil = await tx(async (db) => {
            const h = await ajukanPinjaman(db, id, {
                kodeKredit: String(f.get("jenis") ?? ""),
                lama: angka("lama"),
                besar: angka("besar"),
                tglRealisasi: String(f.get("tanggal") ?? ""),
                keterangan: String(f.get("keterangan") ?? ""),
                agunan,
            }, hariIni())
            if (!h.ok) return h
            for (const b of berkas) {
                await simpanDokumenAgunan(db, h.id, b.jenis, b.nama, b.isi, !uji)
            }
            return h
        })
        if (!hasil.ok) return hasil
        revalidatePath("/ajukan")
        await catatAktivitas(pool, { kanal: "pwa", penggunaId: a.userId, nama: a.nama, aksi: "simpan", modul: "Pengajuan Pinjaman", ket: `${uji ? "[Mode uji] " : ""}Mengajukan pinjaman` })
        if (!uji) {
            // Kabari pengurus: lonceng navbar admin + Web Push ke browser operator berizin. Gagal kirim tidak membatalkan pengajuan.
            try {
                const { rows: [j] } = await pool.query(
                    "SELECT jk.nama_kredit FROM pengajuan_pinjaman pp LEFT JOIN jenis_kredit jk ON jk.id = pp.jenis_kredit_id WHERE pp.id = $1", [hasil.id])
                await beritahuAdmin(pool, {
                    menu: MENU_PENGAJUAN, judul: "Pengajuan kredit baru", url: "/dashboard/loans/apply",
                    isi: `${a.nama} mengajukan ${j?.nama_kredit ?? "pinjaman"} Rp ${angka("besar").toLocaleString("id-ID")} untuk ${angka("lama")} bulan.`,
                })
            } catch (e) {
                console.error("kabari admin pengajuan gagal:", e)
            }
        }
        return { ok: true, uji, pesan: uji ? "Mode uji: pengajuan diperiksa tetapi tidak disimpan." : "Pengajuan terkirim. Pengurus koperasi akan memprosesnya." }
    } catch (e) {
        if (e instanceof DokumenSalah) return { ok: false, error: e.message }
        console.error("pengajuan anggota gagal:", e)
        return { ok: false, error: "Pengajuan gagal dikirim. Coba lagi beberapa saat lagi." }
    }
}
