// SQL laporan Daftar Pinjaman (tanpa import server, supaya bisa diuji dari skrip). Dipakai laporanPinjaman di pinjaman.ts.
//
// Sumber data tiap kolom:
//  - kontrak (tgl, no, anggota, plafond, provisi, jasa, angsuran/bulan, lama): tabel pinjaman_tunai (+ anggota, jenis_kredit).
//    Jasa = plafond x bunga% x (lama / bunga_per); angsuran per bulan = (plafond + jasa) / lama (rumus desktop).
//  - Bayar Pokok, Bayar Bunga, dan Total Bayar: uang yang benar-benar diterima menurut buku pinjaman (SUM debit_pokok / debit_bunga, pembatalan BTLA
//    bernilai negatif), sama dengan Sudah Dibayar di detail pinjaman. Kasir bisa mengubah pokok/jasa saat setoran (mis. jasa dibebaskan), jadi rumus
//    jadwal desktop bisa melaporkan uang yang tidak pernah diterima (keputusan pengguna 14 November 2026).
//  - Sisa Pokok: rumus desktop, plafond / lama x jml_cicilan (`pokok_jadwal`, backend/src/pinjaman-sisa.ts). Buku pinjaman bisa
//    membagi uang yang sama berbeda dari jadwal (mis. BRI pokok 3.301.200 + jasa 661.656, jadwal 3.951.200 + 11.656), jadi SUM(debit_pokok) membuat
//    sisa terlalu besar. Riwayat pembayaran dan jurnal tetap memakai angka buku; `sisa_buku` menyimpannya. Kolom saldo_pokok di rincian TIDAK dipakai.
//  - Lunas = sqlLunasTunai (backend/src/pinjaman-sisa.ts, keputusan pengguna 16 November 2026): grup KOPERASI lunas bila total bayar pokok + jasa
//    sudah mencapai pokok + jasa kontrak (cicilan penuh dengan jasa kurang = belum lunas, dihitung menunggak 1); grup bank tetap sisa buku <= SISA_LUNAS
//    ATAU semua cicilan sudah terbayar (pelunasan lewat potongan tidak tercatat di rincian); Tutup Pinjaman selalu lunas. Pinjaman lunas ditampilkan dengan
//    sisa pokok 0, sisa cicilan 0, dan tunggakan 0. `sisa_buku` menyimpan saldo buku apa adanya: ±180 pinjaman yang cicilannya selesai
//    masih bersaldo buku (182 pinjaman, total Rp 1.502.623.670), umumnya pinjaman bank (BRI) yang di-top-up atau dilunasi sendiri oleh
//    anggota langsung ke bank: koperasi membereskannya dengan jurnal umum manual ("jurnal balik", pengembalian potongan gaji) tanpa
//    mengubah rincian pinjaman. Dari 182, 86 (Rp 531,5 juta) punya jurnal balik/koreksi/pelunasan terkait yang ditemukan lewat nomor
//    pinjaman atau nama anggota; 96 belum ditemukan jurnalnya. Header pinjaman (rp_saldo_pokok) dan desktop menganggapnya lunas.
//  - Tunggak: dihitung langsung dari jadwal tagih (pinjaman_tunai_rincian_tagih): angsuran yang bulan jatuh temponya sudah berakhir dikurangi
//    jml_cicilan, sama dengan laporan Kredit Macet (potongan gaji dibukukan akhir bulan, jadi angsuran bulan berjalan belum dianggap terlambat). Kolom jml_tunggakan di pinjaman_tunai (hasil tombol "Cek Tunggakan" desktop) tidak
//    dipakai karena usang (hanya 14 pinjaman terisi, padahal ±225 menunggak). Jatuh Tempo = tanggal angsuran berikutnya yang belum dibayar.
//  - No. Rek dan Atas Nama: rekening anggota (anggota.bank_no_rek, bank_atas_nama). pinjaman_tunai.no_rek hanya berisi nomor pinjaman pada data lama, dan atas_nama kosong.
//  - Jml Cicilan: penghitung di pinjaman_tunai (dikelola aplikasi desktop).
//  - Daftar Pinjaman seperti desktop dan API Android hanya memuat pinjaman yang punya baris rincian (`hanyaBerbuku`): pinjaman tanpa rincian pencairannya
//    tidak pernah diposting. Pakai EXISTS, bukan JOIN, supaya baris tidak berlipat. Detail pinjaman tetap menemukannya untuk ditelusuri.

import { sqlLunasTunai } from "@kopkar/backend/src/pinjaman-sisa.ts"
import { sqlSyaratSumberProses } from "@kopkar/backend/src/posting/sumber-proses.ts"

export interface FilterPinjaman {
    grup: string                 // "All" = semua grup
    keyword: string
    kolomCari: string | null     // nama kolom SQL dari daftar putih; null = semua KOLOM_CARI
    bulan?: number               // bulan realisasi 1-12
    tahun?: number               // tahun realisasi
    aktif: boolean | null        // status anggota; null = semua anggota
    kredit: string               // kode_kredit atau "All"
    hanyaBerbuku?: boolean       // hanya pinjaman yang punya baris rincian
    status: number               // 0 semua, 1 menunggak, 2 lunas, 3 belum lunas
    asal?: string                // filter asal posting (manual, sistem, sistem_potongan, dst)
    urutKolom: string | null     // kunci kolom hasil (daftar putih URUT_*), null = terbaru dulu
    urutArah: "ASC" | "DESC"
    limit: number
    offset: number
}

export const SISA_LUNAS = 100
/** Kolom yang dicari dari kotak pencarian Daftar Pinjaman. */
const KOLOM_CARI = ["p.no_pinjaman", "p.no_rek", "a.bank_no_rek", "a.kode_agt", "a.nik", "a.nama"]
/** Kolom hasil yang dijumlahkan di baris "Total seluruh data" Daftar Pinjaman. */
export const KOLOM_JUMLAH = ["rp_pinjaman_pokok", "uang_muka", "temp_total_plafond", "temp_total_jasa", "rp_adm", "rp_provisi",
    "bayar_pokok", "bayar_bunga", "total_bayar", "sisa_pokok"] as const
/** Tanggal hari ini zona Jakarta, dasar hitungan tunggakan. */
const HARI_INI = "(now() AT TIME ZONE 'Asia/Jakarta')::date"
/**
 * Angsuran dianggap menunggak bila BULAN jatuh temponya sudah berakhir (jatuh tempo sebelum tanggal 1 bulan ini). Potongan gaji
 * dibukukan sekitar akhir bulan (tanggal 27-30), jadi angsuran jatuh tempo tanggal 9 yang belum dibukukan di pertengahan bulan
 * belum terlambat. Aturan yang sama dipakai laporan Kredit Macet (pinjaman-lap.ts).
 */
const BATAS_TUNGGAK = `date_trunc('month', ${HARI_INI})::date`

export function sqlLaporanPinjaman(f: FilterPinjaman) {
    const values: unknown[] = []
    const p = (v: unknown) => { values.push(v); return `$${values.length}` }

    let where = "WHERE 1=1"
    if (f.hanyaBerbuku) where += " AND EXISTS (SELECT 1 FROM pinjaman_tunai_rincian b WHERE b.pinjaman_tunai_id = p.id)"
    if (f.aktif !== null) where += ` AND a.aktif = ${p(f.aktif)}`
    if (f.grup !== "All") where += ` AND jk.group_pinjaman = ${p(f.grup)}`
    if (f.kredit && f.kredit !== "All") where += ` AND jk.kode_kredit = ${p(f.kredit)}`
    if (f.keyword) {
        const kw = p(`%${f.keyword}%`)
        where += f.kolomCari ? ` AND ${f.kolomCari} ILIKE ${kw}` : ` AND (${KOLOM_CARI.map((k) => `${k} ILIKE ${kw}`).join(" OR ")})`
    }
    if (f.tahun) where += ` AND EXTRACT(YEAR FROM p.tgl_pinjaman) = ${p(f.tahun)}`
    if (f.bulan) where += ` AND EXTRACT(MONTH FROM p.tgl_pinjaman) = ${p(f.bulan)}`
    const asal = sqlSyaratSumberProses("p.sumber_proses", f.asal ?? "", p)
    if (asal) where += ` AND ${asal}`

    // Kolom yang boleh dipakai mengurutkan (nama kolom hasil, bukan teks bebas dari pengguna).
    // Kolom kontrak ada di baris dasar sehingga halaman bisa dipilih lebih dulu; kolom hitungan butuh buku pinjaman/jadwal untuk semua baris.
    const URUT_KONTRAK = new Set(["tgl_pinjaman", "no_pinjaman", "nama", "nik", "bank_no_rek", "bank_atas_nama", "kode_kredit", "rp_pinjaman_pokok", "uang_muka", "temp_total_plafond", "lama_angsuran",
        "jml_cicilan", "temp_total_jasa", "rp_adm", "rp_provisi", "angs_pokok", "angs_jasa", "temp_angs_per_bulan", "opr", "sumber_proses"])
    const URUT_HITUNG = new Set(["sisa_cicilan", "bayar_pokok", "bayar_bunga", "total_bayar", "sisa_pokok", "jml_tunggakan", "jatuh_tempo"])
    const kolomUrut = f.urutKolom && (URUT_KONTRAK.has(f.urutKolom) || URUT_HITUNG.has(f.urutKolom)) ? f.urutKolom : null
    const hitungDulu = !!kolomUrut && URUT_HITUNG.has(kolomUrut)

    const kontrak = `
        SELECT k.*, k.temp_total_plafond / NULLIF(k.lama_angsuran, 0) AS angs_pokok, k.temp_total_jasa / NULLIF(k.lama_angsuran, 0) AS angs_jasa,
               (k.temp_total_plafond + k.temp_total_jasa) / NULLIF(k.lama_angsuran, 0) AS temp_angs_per_bulan
          FROM (
        SELECT p.id, p.tgl_pinjaman, p.no_pinjaman, p.no_pinjaman_urut, a.kode_agt, a.nik, a.nama, a.bank_no_rek, a.bank_atas_nama,
               p.rp_pinjaman_pokok, p.rp_uang_muka AS uang_muka, p.rp_provisi, p.lama_angsuran, p.jml_cicilan, p.opr, jk.kode_kredit, p.sumber_proses,
               ROUND(p.rp_pinjaman_pokok - p.rp_uang_muka) AS temp_total_plafond,
               ROUND((p.rp_pinjaman_pokok - p.rp_uang_muka) * p.persen_adm / 100) AS rp_adm,
               (p.rp_pinjaman_pokok - p.rp_uang_muka) * p.persen_bunga / 100 * (p.lama_angsuran::numeric / NULLIF(p.bunga_per, 0)) AS temp_total_jasa
          FROM pinjaman_tunai p
          JOIN anggota a ON a.id = p.anggota_id
          LEFT JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id
         ${where}) k`

    // Nilai dari buku pinjaman dan jadwal tagih, hanya dihitung untuk baris yang dibutuhkan (satu halaman, atau semua bila ada filter status).
    const lengkap = (sumber: string) => `
        SELECT y.*, CASE WHEN y.lunas THEN 0 ELSE GREATEST(y.temp_total_plafond - y.pokok_jadwal, 0) END AS sisa_pokok,
               CASE WHEN y.lunas THEN 0 ELSE GREATEST(y.lama_angsuran - y.jml_cicilan, 0) END AS sisa_cicilan,
               -- Cicilan penuh tetapi belum lunas (pinjaman KOPERASI yang jasanya kurang) dihitung menunggak satu angsuran.
               CASE WHEN y.lunas THEN 0 ELSE GREATEST(y.jatuh_tempo_n - y.jml_cicilan, CASE WHEN y.jml_cicilan >= y.lama_angsuran THEN 1 ELSE 0 END) END AS jml_tunggakan
          FROM (
            SELECT h.id, h.tgl_pinjaman, h.no_pinjaman, h.no_pinjaman_urut, h.kode_agt, h.nik, h.nama, h.bank_no_rek, h.bank_atas_nama, h.rp_pinjaman_pokok, h.uang_muka, h.rp_provisi, h.rp_adm,
                   h.temp_total_plafond, h.temp_total_jasa, h.lama_angsuran, h.jml_cicilan, h.opr, h.kode_kredit, h.sumber_proses,
                   h.angs_pokok, h.angs_jasa, h.temp_angs_per_bulan,
                   s.sisa_pokok AS sisa_buku, ROUND(h.temp_total_plafond * c.porsi) AS pokok_jadwal,
                   s.dibayar_pokok AS bayar_pokok, s.dibayar_bunga AS bayar_bunga, s.dibayar_pokok + s.dibayar_bunga AS total_bayar,
                   ${sqlLunasTunai("pt")} AS lunas,
                   COALESCE(j.jatuh_tempo_n, 0) AS jatuh_tempo_n, j.jatuh_tempo AS jatuh_tempo
              FROM ${sumber} h
              JOIN pinjaman_tunai pt ON pt.id = h.id
              CROSS JOIN LATERAL (SELECT COALESCE(LEAST(h.jml_cicilan, h.lama_angsuran)::numeric / NULLIF(h.lama_angsuran, 0), 0) AS porsi) c
              LEFT JOIN LATERAL (
                    SELECT CASE WHEN count(*) = 0 THEN h.temp_total_plafond
                                ELSE LEAST(h.temp_total_plafond, GREATEST(COALESCE(SUM(r.kredit_pokok - r.debit_pokok), 0), 0)) END AS sisa_pokok,
                           COALESCE(SUM(r.debit_pokok), 0) AS dibayar_pokok, COALESCE(SUM(r.debit_bunga), 0) AS dibayar_bunga
                      FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = h.id) s ON true
              LEFT JOIN LATERAL (
                    -- Jadwal tagih: jumlah angsuran yang sudah terlambat (bulan jatuh temponya berakhir, untuk tunggakan) dan tanggal angsuran berikutnya yang belum dibayar.
                    SELECT COUNT(*) FILTER (WHERE t.tanggal_angsuran < ${BATAS_TUNGGAK}) AS jatuh_tempo_n,
                           MIN(t.tanggal_angsuran) FILTER (WHERE t.angsuran_ke > h.jml_cicilan) AS jatuh_tempo
                      FROM pinjaman_tunai_rincian_tagih t WHERE t.pinjaman_tunai_id = h.id) j ON true) y`

    // Urutan: kolom pilihan (kolom kosong paling akhir), lalu terbaru dulu sebagai penentu bila nilainya sama.
    const urut = kolomUrut ? `${kolomUrut} ${f.urutArah === "DESC" ? "DESC" : "ASC"} NULLS LAST, tgl_pinjaman DESC, no_pinjaman_urut DESC` : "tgl_pinjaman DESC, no_pinjaman_urut DESC"
    const kondisiStatus = f.status === 1 ? "WHERE jml_tunggakan > 0"
        : f.status === 2 ? "WHERE lunas"
        : f.status === 3 ? "WHERE NOT lunas" : ""

    const jumlahWhere = values.length
    // Placeholder LIMIT/OFFSET ditambahkan setelah WHERE, jadi query hitung memakai parameter WHERE saja.
    // Total selalu untuk seluruh hasil filter, jadi buku pinjaman semua baris dihitung (termasuk kolom sisa_pokok).
    const sqlJumlah = `WITH f AS (${kontrak}) SELECT ${KOLOM_JUMLAH.map((k) => `COALESCE(SUM(${k}), 0) AS ${k}`).join(", ")} FROM (${lengkap("f")}) x ${kondisiStatus}`
    const hasil = (sqlCount: string, sqlItems: string) => ({ sqlCount, sqlItems, sqlJumlah, valuesCount: values.slice(0, jumlahWhere), valuesItems: [...values] })
    if (!kondisiStatus && !hitungDulu) {
        // Halaman dipilih dulu (urut + LIMIT), baru buku pinjamannya dihitung untuk baris itu saja.
        const items = `WITH f AS (${kontrak}), h AS (SELECT * FROM f ORDER BY ${urut} LIMIT ${p(f.limit)} OFFSET ${p(f.offset)})
                       SELECT * FROM (${lengkap("h")}) x ORDER BY ${urut}`
        return hasil(`WITH f AS (${kontrak}) SELECT COUNT(*)::int AS total FROM f`, items)
    }
    const items = `WITH f AS (${kontrak}) SELECT * FROM (${lengkap("f")}) x ${kondisiStatus} ORDER BY ${urut} LIMIT ${p(f.limit)} OFFSET ${p(f.offset)}`
    return hasil(`WITH f AS (${kontrak}) SELECT COUNT(*)::int AS total FROM (${lengkap("f")}) x ${kondisiStatus}`, items)
}
