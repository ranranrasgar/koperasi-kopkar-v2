import "server-only"
import { sqlSyaratSumberProses } from "@kopkar/backend/src/posting/sumber-proses.ts"
import { query } from "@/lib/db"
import { isTanggal, paged, params, sp, type SearchParams } from "@/lib/list"

export async function daftarCoa(s: SearchParams) {
    const { values, p } = params()
    const where: string[] = []
    if (sp(s, "search")) {
        const kw = p(`%${sp(s, "search")}%`)
        where.push(`(c.kode_perkiraan ILIKE ${kw} OR c.nama_perkiraan ILIKE ${kw})`)
    }
    const dk = sp(s, "d_k")
    if (dk === "D" || dk === "C") where.push(`c.d_k = ${p(dk)}`)
    const base = `
        SELECT c.id, c.kode_perkiraan, c.nama_perkiraan, c.d_k, c.rp_saldo_awal, c.rp_budget, c.tgl_saldo_awal, c.keterangan,
               NOT (COALESCE(c.rp_saldo_awal, 0) <> 0 OR EXISTS (SELECT 1 FROM perkiraan x WHERE x.parent_id = c.id)) AS _bisa_hapus,
               i.kode_perkiraan || ' ' || i.nama_perkiraan AS nama_induk
          FROM perkiraan c LEFT JOIN perkiraan i ON i.id = c.parent_id
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`
    const sortable = Object.fromEntries(["kode_perkiraan", "nama_perkiraan", "d_k", "rp_saldo_awal"].map((k) => [k, k]))
    return paged({ base, values, searchParams: s, sortable, defaultSort: "kode_perkiraan ASC", pageSize: 50 })
}

/** `penyesuaian`: hanya jurnal penyesuaian (halaman Jurnal Penyesuaian); selain itu semua jurnal, dengan filter opsional jenis. */
export async function daftarJurnal(s: SearchParams, opsi: { penyesuaian?: boolean } = {}) {
    const { values, p } = params()
    const where: string[] = []
    if (sp(s, "search")) {
        const kw = p(`%${sp(s, "search")}%`)
        where.push(`(j.nomor_bukti ILIKE ${kw} OR j.kode_perkiraan ILIKE ${kw} OR j.deskripsi ILIKE ${kw})`)
    }
    if (isTanggal(sp(s, "dari"))) where.push(`j.tanggal_jurnalumum >= ${p(sp(s, "dari"))}`)
    if (isTanggal(sp(s, "sampai"))) where.push(`j.tanggal_jurnalumum <= ${p(sp(s, "sampai"))}`)
    if (opsi.penyesuaian || sp(s, "jenis") === "penyesuaian") where.push("j.status = 'Penyesuaian'")
    else if (sp(s, "jenis") === "umum") where.push("j.status <> 'Penyesuaian'")
    const sumber = sp(s, "sumber")
    if (sumber === "lain") where.push("j.sumber_tipe IS NULL")
    else if (sumber) where.push(`j.sumber_tipe = ${p(sumber)}`)
    const asal = sqlSyaratSumberProses("j.sumber_proses", sp(s, "asal"), p)
    if (asal) where.push(asal)
    const base = `
        SELECT j.id, j.urutan, j.tanggal_jurnalumum, j.nomor_bukti, j.kode_perkiraan, c.nama_perkiraan, j.deskripsi,
               j.debit_jurnalumum, j.kredit_jurnalumum, j.sumber_tipe, j.sumber_proses, j.opr, CASE WHEN j.status = 'Penyesuaian' THEN 'penyesuaian' ELSE '' END AS jenis
          FROM jurnal_umum j LEFT JOIN perkiraan c ON c.id = j.perkiraan_id
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`
    const sortable = Object.fromEntries(["tanggal_jurnalumum", "nomor_bukti", "kode_perkiraan", "debit_jurnalumum", "kredit_jurnalumum"].map((k) => [k, k]))
    // Baris satu bukti berkelompok, debit dulu lalu kredit (urutan baca jurnal), lalu urutan input.
    const perBukti = "nomor_bukti DESC, CASE WHEN debit_jurnalumum > 0 THEN 0 WHEN kredit_jurnalumum > 0 THEN 1 ELSE 2 END, urutan"
    return paged({ base, values, searchParams: s, sortable, defaultSort: `tanggal_jurnalumum DESC, ${perBukti}`, urutanLanjut: perBukti, pageSize: 50 })
}

export interface AkunPohon {
    id: number; parent_id: number | null; kode_perkiraan: string; nama_perkiraan: string; d_k: string; keterangan: string | null
    rp_saldo_awal: number | string | null; rp_budget: number | string | null; _bisa_hapus?: boolean
}

/** Semua akun COA dengan induknya, untuk tampilan pohon (3 tingkat, akun induk tidak pernah dijurnal). */
export const pohonCoa = () =>
    query<AkunPohon>(`
        SELECT c.id, c.parent_id, c.kode_perkiraan, c.nama_perkiraan, c.d_k, c.keterangan,
               c.rp_saldo_awal, c.rp_budget
          FROM perkiraan c ORDER BY c.kode_perkiraan`)

export interface Akun { id: number; kode_perkiraan: string; nama_perkiraan: string }

export interface IndukCoa extends Akun { d_k: string; kode_klasifikasi: number; punya_jurnal: boolean }
export interface KlasifikasiCoa { kode_klasifikasi: number; nama_klasifikasi: string }

/** Bahan form Tambah COA: semua akun sebagai calon induk (akun berjurnal ditandai, tidak boleh jadi induk) dan daftar Group. */
export const bahanTambahCoa = async () => {
    const [induk, klasifikasi] = await Promise.all([
        query<IndukCoa>(`SELECT p.id, p.kode_perkiraan, p.nama_perkiraan, p.d_k, p.kode_klasifikasi,
                                EXISTS (SELECT 1 FROM jurnal_umum j WHERE j.perkiraan_id = p.id) AS punya_jurnal
                           FROM perkiraan p ORDER BY p.kode_perkiraan`),
        query<KlasifikasiCoa>("SELECT kode_klasifikasi, nama_klasifikasi FROM klasifikasi_perkiraan ORDER BY kode_klasifikasi"),
    ])
    return { induk, klasifikasi }
}

/** Semua akun, termasuk akun induk; untuk laporan seperti Buku Besar. */
export const semuaAkun = () =>
    query<Akun>("SELECT id, kode_perkiraan, nama_perkiraan FROM perkiraan ORDER BY kode_perkiraan")

/** Akun detail (tanpa anak di COA) untuk pilihan di form jurnal dan Bank Book; `tetap`: kode yang sudah ada di bukti yang sedang diubah. */
export const akunDetail = (tetap: string[] = []) => query<Akun>(
    `SELECT p.id, p.kode_perkiraan, p.nama_perkiraan FROM perkiraan p
      WHERE p.kode_perkiraan = ANY($1) OR NOT EXISTS (SELECT 1 FROM perkiraan x WHERE x.parent_id = p.id AND x.id <> p.id)
      ORDER BY p.kode_perkiraan`, [tetap])

/**
 * Akun kas/bank untuk transaksi kasir: akun Kas dan Bank di bawah Aktiva Lancar (1.1.01.10 s.d. 1.1.01.60),
 * urut dari yang paling sering dipakai sebagai kas_perkiraan_id.
 */
export const akunKas = () =>
    query<Akun>(`
        SELECT c.id, c.kode_perkiraan, c.nama_perkiraan
          FROM perkiraan c
          LEFT JOIN (SELECT kas_perkiraan_id id, COUNT(*) n FROM (
                    SELECT kas_perkiraan_id FROM simpanan UNION ALL
                    SELECT kas_perkiraan_id FROM pinjaman_tunai_rincian UNION ALL
                    SELECT kas_perkiraan_id FROM kpr_rincian) u
                 WHERE kas_perkiraan_id IS NOT NULL GROUP BY 1) k ON k.id = c.id
         WHERE c.kode_perkiraan BETWEEN '1.1.01.10' AND '1.1.01.60'
         ORDER BY COALESCE(k.n, 0) DESC, c.kode_perkiraan`)

/** Akun pencairan pinjaman tunai: kas/bank (urutan `akunKas`) lalu akun detail kewajiban 2.x (mis. Hutang Motor, seperti di desktop). */
export const akunPencairan = async () => [...await akunKas(), ...await query<Akun>(
    `SELECT p.id, p.kode_perkiraan, p.nama_perkiraan FROM perkiraan p
      WHERE p.kode_perkiraan LIKE '2.%' AND NOT EXISTS (SELECT 1 FROM perkiraan x WHERE x.parent_id = p.id AND x.id <> p.id)
      ORDER BY p.kode_perkiraan`)]
