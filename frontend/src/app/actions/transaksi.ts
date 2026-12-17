"use server"

import type { TombolCetakBukti } from "@/lib/kwitansi-tipe"
import { revalidatePath } from "next/cache"
import { setorSimpanan, ambilSimpanan } from "@kopkar/backend/src/posting/simpanan.ts"
import { hitungJadwalAnuitas } from "@kopkar/backend/src/posting/anuitas.ts"
import { hitungPelunasanDipercepat, lunasiDipercepat, ubahStatusRoya } from "@kopkar/backend/src/posting/pelunasan-dipercepat.ts"
import { cairkanPinjaman, bayarAngsuran, rencanaAngsuran } from "@kopkar/backend/src/posting/pinjaman.ts"
import { bacaQr } from "@kopkar/backend/src/anggota/qr.ts"
import { akunDetail } from "@/lib/queries/akuntansi"
import { hapusCacheAudit } from "@/lib/queries/audit"
import { batalBukti, batalPinjaman, buatJurnalSusulan, cekBatalLintasBulan, hapusAngsuranTengah, hapusPasanganBatal, hapusPermanenBukti, hapusPermanenPinjaman, hapusSemuaPasanganBatal, pratinjauHapusAngsuranTengah, pratinjauUbahTanggal, rancangJurnalSusulan, tahunTutupBukuTerakhir, ubahTanggalBukti, type PratinjauHapusAngsuranTengah, type PratinjauUbahTanggal, type RancanganJurnal } from "@kopkar/backend/src/posting/koreksi.ts"
import { hapusTitipan, postingTitipan, tambahTitipan } from "@kopkar/backend/src/posting/titipan.ts"
import { cairkanKpr, bayarAngsuranKpr } from "@kopkar/backend/src/posting/kpr.ts"
import { kirimInfoPencairan } from "@kopkar/backend/src/anggota/info-pinjaman.ts"
import { bacaJurnalUmum, hapusBarisJurnal, hapusJurnalUmum, hapusSemuaBarisKosong, nomorJurnalBerikut, postJurnalUmum, tandaiPenyesuaian, ubahJurnalUmum, type BuktiJurnal } from "@kopkar/backend/src/posting/jurnal-umum.ts"
import { bacaBankBook, hapusBankBook, simpanBankBook, type BuktiBankBook } from "@kopkar/backend/src/posting/bankbook.ts"
import { jadwal, jasaTotal, jatuhTempo, persenToMicro, rpAdm, rpProvisi, type Terms } from "@kopkar/backend/src/posting/pinjaman-calc.ts"
import { toUnits, fromUnits } from "@kopkar/backend/src/posting/money.ts"
import { formatRupiah, hariIni } from "@/lib/format"
import { modeUji, pool, query, tx } from "@/lib/db"
import { catatAksi } from "@/lib/aktivitas"
import { GalatSesi, operatorAktif, wajibAksi, wajibLogin, wajibMenu, type Operator } from "@/lib/operator"
import { MENU, MENU_ANGSUR_GRUP, MENU_CAIR_GRUP, MENU_DETAIL_PINJAMAN_GRUP, MENU_TRANSAKSI, punyaIzin, type AksiIzin } from "@/config/akses"
import { cariAnggota, cariPinjamanBerjalan, type AnggotaRingkas } from "@/lib/queries/anggota"
import { jurnalBermasalah, transaksiBankBook, type TransaksiBankBook } from "@/lib/queries/laporan"
import { riwayatAnggota, type RiwayatAnggota } from "@/lib/queries/pinjaman-riwayat"
import { kprBerjalan, pinjamanBerjalan, type KprBerjalan, type PinjamanBerjalan } from "@/lib/queries/pinjaman"

export type Hasil = { ok: true; pesan: string; rincian?: Record<string, string | number>; jadwal?: Jadwal[]; cetak?: TombolCetakBukti[] } | { ok: false; error: string } | null
export type Jadwal = { ke: number; tanggal: string; pokok: number; jasa: number; adm: number; provisi: number }

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/
const UANG = /^\d+(\.\d{1,4})?$/

class InputSalah extends Error {}

const LABEL: Record<string, string> = {
    kodeAgt: "Anggota", jenisSimpanan: "Jenis simpanan", kas: "Akun kas/bank", kodeKredit: "Jenis kredit",
    noPinjaman: "Pinjaman", tanggal: "Tanggal", jumlah: "Jumlah", pokok: "Pokok", lama: "Lama angsuran", deskripsi: "Keterangan",
}

function teks(f: FormData, k: string, wajib = true) {
    const v = String(f.get(k) ?? "").trim()
    if (wajib && !v) throw new InputSalah(`${LABEL[k] ?? k} wajib diisi`)
    return v
}
function tanggal(f: FormData, k = "tanggal") {
    const v = teks(f, k)
    if (!TANGGAL.test(v)) throw new InputSalah("Tanggal tidak valid")
    return v
}
function uang(f: FormData, k: string, label: string) {
    const v = teks(f, k).replace(/,/g, ".")
    if (!UANG.test(v) || toUnits(v) <= 0n) throw new InputSalah(`${label} harus angka lebih dari nol`)
    return v
}
function uangOpsional(f: FormData, k: string, label: string) {
    const v = teks(f, k, false).replace(/,/g, ".")
    if (!v) return undefined
    if (!UANG.test(v)) throw new InputSalah(`${label} harus angka`)
    return v
}
function bulat(f: FormData, k: string, label: string) {
    const n = Number(teks(f, k))
    if (!Number.isInteger(n) || n < 1) throw new InputSalah(`${label} harus bilangan bulat >= 1`)
    return n
}
const rp = (v: string | bigint) => Number(typeof v === "bigint" ? fromUnits(v) : v)

/**
 * Jalankan posting dalam satu transaksi; pesan galat mesin posting diteruskan ke kasir.
 * `menu`: menu desktop yang mengizinkan aksi ini (cukup salah satu); pemeriksaan per grup pinjaman di dalam fn.
 */
async function posting(menu: readonly string[], aksi: AksiIzin | null, fn: (o: Operator) => Promise<Exclude<Hasil, null>>): Promise<Hasil> {
    try {
        const o = await operatorAktif(menu)
        if (aksi) wajibAksi(o, menu, aksi)
        const res = await fn(o)
        if (res.ok) await catatAksi(menu[0], res.pesan, o)
        if (res.ok && await modeUji()) return { ...res, cetak: undefined, pesan: `MODE UJI, tidak tersimpan: ${res.pesan}` } // tidak tersimpan, jadi tidak ada bukti untuk dicetak
        revalidatePath("/dashboard", "layout")
        return res
    } catch (e) {
        if (!(e instanceof InputSalah) && !(e instanceof GalatSesi)) console.error("posting gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Transaksi gagal" }
    }
}

// ---------- pencarian dan info anggota ----------

/** `pinjaman`: hasil juga memuat pinjaman berjalan yang cocok dengan nomor pinjaman atau nomor rekening. */
export async function cariAnggotaAction(kata: string, pinjaman = false): Promise<AnggotaRingkas[]> {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, [...MENU_TRANSAKSI, MENU.kirimNotifikasi])) return []
    if (kata.trim().length < 2) return []
    if (!pinjaman) return cariAnggota(kata)
    const [lewatPinjaman, lewatAnggota] = await Promise.all([cariPinjamanBerjalan(kata), cariAnggota(kata)])
    return [...lewatPinjaman, ...lewatAnggota]
}

/** Hasil pindai QR dari HP anggota. Token QR kedaluwarsa sendiri. */
export async function bacaQrAction(teks: string): Promise<{ ok: true; anggota: AnggotaRingkas } | { ok: false; error: string }> {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, MENU_TRANSAKSI)) return { ok: false, error: "Anda tidak punya akses transaksi" }
    const q = await bacaQr(pool, teks)
    if (!q) return { ok: false, error: "QR tidak dikenal atau sudah kedaluwarsa. Minta anggota membuat QR baru." }
    if (!q.aktif) return { ok: false, error: `Anggota ${q.nama} tidak aktif` }
    const anggota: AnggotaRingkas = { kode_agt: q.kode_agt, nik: q.nik, nama: q.nama, aktif: q.aktif }
    if (q.jenis === "simpanan") anggota.jenis_simpanan = q.ref
    else if (q.jenis === "tunai" || q.jenis === "kpr") { anggota.no_pinjaman = q.ref; anggota.jenis_pinjaman = q.jenis }
    // QR bayar kantin hanya menunjuk anggotanya di form transaksi; tokennya tidak dipakai (tetap bisa untuk membayar).
    return { ok: true, anggota }
}

export interface InfoAnggota {
    saldo: { kode_simpanan: string; nama_simpanan: string; saldo: number }[]
    pinjaman: PinjamanBerjalan[]
    kpr: KprBerjalan[]
}

export async function infoAnggotaAction(kodeAgt: string): Promise<InfoAnggota> {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, MENU_TRANSAKSI)) return { saldo: [], pinjaman: [], kpr: [] }
    const [saldo, pinjaman, kpr] = await Promise.all([
        query<InfoAnggota["saldo"][number]>(
            `SELECT j.kode_simpanan, j.nama_simpanan, COALESCE(SUM(s.rp_setoran - s.rp_pengambilan), 0) AS saldo
               FROM jenis_simpanan j
               LEFT JOIN simpanan s ON s.jenis_simpanan_id = j.id AND s.anggota_id = (SELECT id FROM anggota WHERE kode_agt = $1)
              GROUP BY j.id ORDER BY j.kode_simpanan`, [kodeAgt]),
        pinjamanBerjalan(kodeAgt),
        kprBerjalan(kodeAgt),
    ])
    return { saldo, pinjaman, kpr }
}

// ---------- simpanan ----------

async function simpanan(tipe: "setor" | "ambil", f: FormData): Promise<Hasil> {
    return posting([tipe === "setor" ? MENU.setoranSimpanan : MENU.pencairanSimpanan], "tambah", async ({ nama: opr }) => {
        const input = {
            kodeAgt: teks(f, "kodeAgt"), jenisSimpanan: teks(f, "jenisSimpanan"), tanggal: tanggal(f),
            jumlah: uang(f, "jumlah", "Jumlah"), kasPerkiraanId: teks(f, "kas"), opr, deskripsi: teks(f, "deskripsi", false) || null,
        }
        const r = await tx((db) => (tipe === "setor" ? setorSimpanan : ambilSimpanan)(db, input))
        return { ok: true, pesan: `${tipe === "setor" ? "Setoran" : "Pengambilan"} tercatat dengan nomor ${r.noBukti}`,
            rincian: { "No. Bukti": r.noBukti, "Jumlah": rp(input.jumlah), "Saldo setelah transaksi": rp(r.saldoSetelah) },
            cetak: [{ label: "Cetak Kwitansi", jenis: "simpanan", no: r.noBukti }] }
    })
}

export async function setorSimpananAction(_: Hasil, f: FormData) { return simpanan("setor", f) }
export async function ambilSimpananAction(_: Hasil, f: FormData) { return simpanan("ambil", f) }

// ---------- pinjaman tunai ----------

/** Kabari anggota setelah pencairan (notifikasi + email + PDF jadwal); mengembalikan kalimat tambahan untuk pesan hasil. Tidak melempar galat. */
async function kabariAnggota(noPinjaman: string) {
    if (await modeUji()) return ""
    const h = await kirimInfoPencairan(pool, noPinjaman).catch((e) => { console.error("kirim info pencairan gagal:", e); return null })
    return h ? (h.email > 0 ? "; notifikasi dan email jadwal angsuran dikirim ke anggota" : "; notifikasi dikirim ke anggota (tanpa email: belum ada email terverifikasi)") : "; notifikasi ke anggota gagal dikirim"
}

/** Kirim ulang informasi kredit dan jadwal angsuran (notifikasi + email + PDF) ke anggota pemilik pinjaman tunai atau KPR. */
export async function kirimUlangInfoPinjamanAction(noPinjaman: string): Promise<Hasil> {
    try {
        const o = await operatorAktif()
        const [tunai] = await query<{ group_pinjaman: string | null }>(
            "SELECT jk.group_pinjaman FROM pinjaman_tunai p LEFT JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id WHERE p.no_pinjaman = $1", [noPinjaman])
        const [kpr] = tunai ? [] : await query<{ no_pinjaman: string }>("SELECT no_pinjaman FROM kpr WHERE no_pinjaman = $1", [noPinjaman])
        if (!tunai && !kpr) throw new InputSalah("Pinjaman tidak ditemukan")
        // Hak sama dengan melihat detail pinjaman: operator yang menangani pinjaman grup itu.
        const menu = tunai ? MENU_DETAIL_PINJAMAN_GRUP[tunai.group_pinjaman ?? ""] ?? [] : [MENU.cairKpr, MENU.angsurKpr, MENU.lapPinjamanKpr]
        wajibMenu(o, menu)
        if (await modeUji()) return { ok: true, pesan: "MODE UJI: informasi tidak dikirim ke anggota" }
        const h = await kirimInfoPencairan(pool, noPinjaman)
        if (!h || h.penerima === 0) return { ok: false, error: "Anggota tidak punya akun aplikasi aktif, jadi tidak ada yang bisa dikirimi" }
        return { ok: true, pesan: h.email > 0 ? "Notifikasi dan email (dengan PDF jadwal angsuran) dikirim ke anggota" : "Notifikasi dikirim ke anggota; email tidak dikirim karena belum ada email terverifikasi" }
    } catch (e) {
        if (!(e instanceof InputSalah) && !(e instanceof GalatSesi)) console.error("kirim ulang info pinjaman gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal mengirim" }
    }
}

/** Hanya superadmin atau grup admin yang boleh mengubah bunga saat pencairan; operator lain memakai bunga dari pengaturan jenis kredit. */
const bolehUbahBunga = (o: Operator) => o.superadmin || o.grup?.trim().toLowerCase() === "admin"

/** Pratinjau pencairan dengan rumus mesin posting yang sama (tanpa menulis ke database). */
export async function pratinjauPinjamanAction(p: { kodeKredit: string; tglPinjaman: string; pokok: string; lama: number; persenBunga?: string }) {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, [MENU.cairKoperasi, MENU.cairBank])) return null
    try {
        if (!UANG.test(p.pokok) || toUnits(p.pokok) <= 0n || !Number.isInteger(p.lama) || p.lama < 1 || !TANGGAL.test(p.tglPinjaman)) return null
        if (p.persenBunga && !UANG.test(p.persenBunga)) return null
        const persenBunga = bolehUbahBunga(o) ? p.persenBunga : undefined
        const [jk] = await query<{ bunga_kredit: string; bunga_per: string; persen_adm: string; persen_provisi: string; jatuh_tempo: number; mak_cicilan: number }>(
            "SELECT bunga_kredit::text, bunga_per, persen_adm::text, persen_provisi::text, jatuh_tempo, mak_cicilan FROM jenis_kredit WHERE kode_kredit = $1", [p.kodeKredit])
        if (!jk) return null
        const t: Terms = { pokok: toUnits(p.pokok), persenBunga: persenToMicro(persenBunga || jk.bunga_kredit),
            perAngsuran: jk.bunga_per.toUpperCase() === "PER ANGSURAN" || jk.bunga_per.toUpperCase() === "ANUITAS", lama: p.lama,
            persenAdm: persenToMicro(jk.persen_adm), persenProvisi: persenToMicro(jk.persen_provisi) }
        if (jk.bunga_per.toUpperCase() === "ANUITAS") {
            const j = hitungJadwalAnuitas(Number(p.pokok), Number(persenBunga || jk.bunga_kredit), p.lama)
            const baris: Jadwal[] = j.baris.map((b) => ({
                ke: b.ke,
                tanggal: jatuhTempo(p.tglPinjaman, jk.jatuh_tempo, b.ke),
                pokok: b.pokok,
                jasa: b.jasa,
                adm: 0,
                provisi: 0,
            }))
            return { jasaTotal: j.totalJasa, adm: rp(rpAdm(t)), provisi: rp(rpProvisi(t)), makCicilan: jk.mak_cicilan, jadwal: baris, anuitas: true }
        }
        const baris: Jadwal[] = jadwal(t).map((c) => ({ ke: c.ke, tanggal: jatuhTempo(p.tglPinjaman, jk.jatuh_tempo, c.ke),
            pokok: rp(c.pokok), jasa: rp(c.jasa), adm: rp(c.adm), provisi: rp(c.provisi) }))
        return { jasaTotal: rp(jasaTotal(t)), adm: rp(rpAdm(t)), provisi: rp(rpProvisi(t)), makCicilan: jk.mak_cicilan, jadwal: baris, anuitas: false }
    } catch {
        return null
    }
}

export async function cairkanPinjamanAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.cairKoperasi, MENU.cairBank], null, async (o) => {
        const opr = o.nama
        const [jk] = await query<{ group_pinjaman: string; bunga_kredit: string; bunga_per: string; persen_adm: string; pakai_agunan: boolean }>(
            "SELECT group_pinjaman, bunga_kredit::text, bunga_per, COALESCE(persen_adm, 0)::text AS persen_adm, COALESCE(pakai_agunan, false) AS pakai_agunan FROM jenis_kredit WHERE kode_kredit = $1",
            [teks(f, "kodeKredit")])
        if (!jk) throw new InputSalah("Jenis kredit tidak ada")
        // Bunga hanya bisa diubah admin/superadmin: dari operator lain, isian yang berbeda dari bunga jenis kredit ditolak (bukan diam-diam diabaikan).
        const bungaIsian = uangOpsional(f, "persenBunga", "Persen bunga")
        if (bungaIsian !== undefined && !bolehUbahBunga(o) && Number(bungaIsian) !== Number(jk.bunga_kredit)) throw new InputSalah("Bunga hanya bisa diubah oleh admin atau superadmin")
        if (!MENU_CAIR_GRUP[jk.group_pinjaman]) throw new InputSalah(`Jenis kredit grup ${jk.group_pinjaman} dicairkan lewat form KPR`)
        wajibAksi(o, [MENU_CAIR_GRUP[jk.group_pinjaman]], "tambah")

        const pengajuanIdRaw = Number(f.get("pengajuanId") || 0)
        const pengajuanId = Number.isInteger(pengajuanIdRaw) && pengajuanIdRaw > 0 ? pengajuanIdRaw : undefined
        let apht: { noApht: string; tglApht: string; notaris: string; biayaPengikatan: number; premiAsuransi: number } | undefined
        if (jk.pakai_agunan) {
            if (f.get("aphtTerikat") !== "1") throw new InputSalah("Centang konfirmasi pengikatan APHT/Notaris & Asuransi sebelum pencairan")
            const noApht = teks(f, "noApht")
            const tglApht = String(f.get("tglApht") ?? "").trim()
            if (!TANGGAL.test(tglApht)) throw new InputSalah("Tanggal APHT wajib diisi")
            const notaris = teks(f, "notaris")
            const biayaPengikatan = Number(uangOpsional(f, "biayaPengikatan", "Biaya APHT/Notaris") ?? "0")
            const premiAsuransi = Number(uangOpsional(f, "premiAsuransi", "Premi Asuransi") ?? "0")
            apht = { noApht, tglApht, notaris, biayaPengikatan, premiAsuransi }
        }

        const pokokStr = uang(f, "pokok", "Pokok pinjaman")
        const r = await tx((db) => cairkanPinjaman(db, {
            kodeAgt: teks(f, "kodeAgt"), kodeKredit: teks(f, "kodeKredit"), tglPinjaman: tanggal(f),
            pokok: pokokStr, lama: bulat(f, "lama", "Lama angsuran"), kasPerkiraanId: teks(f, "kas"), opr,
            persenBunga: bolehUbahBunga(o) ? bungaIsian : undefined, keterangan: teks(f, "keterangan", false).slice(0, 255),
            pengajuanId, apht,
        }))
        // Kabari anggota: notifikasi di aplikasi dan email berisi informasi kredit, jadwal angsuran, dan PDF-nya. Mode uji tidak menyimpan
        // apa pun, jadi tidak mengirim; kegagalan kirim tidak membatalkan pencairan yang sudah tersimpan.
        const kabar = await kabariAnggota(r.noPinjaman)
        const isAnuitas = jk.bunga_per.toUpperCase() === "ANUITAS"
        const admRp = isAnuitas ? Math.round((Number(pokokStr) * Number(jk.persen_adm)) / 100) : 0
        return { ok: true, pesan: `Pinjaman ${r.noPinjaman} dicairkan${kabar}`,
            rincian: {
                "No. Pinjaman": r.noPinjaman,
                "Total jasa": rp(r.jasaTotal),
                ...(admRp > 0 ? { "Adm (dipotong saat cair)": admRp, "Dana bersih ditransfer": Number(pokokStr) - admRp } : {}),
            },
            cetak: [{ label: "Cetak Bukti Pencairan", jenis: "pencairan", no: r.noPinjaman }, { label: "Cetak Buku Pinjaman", jenis: "buku", no: r.noPinjaman }],
            jadwal: r.jadwal.map((j) => ({ ke: j.ke, tanggal: j.tanggal, pokok: rp(j.pokok), jasa: rp(j.jasa), adm: 0, provisi: 0 })) }
    })
}

/** Angsuran berikutnya dari pinjaman tunai, dihitung dengan rumus mesin posting. */
export async function angsuranBerikutnyaAction(noPinjaman: string) {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, [MENU.angsurKoperasi, MENU.angsurBank])) return null
    return angsuranBerikutnya(noPinjaman)
}

async function angsuranBerikutnya(noPinjaman: string) {
    // Aturan yang sama dengan mesin posting: pinjaman KOPERASI (kontrak) angsuran terakhir melunasi sisa pokok + jasa kontrak.
    const r = await rencanaAngsuran(pool, noPinjaman)
    if (!r) return null
    return { ke: r.ke, lama: r.lama, pokok: rp(r.pokok), jasa: rp(r.jasa), adm: rp(r.adm), provisi: rp(r.provisi), sisa: rp(r.sisaPokok),
        sisaJasa: rp(r.sisaJasa), kontrak: r.kontrak, akhir: r.akhir }
}

export async function bayarAngsuranAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.angsurKoperasi, MENU.angsurBank], null, async (o) => {
        const opr = o.nama
        const [jk] = await query<{ group_pinjaman: string }>(
            "SELECT jk.group_pinjaman FROM pinjaman_tunai p JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id WHERE p.no_pinjaman = $1", [teks(f, "noPinjaman")])
        if (jk) wajibAksi(o, [MENU_ANGSUR_GRUP[jk.group_pinjaman] ?? MENU.angsurKoperasi], "tambah")
        const override = {
            pokok: uangOpsional(f, "pokok", "Pokok"), jasa: uangOpsional(f, "jasa", "Jasa"), adm: uangOpsional(f, "adm", "Adm"), provisi: uangOpsional(f, "provisi", "Provisi"),
        }
        // Dari form Titipan Angsuran: titipan yang belum diposting ditandai POSTING di transaksi yang sama dengan angsuran ini.
        const dariTitipan = teks(f, "titipan", false) === "1"
        const { r, titip } = await tx(async (db) => {
            const r = await bayarAngsuran(db, {
                noPinjaman: teks(f, "noPinjaman"), tanggal: tanggal(f), kasPerkiraanId: teks(f, "kas"), opr,
                override: Object.values(override).some((v) => v !== undefined) ? override : undefined, pokokManual: override.pokok !== undefined,
                dariKasir: true, alasanJasa: teks(f, "alasanJasa", false),
            })
            return { r, titip: dariTitipan ? await postingTitipan(db, teks(f, "noPinjaman")) : null }
        })
        const total = toUnits(r.pokok) + toUnits(r.jasa) + toUnits(r.adm) + toUnits(r.provisi)
        return { ok: true, pesan: `Angsuran ke-${r.ke} tercatat dengan nomor ${r.noBukti}${r.lunas ? " (LUNAS)" : ""}${titip ? `; ${titip.jumlah} titipan (${formatRupiah(Number(titip.total))}) ditandai POSTING` : ""}`,
            rincian: { "No. Bukti": r.noBukti, "Pokok": rp(r.pokok), "Jasa": rp(r.jasa), "Adm": rp(r.adm), "Provisi": rp(r.provisi),
                "Total": rp(total), "Sisa pokok": rp(r.sisaPokok), ...(jk?.group_pinjaman === "KOPERASI" && !r.lunas && toUnits(r.sisaJasa) > 0n ? { "Sisa jasa": rp(r.sisaJasa) } : {}) },
            cetak: [{ label: "Cetak Kwitansi", jenis: "angsuran", no: r.noBukti }] }
    })
}

export async function hitungPelunasanDipercepatAction(noPinjaman: string, tglLunas: string) {
    const o = await wajibLogin()
    if (!punyaIzin(o.izin, [MENU.angsurKoperasi, MENU.angsurBank])) return null
    if (!TANGGAL.test(tglLunas)) return null
    try {
        return await hitungPelunasanDipercepat(pool, noPinjaman, tglLunas)
    } catch {
        return null
    }
}

export async function lunasiDipercepatAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.angsurKoperasi, MENU.angsurBank], null, async (o) => {
        const noPinjaman = teks(f, "noPinjaman")
        const [jk] = await query<{ group_pinjaman: string }>(
            "SELECT jk.group_pinjaman FROM pinjaman_tunai p JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id WHERE p.no_pinjaman = $1",
            [noPinjaman],
        )
        if (jk) wajibAksi(o, [MENU_ANGSUR_GRUP[jk.group_pinjaman] ?? MENU.angsurKoperasi], "tambah")
        const jasaBerjalan = Number(uangOpsional(f, "jasaBerjalan", "Jasa berjalan") ?? "0")
        const biayaRoya = Number(uangOpsional(f, "biayaRoya", "Biaya roya") ?? "0")
        const r = await tx((db) => lunasiDipercepat(db, {
            noPinjaman,
            tanggal: tanggal(f),
            kasPerkiraanId: teks(f, "kas"),
            opr: o.nama,
            jasaBerjalan,
            biayaRoya,
        }))
        revalidatePath(`/dashboard/loans/${encodeURIComponent(noPinjaman)}`)
        return {
            ok: true,
            pesan: `Pelunasan dipercepat tercatat dengan nomor ${r.noBukti} (LUNAS, tanpa penalti)`,
            rincian: {
                "No. Bukti": r.noBukti,
                "Sisa Pokok": r.sisaPokok,
                "Jasa Berjalan": r.jasaBerjalan,
                "Penalti": 0,
                "Total Dibayar": r.totalBayar,
            },
            cetak: [{ label: "Cetak Kwitansi", jenis: "angsuran", no: r.noBukti }],
        }
    })
}

export async function ubahStatusRoyaAction(
    noPinjaman: string,
    pinjamanTunaiId: number,
    statusRoya: "terikat" | "proses_roya" | "selesai",
    tglRoya: string | null,
    biayaRoya: number,
): Promise<Hasil> {
    try {
        const o = await operatorAktif([MENU.angsurKoperasi, MENU.angsurBank])
        wajibAksi(o, [MENU.angsurKoperasi, MENU.angsurBank], "ubah")
        if (tglRoya && !TANGGAL.test(tglRoya)) throw new InputSalah("Tanggal roya tidak valid")
        await tx((db) => ubahStatusRoya(db, pinjamanTunaiId, statusRoya, tglRoya, biayaRoya))
        await catatAksi(MENU.angsurKoperasi, `Update status roya ${noPinjaman} -> ${statusRoya}`, o)
        if (await modeUji()) return { ok: true, pesan: `MODE UJI: status roya ${statusRoya} diperiksa` }
        revalidatePath(`/dashboard/loans/${encodeURIComponent(noPinjaman)}`)
        return { ok: true, pesan: `Status roya agunan diperbarui menjadi ${statusRoya.replace("_", " ")}` }
    } catch (e) {
        if (!(e instanceof GalatSesi) && !(e instanceof InputSalah)) console.error("ubah status roya gagal:", e)
        return { ok: false, error: e instanceof Error ? e.message : "Gagal memperbarui status roya" }
    }
}

// ---------- KPR ----------

export async function cairkanKprAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.cairKpr], "tambah", async ({ nama: opr }) => {
        const r = await tx((db) => cairkanKpr(db, {
            kodeAgt: teks(f, "kodeAgt"), kodeKredit: teks(f, "kodeKredit"), tglPinjaman: tanggal(f),
            pokok: uang(f, "pokok", "Pokok KPR"), lama: bulat(f, "lama", "Lama angsuran"), kasPerkiraanId: teks(f, "kas"), opr,
            angsuranPerBulan: uangOpsional(f, "angsuran", "Angsuran per bulan"),
        }))
        const kabar = await kabariAnggota(r.noPinjaman)
        return { ok: true, pesan: `KPR ${r.noPinjaman} dicatat${kabar}`,
            rincian: { "No. KPR": r.noPinjaman, "Angsuran per bulan": rp(r.angsuranPerBulan) } }
    })
}

export async function bayarAngsuranKprAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.angsurKpr], "tambah", async ({ nama: opr }) => {
        const r = await tx((db) => bayarAngsuranKpr(db, {
            noPinjaman: teks(f, "noPinjaman"), tanggal: tanggal(f), kasPerkiraanId: teks(f, "kas"), opr,
            jumlah: uangOpsional(f, "jumlah", "Jumlah"),
        }))
        return { ok: true, pesan: `Angsuran KPR ke-${r.ke} tercatat dengan nomor ${r.noBukti}${r.lunas ? " (LUNAS)" : ""}`,
            rincian: { "No. Bukti": r.noBukti, "Jumlah": rp(r.jumlah), "Sisa pokok": rp(r.sisaPokok) },
            cetak: [{ label: "Cetak Kwitansi", jenis: "kpr", no: r.noBukti }] }
    })
}

// ---------- jurnal umum ----------

/** Jurnal lama yang ditandai penyesuaian tetap bernomor JU/, jadi ubah dan hapus cukup salah satu izin ini. */
const MENU_JURNAL = [MENU.jurnalUmum, MENU.jurnalPenyesuaian]

export async function jurnalUmumAction(_: Hasil, f: FormData): Promise<Hasil> {
    const menu = f.get("nomorBukti") ? MENU_JURNAL : [f.get("penyesuaian") === "1" ? MENU.jurnalPenyesuaian : MENU.jurnalUmum]
    return posting(menu, f.get("nomorBukti") ? "ubah" : "tambah", async ({ nama: opr }) => {
        const akun = f.getAll("akun").map(String), debit = f.getAll("debit").map(String), kredit = f.getAll("kredit").map(String)
        const ket = f.getAll("ketBaris").map(String)
        const lines = akun.map((a, i) => {
            const d = (debit[i] || "0").replace(/,/g, "."), k = (kredit[i] || "0").replace(/,/g, ".")
            if (!UANG.test(d) || !UANG.test(k)) throw new InputSalah(`Baris ${i + 1}: nilai harus angka`)
            if (toUnits(d) > 0n && toUnits(k) > 0n) throw new InputSalah(`Baris ${i + 1}: isi debit atau kredit, bukan keduanya`)
            return { kodePerkiraan: a.trim(), debit: d, kredit: k, deskripsi: ket[i]?.trim() || undefined }
        }).filter((l) => l.kodePerkiraan && (toUnits(l.debit) > 0n || toUnits(l.kredit) > 0n))
        if (lines.length < 2) throw new InputSalah("Jurnal minimal dua baris berisi nilai")
        const nomor = teks(f, "nomorBukti", false)
        const penyesuaian = f.get("penyesuaian") === "1"
        const input = { tanggal: tanggal(f), deskripsi: teks(f, "deskripsi"), opr, lines, penyesuaian, noReff: teks(f, "noReff", false) }
        const r = await tx((db) => nomor ? ubahJurnalUmum(db, nomor, input) : postJurnalUmum(db, input))
        const total = lines.reduce((s, l) => s + toUnits(l.debit), 0n)
        return { ok: true, pesan: `Jurnal ${r.nomorBukti.startsWith("JP/") ? "penyesuaian " : ""}${r.nomorBukti} ${nomor ? "diubah" : "tercatat"} (${r.baris} baris)`,
            rincian: { "No. Bukti": r.nomorBukti, "Total debit = kredit": rp(total) } }
    })
}

/** Pratinjau nomor urut jurnal berikutnya untuk form jurnal baru; 0 bila tidak berizin. */
export async function nomorJurnalBerikutAction(penyesuaian: boolean): Promise<number> {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    return punyaIzin(o.izin, [penyesuaian ? MENU.jurnalPenyesuaian : MENU.jurnalUmum]) ? nomorJurnalBerikut(pool, penyesuaian) : 0
}

/** Tandai jurnal umum JU/ sebagai penyesuaian, atau kembalikan ke jurnal umum biasa (jurnal lama yang ternyata penyesuaian, mis. penyusutan). */
export async function tandaiPenyesuaianAction(nomorBukti: string, penyesuaian: boolean): Promise<Hasil> {
    return posting(MENU_JURNAL, "ubah", async () => {
        await tx((db) => tandaiPenyesuaian(db, nomorBukti, penyesuaian))
        return { ok: true, pesan: `Bukti ${nomorBukti} ${penyesuaian ? "ditandai sebagai jurnal penyesuaian" : "dikembalikan menjadi jurnal umum biasa"}` }
    })
}

// ---------- bank book (kas & bank) ----------

/** Simpan bukti Bank Book baru, atau ubah bukti lama bila `nomorBukti` terisi. */
export async function bankBookAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.bankBook], f.get("nomorBukti") ? "ubah" : "tambah", async ({ nama: opr }) => {
        const kode = f.getAll("lawan").map(String), debit = f.getAll("debit").map(String), kredit = f.getAll("kredit").map(String), ket = f.getAll("ketBaris").map(String)
        const lawan = kode.map((k, i) => {
            const d = (debit[i] || "0").replace(/,/g, "."), c = (kredit[i] || "0").replace(/,/g, ".")
            if (!UANG.test(d) || !UANG.test(c)) throw new InputSalah(`Baris ${i + 1}: nominal harus angka`)
            return { kodePerkiraan: k.trim(), debit: d, kredit: c, deskripsi: ket[i]?.trim() || undefined }
        })
        const nomor = teks(f, "nomorBukti", false) || undefined
        const r = await tx((db) => simpanBankBook(db, { akunBank: teks(f, "akunBank"), tanggal: tanggal(f),
            deskripsi: teks(f, "deskripsi"), lawan, opr, nomorBukti: nomor }))
        return { ok: true, pesan: `Bukti ${r.nomorBukti} ${nomor ? "diubah" : "tercatat"}`, rincian: { "No. Bukti": r.nomorBukti, "Total": rp(r.total) } }
    })
}

export async function hapusBankBookAction(nomorBukti: string): Promise<Hasil> {
    return posting([MENU.bankBook], "hapus", async () => {
        await tx((db) => hapusBankBook(db, nomorBukti))
        return { ok: true, pesan: `Bukti ${nomorBukti} dihapus` }
    })
}

/** Isi form ubah: bukti dilihat dari akun kas/bank yang sedang dibuka. */
export async function bacaBankBookAction(nomorBukti: string, akunBank: string): Promise<{ bukti: BuktiBankBook } | { error: string }> {
    try {
        await operatorAktif([MENU.bankBook])
        const b = await bacaBankBook(pool, nomorBukti, akunBank)
        return b ? { bukti: b } : { error: `Bukti ${nomorBukti} tidak ditemukan` }
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal membaca bukti" }
    }
}

/** Bukti satu akun kas/bank pada satu tanggal, untuk modal harian Bank Book. */
export async function transaksiBankBookAction(akunBank: string, tgl: string): Promise<{ items: TransaksiBankBook[] } | { error: string }> {
    try {
        await operatorAktif([MENU.bankBook])
        if (!TANGGAL.test(tgl)) throw new InputSalah("Tanggal tidak valid")
        return { items: await transaksiBankBook(akunBank, tgl) }
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal membaca transaksi" }
    }
}

// ---------- ubah, hapus, voucher bukti jurnal ----------

const MENU_BUKTI = [...MENU_JURNAL, MENU.bankBook, MENU.shu] // voucher juga untuk bukti pencairan SHU

/** Isi form ubah jurnal umum, beserta daftar akun (dimuat saat form dibuka, bukan di tiap baris daftar). */
export async function bacaJurnalAction(nomorBukti: string): Promise<{ bukti: BuktiJurnal; akun: { id: number; kode_perkiraan: string; nama_perkiraan: string }[] } | { error: string }> {
    try {
        await operatorAktif(MENU_JURNAL)
        const bukti = await bacaJurnalUmum(pool, nomorBukti)
        if (!bukti) return { error: `Bukti ${nomorBukti} tidak ditemukan` }
        return { bukti, akun: await akunDetail(bukti.baris.map((b) => b.kodePerkiraan)) }
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal membaca bukti" }
    }
}

/** Hapus bukti JU/ atau JP/ (izin Jurnal Umum / Jurnal Penyesuaian) atau BB/ (izin Bank Book) yang belum direkonsiliasi. */
export async function hapusJurnalAction(nomorBukti: string): Promise<Hasil> {
    return posting(nomorBukti.startsWith("BB/") ? [MENU.bankBook] : MENU_JURNAL, "hapus", async () => {
        await tx((db) => hapusJurnalUmum(db, nomorBukti))
        return { ok: true, pesan: `Bukti ${nomorBukti} dihapus` }
    })
}

/** Hapus satu baris jurnal. Izinnya mengikuti jenis bukti, sama dengan hapus seluruh bukti. */
export async function hapusBarisJurnalAction(nomorBukti: string, urutan: number): Promise<Hasil> {
    return posting(nomorBukti.startsWith("BB/") ? [MENU.bankBook] : MENU_JURNAL, "hapus", async () => {
        const no = await tx((db) => hapusBarisJurnal(db, urutan))
        return { ok: true, pesan: `Satu baris bukti ${no} dihapus` }
    })
}

/** Hapus semua baris kosong tanpa akun COA sejak saldo pembuka terakhir sampai `sampai`. Menyentuh bukti jurnal dan Bank Book, jadi perlu kedua izin hapus. */
export async function hapusSemuaBarisKosongAction(sampai: string): Promise<Hasil> {
    return posting(MENU_JURNAL, "hapus", async (o) => {
        wajibAksi(o, [MENU.bankBook], "hapus")
        if (!TANGGAL.test(sampai)) throw new InputSalah("Tanggal tidak valid")
        const { sejak } = await jurnalBermasalah(sampai)
        const r = await tx((db) => hapusSemuaBarisKosong(db, sejak ?? "1900-01-01", sampai))
        return { ok: true, pesan: `${r.dihapus} baris kosong dihapus${r.dilewati ? `; ${r.dilewati} baris dilewati karena buktinya terkunci` : ""}` }
    })
}

/** Data voucher: satu bukti dengan semua barisnya, untuk dicetak. */
export async function dataVoucherAction(nomorBukti: string): Promise<{ bukti: BuktiJurnal } | { error: string }> {
    try {
        await operatorAktif(MENU_BUKTI)
        const bukti = await bacaJurnalUmum(pool, nomorBukti)
        return bukti ? { bukti } : { error: `Bukti ${nomorBukti} tidak ditemukan` }
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal membaca bukti" }
    }
}

/** Profil dan riwayat pinjaman anggota untuk keputusan pencairan (sisa utang, tunggakan, keterlambatan dulu, pernah macet). */
export async function riwayatAnggotaAction(kodeAgt: string): Promise<RiwayatAnggota | null> {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, [MENU.cairKoperasi, MENU.cairBank, MENU.cairKpr, MENU.angsurKoperasi, MENU.angsurBank, MENU.angsurKpr])) return null
    return riwayatAnggota(kodeAgt)
}

// ---------- koreksi ----------

/** Batalkan satu bukti dengan pembalik bertanggal hari ini, atau hapus permanen (superadmin, tahun buku terbuka). */
export async function batalBuktiAction(noBukti: string, alasan: string, hapusPermanen = false): Promise<Hasil> {
    return posting([MENU.batalTransaksi], "hapus", async (o) => {
        if (hapusPermanen) {
            if (!o.superadmin) throw new InputSalah("Hapus permanen hanya untuk superadmin")
            await tx((db) => hapusPermanenBukti(db, { noBukti, tanggal: hariIni(), alasan, opr: o.nama, operatorId: o.id }))
            hapusCacheAudit()
            return { ok: true, pesan: `Bukti ${noBukti} dihapus permanen dan diarsipkan ke Audit Data` }
        }
        const r = await tx((db) => batalBukti(db, { noBukti, tanggal: hariIni(), alasan, opr: o.nama, operatorId: o.id }))
        hapusCacheAudit()
        return { ok: true, pesan: `Bukti ${noBukti} dibatalkan dengan pembalik ${r.noBukti}` }
    })
}

/** Batalkan satu pinjaman tunai seluruhnya (atau hapus permanen oleh superadmin di tahun buku terbuka). */
export async function batalPinjamanAction(noPinjaman: string, alasan: string, hapusPermanen = false): Promise<Hasil> {
    return posting([MENU.batalTransaksi], "hapus", async (o) => {
        if (hapusPermanen) {
            if (!o.superadmin) throw new InputSalah("Hapus permanen hanya untuk superadmin")
            const r = await tx((db) => hapusPermanenPinjaman(db, { noBukti: noPinjaman, tanggal: hariIni(), alasan, opr: o.nama, operatorId: o.id }))
            hapusCacheAudit()
            return { ok: true, pesan: `Pinjaman ${noPinjaman} dihapus permanen (${r.angsuran.length} angsuran + pencairan, diarsipkan ke Audit Data)` }
        }
        const r = await tx((db) => batalPinjaman(db, { noBukti: noPinjaman, tanggal: hariIni(), alasan, opr: o.nama, operatorId: o.id }))
        hapusCacheAudit()
        return { ok: true, pesan: `Pinjaman ${noPinjaman} dibatalkan: ${r.angsuran.length} angsuran dan pencairannya (pembalik ${r.pencairan})` }
    })
}

/** Cek peringatan lintas bulan dan apakah transaksi berada di tahun buku terbuka (boleh hapus permanen oleh superadmin). */
export async function cekBatalLintasBulanAction(noBukti: string): Promise<{ tanggalAsal: string | null; bolehHapusPermanen: boolean } | null> {
    try {
        const o = await operatorAktif([MENU.batalTransaksi])
        const [lintas, tutup, [tglRow]] = await Promise.all([
            cekBatalLintasBulan(pool, noBukti, hariIni()),
            o.superadmin ? tahunTutupBukuTerakhir(pool) : Promise.resolve(0),
            o.superadmin
                ? query<{ tgl: string }>(
                    `SELECT tgl_transaksi::text AS tgl FROM simpanan WHERE no_bukti = $1
                     UNION ALL SELECT tanggal_angsuran::text FROM pinjaman_tunai_rincian WHERE no_bukti = $1 AND no_bukti <> no_pinjaman
                     UNION ALL SELECT tgl_pinjaman::text FROM pinjaman_tunai WHERE no_pinjaman = $1
                     UNION ALL SELECT tanggal_angsuran::text FROM kpr_rincian WHERE no_bukti = $1
                     UNION ALL SELECT tgl_pinjaman::text FROM kpr WHERE no_pinjaman = $1
                     LIMIT 1`,
                    [noBukti],
                )
                : Promise.resolve([]),
        ])
        const tahunAsal = tglRow?.tgl ? Number(tglRow.tgl.slice(0, 4)) : 0
        const bolehHapusPermanen = Boolean(o.superadmin && tahunAsal > 0 && (tutup === 0 || tahunAsal > tutup))
        return { tanggalAsal: lintas?.tanggalAsal ?? null, bolehHapusPermanen }
    } catch {
        return null
    }
}

/** Bersihkan permanen pasangan transaksi yang sudah dibatalkan (bukti asal + pembalik) pada tahun buku berjalan; hanya superadmin. */
export async function hapusPasanganBatalAction(idKoreksi: number): Promise<Hasil> {
    return posting([MENU.batalTransaksi], "hapus", async (o) => {
        if (!o.superadmin) throw new InputSalah("Hapus permanen hanya untuk superadmin")
        const r = await tx((db) => hapusPasanganBatal(db, idKoreksi, o.nama, o.id))
        hapusCacheAudit()
        revalidatePath("/dashboard/settings/audit")
        revalidatePath("/dashboard/accounting/journal")
        return { ok: true, pesan: `Pasangan ${r.noBukti}${r.pembalik ? ` & ${r.pembalik}` : ""} dihapus permanen` }
    })
}

export async function hapusSemuaPasanganBatalAction(): Promise<Hasil> {
    return posting([MENU.batalTransaksi], "hapus", async (o) => {
        if (!o.superadmin) throw new InputSalah("Hapus permanen hanya untuk superadmin")
        const n = await tx((db) => hapusSemuaPasanganBatal(db, o.nama, o.id))
        hapusCacheAudit()
        revalidatePath("/dashboard/settings/audit")
        revalidatePath("/dashboard/accounting/journal")
        return { ok: true, pesan: `${n} pasangan transaksi batal tahun buku berjalan dihapus permanen` }
    })
}

export async function pratinjauUbahTanggalAction(noBukti: string): Promise<PratinjauUbahTanggal | { error: string }> {
    try {
        const o = await operatorAktif([MENU.batalTransaksi])
        if (!o.superadmin) return { error: "Ubah tanggal transaksi hanya untuk superadmin" }
        return await pratinjauUbahTanggal(pool, noBukti)
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal memeriksa bukti" }
    }
}

export async function ubahTanggalBuktiAction(noBukti: string, tanggalBaru: string, alasan: string): Promise<Hasil> {
    return posting([MENU.batalTransaksi], "hapus", async (o) => {
        if (!o.superadmin) throw new InputSalah("Ubah tanggal transaksi hanya untuk superadmin")
        const r = await tx((db) => ubahTanggalBukti(db, { noBukti, tanggalBaru, alasan, opr: o.nama, operatorId: o.id }))
        hapusCacheAudit()
        revalidatePath("/dashboard/settings/audit")
        revalidatePath("/dashboard/accounting/journal")
        revalidatePath("/dashboard/loans")
        return { ok: true, pesan: `Tanggal ${r.noBukti} diubah dari ${r.tanggalLama} menjadi ${r.tanggalBaru} (transaksi & jurnal sinkron)` }
    })
}

export async function pratinjauHapusAngsuranTengahAction(noBukti: string): Promise<PratinjauHapusAngsuranTengah | { error: string }> {
    try {
        const o = await operatorAktif([MENU.batalTransaksi])
        if (!o.superadmin) return { error: "Hapus angsuran tengah hanya untuk superadmin" }
        return await pratinjauHapusAngsuranTengah(pool, noBukti)
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal memeriksa angsuran" }
    }
}

export async function hapusAngsuranTengahAction(noBukti: string, alasan: string): Promise<Hasil> {
    return posting([MENU.batalTransaksi], "hapus", async (o) => {
        if (!o.superadmin) throw new InputSalah("Hapus angsuran tengah hanya untuk superadmin")
        const r = await tx((db) => hapusAngsuranTengah(db, { noBukti, alasan, opr: o.nama, operatorId: o.id }))
        hapusCacheAudit()
        revalidatePath("/dashboard/settings/audit")
        revalidatePath("/dashboard/accounting/journal")
        revalidatePath("/dashboard/loans")
        return { ok: true, pesan: `Angsuran ${r.noBukti} (ke-${r.angsuranKe} pada ${r.noPinjaman}) dihapus permanen; urutan cicilan setelahnya dirapikan.` }
    })
}

/** Pratinjau jurnal susulan; hanya membaca. */
export async function pratinjauSusulanAction(noBukti: string): Promise<RancanganJurnal | { error: string }> {
    try {
        wajibAksi(await operatorAktif([MENU.jurnalUmum]), [MENU.jurnalUmum], "tambah")
        return await rancangJurnalSusulan(pool, noBukti)
    } catch (e) {
        return { error: e instanceof Error ? e.message : "Gagal membaca bukti" }
    }
}

/** Tulis jurnal yang hilang dari temuan Audit Data, dengan nomor bukti dan tanggal transaksi aslinya. */
export async function jurnalSusulanAction(noBukti: string, alasan: string): Promise<Hasil> {
    return posting([MENU.jurnalUmum], "tambah", async (o) => {
        const r = await tx((db) => buatJurnalSusulan(db, { noBukti, alasan, opr: o.nama, operatorId: o.id }))
        hapusCacheAudit()
        return { ok: true, pesan: `Jurnal susulan ${r.noBukti} tanggal ${r.tanggal} tersimpan` }
    })
}

// ---------- titipan angsuran pinjaman tunai ----------

export interface Titipan { id: number; tanggal: string; rp_jumlah: number; status: string; urut: number }
export interface DataTitipan {
    daftar: Titipan[]; belumPosting: number
    berikut: Awaited<ReturnType<typeof angsuranBerikutnya>>
}

/** Titipan satu pinjaman (semua = termasuk yang sudah POSTING), total yang belum diposting, dan angsuran berikutnya. */
export async function dataTitipanAction(noPinjaman: string, semua: boolean): Promise<DataTitipan | null> {
    const o = await wajibLogin() // sesi habis: alihkan ke login
    if (!punyaIzin(o.izin, [MENU.titipan])) return null
    const [daftar, [jml], berikut] = await Promise.all([
        query<Titipan>(`SELECT id, tanggal::text AS tanggal, rp_jumlah, status, urut FROM pinjaman_tunai_titipan
            WHERE no_pinjaman = $1 ${semua ? "" : "AND status <> 'POSTING'"} ORDER BY tanggal, urut`, [noPinjaman]),
        query<{ total: number }>("SELECT COALESCE(SUM(rp_jumlah), 0) AS total FROM pinjaman_tunai_titipan WHERE no_pinjaman = $1 AND status <> 'POSTING'", [noPinjaman]),
        angsuranBerikutnya(noPinjaman),
    ])
    return { daftar, belumPosting: jml?.total ?? 0, berikut }
}

export async function tambahTitipanAction(_: Hasil, f: FormData): Promise<Hasil> {
    return posting([MENU.titipan], "tambah", async () => {
        const noPinjaman = teks(f, "noPinjaman"), jumlah = uang(f, "jumlah", "Jumlah titipan")
        const t = await tx((db) => tambahTitipan(db, { noPinjaman, tanggal: tanggal(f), jumlah }))
        return { ok: true, pesan: `Titipan ${formatRupiah(Number(jumlah))} untuk ${noPinjaman} tersimpan (belum diposting ke angsuran)`,
            cetak: [{ label: "Cetak Kwitansi", jenis: "titipan", no: String(t.id) }] }
    })
}

export async function hapusTitipanAction(id: number): Promise<Hasil> {
    return posting([MENU.titipan], "hapus", async () => {
        await tx((db) => hapusTitipan(db, id))
        return { ok: true, pesan: "Titipan dihapus" }
    })
}
