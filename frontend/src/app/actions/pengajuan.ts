"use server"

import { catatAksi } from "@/lib/aktivitas"
import { revalidatePath } from "next/cache"
import { kirimNotifikasi, MAKS_ISI, MAKS_JUDUL } from "@kopkar/backend/src/anggota/push.ts"
import { daftarDokumenPengajuan, type DokumenPinjaman } from "@kopkar/backend/src/anggota/dokumen-agunan.ts"
import { bacaTemplat, isiTemplat } from "@kopkar/backend/src/anggota/templat-notif.ts"
import { modeUji, pool, tx } from "@/lib/db"
import { GalatSesi, operatorAktif, wajibAksi } from "@/lib/operator"
import { MENU } from "@/config/akses"
import { batasPlafon, type BatasPlafon } from "@kopkar/backend/src/posting/plafon.ts"
import { estimasiAngsuran, type Estimasi } from "@kopkar/backend/src/anggota/pengajuan-hitung.ts"
import { agunanUntukPengajuan, pengajuanUntukDitinjau, potonganBulanan, riwayatAnggota, type AgunanPengajuan, type PotonganBulanan, type RiwayatAnggota } from "@/lib/queries/pinjaman-riwayat"

export type HasilPengajuan = { ok: true; pesan: string } | { ok: false; error: string }

/**
 * Setujui (Y) atau tolak (N) pengajuan yang masih menunggu (P). Pencairan dilakukan terpisah di form pencairan.
 * Lewat tx() supaya ikut di-rollback di mode uji.
 */
export async function putuskanPengajuanAction(id: number, setuju: boolean): Promise<HasilPengajuan> {
    try {
        const o = await operatorAktif([MENU.pengajuan])
        wajibAksi(o, [MENU.pengajuan], "ubah")
        const r = await tx(async (db) => {
            const rows = (await db.query<{ kd_anggota: string; anggota_id: number | null; rp_pinjaman_pokok: string; lama_angsuran: number; jenis_kredit_id: string | null }>(
                // Tolak juga membatalkan persetujuan yang belum dicairkan, supaya kunci "belum lunas" anggota terbuka lagi.
                "UPDATE pengajuan_pinjaman SET status = $1, menunggu_cair = $3 WHERE id = $2 AND (status = 'P' OR (status = 'Y' AND menunggu_cair AND NOT $3)) RETURNING kd_anggota, anggota_id, rp_pinjaman_pokok, lama_angsuran, jenis_kredit_id", [setuju ? "Y" : "N", id, setuju])).rows
            if (rows.length > 0 && !setuju) {
                await db.query("UPDATE pinjaman_agunan SET tahap = 'ditolak', diubah_pada = now() WHERE pengajuan_id = $1", [id])
            }
            return rows
        })
        if (r.length === 0) return { ok: false, error: "Pengajuan tidak ada atau sudah diputuskan" }
        const pesan = `Pengajuan ${r[0].kd_anggota} ${setuju ? "disetujui" : "ditolak"}`
        await catatAksi(MENU.pengajuan, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath("/dashboard/loans/apply")
        // Kabari anggota di PWA (riwayat + Web Push). Gagal kirim tidak membatalkan keputusan yang sudah tersimpan.
        if (r[0].anggota_id) {
            const rp = Number(r[0].rp_pinjaman_pokok).toLocaleString("id-ID")
            const { rows: [jk] } = await pool.query("SELECT nama_kredit FROM jenis_kredit WHERE id = $1", [r[0].jenis_kredit_id])
            const { rows: [ag] } = await pool.query("SELECT nama FROM anggota WHERE id = $1", [r[0].anggota_id])
            // Judul dan isi (notifikasi push di HP dan email) bisa diatur pengurus di Pengaturan Perusahaan.
            const t = await bacaTemplat(pool)
            const kunci = setuju ? "pengajuan_disetujui" : "pengajuan_ditolak"
            const nilai = { nama: String(ag?.nama ?? "").trim(), jenis: jk?.nama_kredit ?? "pinjaman", pokok: `Rp ${rp}`, lama: String(r[0].lama_angsuran) }
            await kirimNotifikasi(pool, Number(r[0].anggota_id), {
                judul: isiTemplat(t[`${kunci}.judul`], nilai).slice(0, MAKS_JUDUL),
                isi: isiTemplat(t[`${kunci}.isi`], nilai).slice(0, MAKS_ISI),
                url: "/ajukan",
                jenisEmail: "status_pengajuan",
            }).catch((e) => console.error("kirim notifikasi pengajuan gagal:", e))
        }
        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof GalatSesi)) console.error("putuskan pengajuan gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal" }
    }
}

export type TinjauanPengajuan = {
    ok: true; pengajuan: NonNullable<Awaited<ReturnType<typeof pengajuanUntukDitinjau>>>; riwayat: RiwayatAnggota; batas: BatasPlafon | null
    potongan: PotonganBulanan; estimasi: Estimasi | null; agunan: AgunanPengajuan | null; dokumen: DokumenPinjaman[]
} | { ok: false; error: string }

/** Identitas dan riwayat pinjaman anggota sebuah pengajuan, untuk ditinjau pengurus sebelum menyetujui. Hanya membaca. */
export async function tinjauPengajuanAction(id: number): Promise<TinjauanPengajuan> {
    try {
        await operatorAktif([MENU.pengajuan])
        const pengajuan = await pengajuanUntukDitinjau(id)
        if (!pengajuan) return { ok: false, error: "Pengajuan tidak ada" }
        const riwayat = await riwayatAnggota(pengajuan.kode_agt)
        if (!riwayat) return { ok: false, error: "Anggota pengajuan tidak ditemukan" }
        const batas = batasPlafon({ kunciGrade: pengajuan.kunci_grade, maksPlafond: pengajuan.maks_plafond }, riwayat.anggota.rp_grade)
        const estimasi = estimasiAngsuran({
            persenBunga: String(pengajuan.persen_bunga),
            perAngsuran: pengajuan.per_angsuran,
            anuitas: pengajuan.anuitas,
            persenAdm: String(pengajuan.persen_adm),
            persenProvisi: String(pengajuan.persen_provisi),
        }, Math.round(pengajuan.rp_pinjaman_pokok), pengajuan.lama_angsuran)
        const [potongan, agunan, dokumen] = await Promise.all([
            potonganBulanan(pengajuan.anggota_id),
            agunanUntukPengajuan(id),
            daftarDokumenPengajuan(pool, id),
        ])
        return { ok: true, pengajuan, riwayat, batas, potongan, estimasi, agunan, dokumen }
    } catch (e) {
        if (!(e instanceof GalatSesi)) console.error("tinjau pengajuan gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal" }
    }
}

export interface SimpanAgunanInput {
    pengajuanId: number
    penghasilanBersih: number
    kewajibanLain: number
    jenisSertifikat: string
    noSertifikat: string
    atasNama: string
    hubunganPemilik: string
    shgbBerlakuSampai: string | null
    alamatAgunan: string
    luasTanah: number | null
    luasBangunan: number | null
    nilaiPasar: number | null
    penilai: string | null
    tglPenilaian: string | null
    tahap: string
    catatanAnalis: string | null
    kirimNotif?: boolean
}

const TAHAP_LABEL: Record<string, string> = {
    verifikasi: "Verifikasi Berkas",
    appraisal: "Appraisal Agunan",
    pengikatan: "Pengikatan APHT & Notaris",
    siap_cair: "Siap Dicairkan",
    ditolak: "Ditolak",
}

/** Simpan hasil verifikasi DSR, appraisal LTV 60%, dan perubahan tahap pengajuan beragunan. */
export async function simpanAgunanPengajuanAction(input: SimpanAgunanInput): Promise<HasilPengajuan> {
    try {
        const o = await operatorAktif([MENU.pengajuan])
        wajibAksi(o, [MENU.pengajuan], "ubah")

        if (!["verifikasi", "appraisal", "pengikatan", "siap_cair", "ditolak"].includes(input.tahap)) {
            return { ok: false, error: "Tahap agunan tidak dikenal" }
        }
        if (!Number.isFinite(input.penghasilanBersih) || input.penghasilanBersih <= 0) {
            return { ok: false, error: "Penghasilan bersih terverifikasi harus lebih dari 0" }
        }
        if (!Number.isFinite(input.kewajibanLain) || input.kewajibanLain < 0) {
            return { ok: false, error: "Kewajiban luar tidak boleh negatif" }
        }
        if (!["SHM", "SHGB"].includes(input.jenisSertifikat)) {
            return { ok: false, error: "Jenis sertifikat harus SHM atau SHGB" }
        }
        if (!input.noSertifikat.trim() || !input.atasNama.trim() || !input.alamatAgunan.trim()) {
            return { ok: false, error: "Nomor sertifikat, atas nama, dan alamat agunan wajib diisi" }
        }

        const pengajuan = await pengajuanUntukDitinjau(input.pengajuanId)
        if (!pengajuan) return { ok: false, error: "Pengajuan tidak ada" }

        const estimasi = estimasiAngsuran({
            persenBunga: String(pengajuan.persen_bunga),
            perAngsuran: pengajuan.per_angsuran,
            anuitas: pengajuan.anuitas,
            persenAdm: String(pengajuan.persen_adm),
            persenProvisi: String(pengajuan.persen_provisi),
        }, Math.round(pengajuan.rp_pinjaman_pokok), pengajuan.lama_angsuran)
        const potongan = await potonganBulanan(pengajuan.anggota_id)
        const angsuranKoperasiAktif = potongan.angsuran.reduce((s, a) => s + a.jumlah, 0)
        const angsuranBaru = estimasi?.berikutnya ?? 0
        const dsrPersen = Number((((angsuranKoperasiAktif + input.kewajibanLain + angsuranBaru) / input.penghasilanBersih) * 100).toFixed(2))
        const nilaiMaksLtv = input.nilaiPasar && input.nilaiPasar > 0 ? Math.round(input.nilaiPasar * 0.6) : null

        await tx(async (db) => {
            await db.query(
                `UPDATE pinjaman_agunan
                    SET penghasilan_bersih = $2,
                        kewajiban_lain = $3,
                        dsr_persen = $4,
                        jenis_sertifikat = $5,
                        no_sertifikat = $6,
                        atas_nama = $7,
                        hubungan_pemilik = $8,
                        shgb_berlaku_sampai = $9,
                        alamat_agunan = $10,
                        luas_tanah = $11,
                        luas_bangunan = $12,
                        nilai_pasar = $13,
                        nilai_maks_ltv = $14,
                        penilai = $15,
                        tgl_penilaian = $16,
                        tahap = $17,
                        catatan_analis = $18,
                        diubah_pada = now()
                  WHERE pengajuan_id = $1`,
                [
                    input.pengajuanId,
                    input.penghasilanBersih,
                    input.kewajibanLain,
                    dsrPersen,
                    input.jenisSertifikat,
                    input.noSertifikat.trim(),
                    input.atasNama.trim(),
                    input.hubunganPemilik === "pasangan" ? "pasangan" : "anggota",
                    input.jenisSertifikat === "SHGB" ? (input.shgbBerlakuSampai || null) : null,
                    input.alamatAgunan.trim(),
                    input.luasTanah,
                    input.luasBangunan,
                    input.nilaiPasar,
                    nilaiMaksLtv,
                    input.penilai?.trim() || o.nama,
                    input.tglPenilaian || null,
                    input.tahap,
                    input.catatanAnalis?.trim() || null,
                ],
            )
            if (input.tahap === "ditolak") {
                await db.query(
                    "UPDATE pengajuan_pinjaman SET status = 'N', menunggu_cair = false WHERE id = $1 AND (status = 'P' OR (status = 'Y' AND menunggu_cair))",
                    [input.pengajuanId],
                )
            }
        })

        const pesan = `Analisa agunan ${pengajuan.kode_agt}: ${TAHAP_LABEL[input.tahap] ?? input.tahap} (DSR ${dsrPersen}%)`
        await catatAksi(MENU.pengajuan, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath("/dashboard/loans/apply")

        if (input.kirimNotif && pengajuan.anggota_id) {
            const labelTahap = TAHAP_LABEL[input.tahap] ?? input.tahap
            const isiNotif = `Pengajuan ${pengajuan.nama_kredit ?? "Pinjaman Beragunan"} Anda kini berada pada tahap: ${labelTahap}.${input.catatanAnalis?.trim() ? ` Catatan: ${input.catatanAnalis.trim()}` : ""}`
            await kirimNotifikasi(pool, pengajuan.anggota_id, {
                judul: `Progres Pinjaman: ${labelTahap}`.slice(0, MAKS_JUDUL),
                isi: isiNotif.slice(0, MAKS_ISI),
                url: "/ajukan",
                jenisEmail: "status_pengajuan",
            }).catch((e) => console.error("kirim notifikasi tahap agunan gagal:", e))
        }

        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof GalatSesi)) console.error("simpan agunan pengajuan gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal menyimpan analisa agunan" }
    }
}
