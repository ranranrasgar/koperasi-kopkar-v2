"use server"

import { catatAksi } from "@/lib/aktivitas"
import { revalidatePath } from "next/cache"
import { modeUji, tx } from "@/lib/db"
import type { Db } from "@kopkar/backend/src/db.ts"
import { KUNCI_NILAI_AWAL } from "@kopkar/backend/src/anggota/akun.ts"
import { BIDANG_TEMPLAT, bersihkanTemplat, kunciTemplat } from "@kopkar/backend/src/anggota/templat-notif.ts"
import { GalatSesi, operatorAktif, wajibAksi } from "@/lib/operator"
import { jenisGambar } from "@/lib/gambar"
import { MENU, type AksiIzin } from "@/config/akses"

export type HasilSimpan = { ok: true; pesan: string } | { ok: false; error: string } | null

class Salah extends Error {}

/**
 * Semua tulis master dalam satu transaksi lewat tx(), sehingga ikut di-rollback di mode uji.
 * `jenis` "layout": segarkan layout di bawah `path` juga (identitas koperasi tampil di sidebar semua halaman).
 */
async function simpan(menu: string, path: string, aksi: AksiIzin, fn: (db: Db) => Promise<string>, jenis?: "layout"): Promise<HasilSimpan> {
    try {
        const o = await operatorAktif([menu])
        wajibAksi(o, [menu], aksi)
        const pesan = await tx(fn)
        await catatAksi(menu, pesan, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI, tidak tersimpan: ${pesan}` }
        revalidatePath(path, jenis)
        return { ok: true, pesan }
    } catch (e) {
        if (!(e instanceof Salah) && !(e instanceof GalatSesi)) console.error("simpan master gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal menyimpan" }
    }
}

const teks = (f: FormData, k: string, label: string, wajib = false, maks = 200) => {
    const v = String(f.get(k) ?? "").trim()
    if (wajib && !v) throw new Salah(`${label} wajib diisi`)
    if (v.length > maks) throw new Salah(`${label} maksimal ${maks} karakter`)
    return v
}
const angka = (f: FormData, k: string, label: string, opsi: { min?: number; maks?: number; bulat?: boolean } = {}) => {
    const s = String(f.get(k) ?? "").trim().replace(",", ".")
    const n = Number(s || "0")
    if (!Number.isFinite(n) || (opsi.bulat && !Number.isInteger(n))) throw new Salah(`${label} harus angka${opsi.bulat ? " bulat" : ""}`)
    if (opsi.min !== undefined && n < opsi.min) throw new Salah(`${label} minimal ${opsi.min}`)
    if (opsi.maks !== undefined && n > opsi.maks) throw new Salah(`${label} maksimal ${opsi.maks}`)
    return s || "0"
}
/** Akun COA dari form: id perkiraan beserta pr_id lama (kolom coa_* desktop menyimpan pr_id). */
async function akun(db: Db, f: FormData, k: string, label: string) {
    const id = Number(f.get(k))
    const { rows: [p] } = await db.query<{ id: string; pr_id: string }>("SELECT id, pr_id FROM perkiraan WHERE id = $1", [id])
    if (!p) throw new Salah(`${label} wajib dipilih`)
    return p
}

// ---------- perusahaan ----------

export async function simpanPerusahaanAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.company, "/", "ubah", async (db) => {
        const v = [
            teks(f, "nama_perusahaan", "Nama koperasi", true, 100), teks(f, "alamat_perusahaan1", "Alamat"), teks(f, "alamat_perusahaan2", "Alamat 2 / telepon"),
            teks(f, "kota_perusahaan", "Kota"), teks(f, "email", "Email"), teks(f, "http", "Website"), teks(f, "npwp", "NPWP"),
            teks(f, "siup", "SIUP"), teks(f, "tdp", "TDP"), teks(f, "nama_manager", "Nama manager"),
            angka(f, "rp_adm_bank", "Biaya adm bank", { min: 0 }), angka(f, "persen_pajak_pendapatan", "Pajak pendapatan", { min: 0, maks: 100 }),
            teks(f, "ket_nota", "Keterangan nota", false, 1000),
        ]
        const { rows: r } = await db.query(`UPDATE perusahaan SET nama_perusahaan=$1, alamat_perusahaan1=$2, alamat_perusahaan2=$3, kota_perusahaan=$4,
            email=$5, http=$6, npwp=$7, siup=$8, tdp=$9, nama_manager=$10, rp_adm_bank=$11, persen_pajak_pendapatan=$12, ket_nota=$13
            WHERE id = (SELECT MIN(id) FROM perusahaan) RETURNING id`, v)
        if (r.length === 0) throw new Salah("Data perusahaan tidak ada")
        return "Data perusahaan disimpan"
    }, "layout")
}

/**
 * Nomor WhatsApp koperasi untuk tombol "Hubungi kami" di aplikasi anggota (pengaturan_web.wa_kontak). Disimpan sebagai angka
 * berawalan 62; kosong = tombol tidak tampil.
 */
export async function simpanKontakWaAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.company, "/dashboard/settings", "ubah", async (db) => {
        const mentah = teks(f, "wa_kontak", "Nomor WhatsApp", false, 30)
        if (mentah && !/^[0-9+\s().-]+$/.test(mentah)) throw new Salah("Nomor WhatsApp hanya boleh angka")
        const nomor = mentah.replace(/\D/g, "").replace(/^0/, "62")
        if (nomor && (nomor.length < 9 || nomor.length > 15)) throw new Salah("Nomor WhatsApp tidak valid (contoh: 081234567890)")
        if (!nomor) await db.query("DELETE FROM pengaturan_web WHERE kunci = 'wa_kontak'")
        else await db.query(`INSERT INTO pengaturan_web (kunci, nilai, diubah_pada) VALUES ('wa_kontak', $1, now())
            ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai, diubah_pada = now()`, [nomor])
        return nomor ? "Nomor WhatsApp disimpan" : "Nomor WhatsApp dihapus"
    })
}

/**
 * Nilai awal simpanan pokok, wajib, dan sukarela untuk anggota baru dari pendaftaran (pengaturan_web). Admin masih bisa mengubahnya di form
 * kelengkapan saat menyetujui. Kosong = kunci dihapus, sehingga dipakai tebakan dari anggota baru bergrade sama.
 */
export async function simpanNilaiAwalAnggotaAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.company, "/dashboard/settings", "ubah", async (db) => {
        for (const [bidang, label] of [["pokok", "Simpanan pokok"], ["wajib", "Simpanan wajib"], ["sukarela", "Simpanan sukarela"]] as const) {
            const mentah = String(f.get(bidang) ?? "").trim()
            const kunci = KUNCI_NILAI_AWAL[bidang]
            if (!mentah) { await db.query("DELETE FROM pengaturan_web WHERE kunci = $1", [kunci]); continue }
            const n = angka(f, bidang, label, { min: 0, maks: 999_999_999_999 })
            await db.query(`INSERT INTO pengaturan_web (kunci, nilai, diubah_pada) VALUES ($1, $2, now())
                ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai, diubah_pada = now()`, [kunci, n])
        }
        return "Nilai awal anggota baru disimpan"
    })
}

/**
 * Teks notifikasi push (HP anggota) dan email untuk pengajuan disetujui, pengajuan ditolak, dan pinjaman dicairkan (pengaturan_web, kunci templat.*).
 * Kosong = kunci dihapus, sehingga dipakai teks bawaan. Peubah {…} yang tidak dikenal ditolak.
 */
export async function simpanTemplatNotifAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.company, "/dashboard/settings", "ubah", async (db) => {
        for (const b of BIDANG_TEMPLAT) {
            let t: string
            try { t = bersihkanTemplat(b, String(f.get(b.kunci) ?? "")) } catch (e) { throw new Salah(e instanceof Error ? e.message : "Teks tidak valid") }
            const kunci = kunciTemplat(b.kunci)
            if (!t) await db.query("DELETE FROM pengaturan_web WHERE kunci = $1", [kunci])
            else await db.query(`INSERT INTO pengaturan_web (kunci, nilai, diubah_pada) VALUES ($1, $2, now())
                ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai, diubah_pada = now()`, [kunci, t])
        }
        return "Teks notifikasi dan email disimpan"
    })
}

// ---------- grade ----------

/** Tambah atau ubah grade (tabel grade). Mengubah nama atau nominal berlaku untuk semua anggota bergrade itu (trigger database). */
export async function simpanGradeAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.gradeAnggota, "/dashboard/settings/grade", f.get("id") ? "ubah" : "tambah", async (db) => {
        const id = Number(f.get("id") || 0)
        const nama = teks(f, "nama", "Nama grade", true, 15)
        if (/\s/.test(nama)) throw new Salah("Nama grade tidak boleh memakai spasi (contoh: M06)")
        const nominal = angka(f, "nominal", "Nominal", { min: 0, maks: 999_999_999_999 })
        const { rows: dobel } = await db.query("SELECT 1 FROM grade WHERE lower(nama) = lower($1) AND id <> $2", [nama, id])
        if (dobel.length) throw new Salah(`Grade ${nama} sudah ada`)
        if (id) {
            const { rows } = await db.query("UPDATE grade SET nama = $1, nominal = $2 WHERE id = $3 RETURNING id", [nama, nominal, id])
            if (!rows.length) throw new Salah("Grade tidak ada")
            return `Grade ${nama} disimpan; anggota bergrade ini ikut diperbarui`
        }
        await db.query("INSERT INTO grade (nama, nominal) VALUES ($1, $2)", [nama, nominal])
        return `Grade ${nama} ditambahkan`
    })
}

/** Hapus grade yang belum dipakai anggota mana pun. */
export async function hapusGradeAction(id: number): Promise<HasilSimpan> {
    return simpan(MENU.gradeAnggota, "/dashboard/settings/grade", "hapus", async (db) => {
        const { rows: [g] } = await db.query<{ nama: string; n: string }>(
            "SELECT g.nama, (SELECT count(*) FROM anggota a WHERE a.grade_id = g.id) n FROM grade g WHERE g.id = $1", [id])
        if (!g) throw new Salah("Grade tidak ada")
        if (Number(g.n) > 0) throw new Salah(`Grade ${g.nama} masih dipakai ${g.n} anggota; tidak bisa dihapus`)
        await db.query("DELETE FROM grade WHERE id = $1", [id])
        return `Grade ${g.nama} dihapus`
    })
}

/**
 * Terapkan tabel grade ke anggota: anggota yang namanya cocok dengan sebuah grade ditautkan (grade_id), dan nominal grade mereka (rp_grade)
 * disamakan dengan tabel. Mengubah plafon pinjaman anggota yang nilainya berbeda, jadi hanya dijalankan atas permintaan admin.
 */
export async function terapkanGradeAction(): Promise<HasilSimpan> {
    return simpan(MENU.gradeAnggota, "/dashboard/settings/grade", "ubah", async (db) => {
        const tautan = await db.query("UPDATE anggota a SET grade_id = g.id FROM grade g WHERE a.grade_id IS NULL AND a.grade = g.nama")
        const sama = await db.query("UPDATE anggota a SET rp_grade = g.nominal FROM grade g WHERE a.grade_id = g.id AND a.rp_grade <> g.nominal")
        return `${tautan.rowCount ?? 0} anggota ditautkan ke grade, ${sama.rowCount ?? 0} nominal grade anggota disamakan dengan tabel`
    })
}

const MAKS_LOGO = 500 * 1024

/** Unggah logo koperasi ke perusahaan.logo, atau hapus (aksi=hapus) supaya web memakai logo bawaan. */
export async function simpanLogoAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.company, "/", "ubah", async (db) => {
        let isi: Buffer | null = null
        if (f.get("aksi") !== "hapus") {
            const file = f.get("logo")
            if (!(file instanceof File) || file.size === 0) throw new Salah("Pilih file logo dulu")
            if (file.size > MAKS_LOGO) throw new Salah("Ukuran logo maksimal 500 KB")
            isi = Buffer.from(await file.arrayBuffer())
            if (!jenisGambar(isi)) throw new Salah("Logo harus berupa gambar PNG, JPG, WebP, atau GIF")
        }
        const { rows: r } = await db.query("UPDATE perusahaan SET logo = $1 WHERE id = (SELECT MIN(id) FROM perusahaan) RETURNING id", [isi])
        if (r.length === 0) throw new Salah("Data perusahaan tidak ada")
        return isi ? "Logo disimpan" : "Logo dihapus, aplikasi memakai logo bawaan"
    }, "layout")
}

// ---------- jenis simpanan ----------

export async function simpanJenisSimpananAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.jenisSimpanan, "/dashboard/settings/jenis-simpanan", "ubah", async (db) => {
        const id = Number(f.get("id"))
        const coa = await akun(db, f, "coa_id", "Akun simpanan")
        const minCair = angka(f, "min_pencairan", "Minimal pencairan", { min: 0, maks: 1_000_000_000_000 })
        const maksCair = angka(f, "maks_pencairan", "Maksimal pencairan", { min: 0, maks: 1_000_000_000_000 })
        if (Number(maksCair) > 0 && Number(minCair) > Number(maksCair)) {
            throw new Salah("Minimal pencairan tidak boleh lebih besar dari Maksimal pencairan")
        }
        const { rows: r } = await db.query(`UPDATE jenis_simpanan SET nama_simpanan=$1, persen_laba=$2, up_persen=$3, endapan=$4, coa_id=$5, coa_simpanan=$6,
            min_pencairan=$7, maks_pencairan=$8
            WHERE id=$9 RETURNING kode_simpanan`,
            [teks(f, "nama_simpanan", "Nama simpanan", true, 50), angka(f, "persen_laba", "Persen laba", { min: 0, maks: 100 }),
             angka(f, "up_persen", "Kenaikan (%)", { min: 0, maks: 100 }), f.get("endapan") ? 1 : 0, coa.id, coa.pr_id, minCair, maksCair, id])
        if (r.length === 0) throw new Salah("Jenis simpanan tidak ada")
        return "Jenis simpanan disimpan"
    })
}

// ---------- jenis pinjaman ----------

/** Akun COA dari kode perkiraan (pilihan AkunBox): id perkiraan beserta pr_id lama (kolom coa_* desktop menyimpan pr_id). */
async function akunKode(db: Db, f: FormData, k: string, label: string) {
    const { rows: [p] } = await db.query<{ id: string; pr_id: string }>("SELECT id, pr_id FROM perkiraan WHERE kode_perkiraan = $1", [String(f.get(k) ?? "")])
    if (!p) throw new Salah(`${label} wajib dipilih`)
    return p
}

/**
 * Simpan jenis pinjaman (jenis_kredit) dengan semua isian layar desktop "Jenis Pinjaman (Credit)": grup, jenis, kode, nama, maks. lama cicilan,
 * tanggal jatuh tempo, jasa dan per, biaya provisi/adm/denda (kotak centang + persen; tidak dicentang = 0), empat akun COA, dan Pengaturan Umum
 * (UM jika melebihi grade, kunci jika melebihi grade, staff, kunci jika belum lunas, hitung SHU, tidak untuk mobile), ditambah Maksimal Plafond.
 */
export async function simpanJenisPinjamanAction(_: HasilSimpan, f: FormData): Promise<HasilSimpan> {
    return simpan(MENU.jenisPinjaman, "/dashboard/settings/jenis-pinjaman", f.get("id") ? "ubah" : "tambah", async (db) => {
        const id = Number(f.get("id") || 0)
        const grup = teks(f, "group_pinjaman", "Grup", true)
        if (!["KOPERASI", "BANK / PIHAK LAIN", "KPR"].includes(grup)) throw new Salah("Grup tidak dikenal")
        const bungaPer = teks(f, "bunga_per", "Bunga per", true)
        if (!["PER ANGSURAN", "PER LAMA ANGSURAN", "ANUITAS"].includes(bungaPer)) throw new Salah("Bunga per tidak dikenal")
        const jenis = teks(f, "jenis_pinjaman", "Jenis", true)
        if (!["Pinjaman Uang", "Pinjaman Barang"].includes(jenis)) throw new Salah("Jenis tidak dikenal")
        // Berurutan: satu koneksi transaksi tidak bisa menjalankan query paralel.
        const k = await akunKode(db, f, "coa_kredit", "COA Kredit"), j = await akunKode(db, f, "coa_jasa", "COA Jasa")
        const a = await akunKode(db, f, "coa_adm", "COA Adm"), p = await akunKode(db, f, "coa_provisi", "COA Provisi")
        const cek = (n: string) => f.get(n) === "on"
        // Biaya: kotak tidak dicentang berarti tidak dipungut, jadi persennya disimpan 0 (mesin posting memakai persen).
        const adm = cek("pakai_adm"), provisi = cek("pakai_provisi"), denda = cek("pakai_denda")
        const persen = (n: string, label: string, aktif: boolean) => (aktif ? angka(f, n, label, { min: 0, maks: 100 }) : "0")
        const maksPlafond = angka(f, "maks_plafond", "Maksimal plafond", { min: 0, maks: 1_000_000_000_000 })
        const minPlafond = angka(f, "min_plafond", "Minimal plafond", { min: 0, maks: 1_000_000_000_000 })
        if (Number(maksPlafond) > 0 && Number(minPlafond) > Number(maksPlafond)) {
            throw new Salah("Minimal plafond tidak boleh lebih besar dari Maksimal plafond")
        }
        const v = [teks(f, "nama_kredit", "Nama kredit", true, 50), grup, jenis, bungaPer,
            angka(f, "bunga_kredit", "Jasa pinjaman (%)", { min: 0, maks: 100 }), persen("persen_adm", "Biaya adm (%)", adm), persen("persen_provisi", "Biaya provisi (%)", provisi),
            angka(f, "mak_cicilan", "Maks. lama cicilan", { min: 0, bulat: true }), angka(f, "jatuh_tempo", "Tgl. jatuh tempo", { min: 1, maks: 31, bulat: true }),
            cek("hide"), k.id, k.pr_id, j.id, j.pr_id, a.id, a.pr_id, p.id, p.pr_id,
            adm ? 1 : 0, denda ? 1 : 0, persen("persen_denda", "Denda (%)", denda), cek("pakai_um") ? 1 : 0, cek("kunci_jika_melebihi_grade") ? 1 : 0,
            cek("kunci_hanya_untuk_staff") ? 1 : 0, cek("kunci_jika_sisa") ? 1 : 0, cek("hitung_shu") ? 1 : 0, maksPlafond, minPlafond, cek("pakai_agunan")]
        if (id) {
            const { rows: r } = await db.query(`UPDATE jenis_kredit SET nama_kredit=$1, group_pinjaman=$2, jenis_pinjaman=$3, bunga_per=$4, bunga_kredit=$5,
                persen_adm=$6, persen_provisi=$7, mak_cicilan=$8, jatuh_tempo=$9, hide=$10, coa_kredit_id=$11, coa_kredit=$12, coa_jasa_id=$13,
                coa_jasa=$14, coa_adm_id=$15, coa_adm=$16, coa_provisi_id=$17, coa_provisi=$18, pakai_adm=$19, pakai_denda=$20, persen_denda=$21,
                pakai_um=$22, kunci_jika_melebihi_grade=$23, kunci_hanya_untuk_staff=$24, kunci_jika_sisa=$25, hitung_shu=$26, maks_plafond=$27, min_plafond=$28, pakai_agunan=$29
                WHERE id=$30 RETURNING kode_kredit`, [...v, id])
            if (r.length === 0) throw new Salah("Jenis pinjaman tidak ada")
            return "Jenis pinjaman disimpan"
        }
        const kode = teks(f, "kode_kredit", "Kode kredit", true, 10).toUpperCase()
        if (!/^[A-Z0-9]{2,10}$/.test(kode)) throw new Salah("Kode kredit: 2-10 huruf/angka, mis. C37")
        const { rows: [ada] } = await db.query("SELECT 1 FROM jenis_kredit WHERE kode_kredit = $1", [kode])
        if (ada) throw new Salah(`Kode ${kode} sudah dipakai`)
        await db.query(`INSERT INTO jenis_kredit (nama_kredit, group_pinjaman, jenis_pinjaman, bunga_per, bunga_kredit, persen_adm, persen_provisi,
            mak_cicilan, jatuh_tempo, hide, coa_kredit_id, coa_kredit, coa_jasa_id, coa_jasa, coa_adm_id, coa_adm, coa_provisi_id, coa_provisi,
            pakai_adm, pakai_denda, persen_denda, pakai_um, kunci_jika_melebihi_grade, kunci_hanya_untuk_staff, kunci_jika_sisa, hitung_shu, maks_plafond, min_plafond,
            pakai_agunan, kode_kredit, type_angsuran) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,'BULANAN')`, [...v, kode])
        return `Jenis pinjaman ${kode} ditambahkan`
    })
}

/** Hapus jenis pinjaman yang belum pernah dipakai (pinjaman tunai, KPR, atau pengajuan); yang sudah dipakai cukup disembunyikan (Tidak untuk mobile). */
export async function hapusJenisPinjamanAction(id: number): Promise<HasilSimpan> {
    return simpan(MENU.jenisPinjaman, "/dashboard/settings/jenis-pinjaman", "hapus", async (db) => {
        const { rows: [pakai] } = await db.query<{ n: string }>(
            `SELECT (SELECT COUNT(*) FROM pinjaman_tunai WHERE jenis_kredit_id = $1) + (SELECT COUNT(*) FROM kpr WHERE jenis_kredit_id = $1)
                  + (SELECT COUNT(*) FROM pengajuan_pinjaman WHERE jenis_kredit_id = $1) AS n`, [id])
        if (Number(pakai.n) > 0) throw new Salah(`Jenis ini sudah dipakai ${pakai.n} transaksi/pengajuan, jadi tidak bisa dihapus. Centang "Tidak untuk mobile" untuk menyembunyikannya.`)
        const { rows: r } = await db.query("DELETE FROM jenis_kredit WHERE id = $1 RETURNING kode_kredit", [id])
        if (r.length === 0) throw new Salah("Jenis pinjaman tidak ada")
        return `Jenis pinjaman ${r[0].kode_kredit} dihapus`
    })
}
