import "server-only"
import { query } from "@/lib/db"
import { sqlLaporanPinjaman } from "@/lib/queries/pinjaman-sql"
import type { LaporanPinjamanRow } from "@/lib/queries/pinjaman"

export interface HasilCari { jenis: "tunai" | "kpr"; no_pinjaman: string; tgl_pinjaman: string; nama: string; nik: string | null; kode_agt: string; rp_pinjaman_pokok: number; lama_angsuran: number; jml_cicilan: number; grup: string | null; aktif: boolean }

/** Cari pinjaman tunai dan KPR menurut nomor pinjaman, nama, KPK, atau kode anggota, terbatas pada grup yang boleh dilihat operator. Maksimal 20, terbaru dulu. */
export async function cariPinjaman(kata: string, grupBoleh: string[]) {
    if (kata.length < 2 || grupBoleh.length === 0) return []
    return query<HasilCari>(
        `SELECT 'tunai' AS jenis, p.no_pinjaman, p.tgl_pinjaman, a.nama, a.nik, a.kode_agt, p.rp_pinjaman_pokok, p.lama_angsuran, p.jml_cicilan, jk.group_pinjaman AS grup, a.aktif, p.no_pinjaman_urut
           FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id LEFT JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id
          WHERE jk.group_pinjaman = ANY($2::text[]) AND (p.no_pinjaman ILIKE $1 OR a.nama ILIKE $1 OR a.nik ILIKE $1 OR a.kode_agt ILIKE $1)
         UNION ALL
         SELECT 'kpr', k.no_pinjaman, k.tgl_pinjaman, a.nama, a.nik, a.kode_agt, k.rp_pinjaman_pokok, k.lama_angsuran, k.jml_cicilan, 'KPR', a.aktif, k.no_pinjaman_urut
           FROM kpr k JOIN anggota a ON a.id = k.anggota_id
          WHERE 'KPR' = ANY($2::text[]) AND (k.no_pinjaman ILIKE $1 OR a.nama ILIKE $1 OR a.nik ILIKE $1 OR a.kode_agt ILIKE $1)
          ORDER BY tgl_pinjaman DESC, no_pinjaman_urut DESC LIMIT 20`, [`%${kata}%`, grupBoleh])
}

export interface InfoPinjaman {
    id: number; persen_bunga: number; bunga_per: number; persen_adm: number; persen_provisi: number; persen_denda: number
    nama_kredit: string | null; group_pinjaman: string | null; status_staff: string | null; aktif: boolean; hp: string; kota: string
    no_rek: string; deskripsi: string; jatuh_tempo: number; anuitas: boolean; pakai_agunan: boolean
}
export interface AgunanPinjamanDetail {
    id: number
    jenis_sertifikat: string | null
    no_sertifikat: string | null
    atas_nama: string | null
    hubungan_pemilik: string | null
    shgb_berlaku_sampai: string | null
    alamat_agunan: string | null
    nilai_pasar: number | null
    nilai_maks_ltv: number | null
    no_apht: string | null
    tgl_apht: string | null
    notaris: string | null
    biaya_pengikatan: number
    premi_asuransi: number
    status_roya: "terikat" | "proses_roya" | "selesai"
    tgl_roya: string | null
    biaya_roya: number
}
export interface BarisJadwal { angsuran_ke: number; tanggal_angsuran: string; debit_pokok: number; debit_bunga: number; rp_adm: number; rp_provisi: number }
export interface BarisBayar {
    urut: number; angsuran_ke: number; tanggal_angsuran: string; no_bukti: string; deskripsi: string; sumber_proses: string
    debit_pokok: number; debit_bunga: number; kredit_pokok: number; kredit_bunga: number; rp_adm: number; rp_provisi: number
}

/**
 * Detail satu pinjaman tunai: ringkasan dengan angka yang sama persis dengan Daftar Pinjaman (sqlLaporanPinjaman), data kontrak tambahan,
 * jadwal tagih (angsuran per bulan), dan buku pinjaman (pencairan dan pembayaran). Null bila nomor tidak ada.
 */
export async function detailPinjaman(no: string) {
    const q = sqlLaporanPinjaman({ grup: "All", keyword: no, kolomCari: "p.no_pinjaman", aktif: null, kredit: "All", status: 0, urutKolom: null, urutArah: "ASC", limit: 10, offset: 0 })
    const kandidat = await query<LaporanPinjamanRow>(q.sqlItems, q.valuesItems)
    const ringkas = kandidat.find((r) => r.no_pinjaman === no)
    if (!ringkas) return null
    const [info] = await query<InfoPinjaman>(
        `SELECT p.id, p.persen_bunga, p.bunga_per, p.persen_adm, p.persen_provisi, p.persen_denda, jk.nama_kredit, jk.group_pinjaman, a.status_staff, a.aktif, a.hp, a.kota,
                p.no_rek, p.deskripsi, p.jatuh_tempo, upper(COALESCE(jk.bunga_per, '')) = 'ANUITAS' AS anuitas, COALESCE(jk.pakai_agunan, false) AS pakai_agunan
           FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id LEFT JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id WHERE p.no_pinjaman = $1`, [no])
    const [jadwal, bayar, [agunan]] = await Promise.all([
        query<BarisJadwal>(
            `SELECT angsuran_ke, tanggal_angsuran, debit_pokok, debit_bunga, rp_adm, rp_provisi
               FROM pinjaman_tunai_rincian_tagih WHERE pinjaman_tunai_id = $1 ORDER BY angsuran_ke`, [info.id]),
        query<BarisBayar>(
            `SELECT urut, angsuran_ke, tanggal_angsuran, no_bukti, deskripsi, sumber_proses, debit_pokok, debit_bunga, kredit_pokok, kredit_bunga, rp_adm, rp_provisi
               FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 ORDER BY angsuran_ke, urut`, [info.id]),
        query<AgunanPinjamanDetail>(
            `SELECT id, jenis_sertifikat, no_sertifikat, atas_nama, hubungan_pemilik, shgb_berlaku_sampai::text AS shgb_berlaku_sampai,
                    alamat_agunan, nilai_pasar, nilai_maks_ltv, no_apht, tgl_apht::text AS tgl_apht, notaris,
                    biaya_pengikatan, premi_asuransi, status_roya, tgl_roya::text AS tgl_roya, biaya_roya
               FROM pinjaman_agunan WHERE pinjaman_tunai_id = $1`, [info.id]),
    ])
    const [penutupan] = await query<{ alasan: string; oleh: string; pada: string; cicilan_sebelum: number }>(
        "SELECT alasan, oleh, pada::text, cicilan_sebelum FROM pinjaman_penutupan WHERE pinjaman_tunai_id = $1 AND dibatalkan_pada IS NULL", [info.id])
    const [batalCair] = await query<{ alasan: string; opr: string; waktu: string; no_bukti_pembalik: string }>(
        "SELECT alasan, opr, waktu::text AS waktu, no_bukti_pembalik FROM transaksi_koreksi WHERE jenis = 'pencairan' AND aksi = 'batal' AND no_bukti = $1", [no])
    return { ringkas, info, jadwal, bayar, penutupan: penutupan ?? null, batalCair: batalCair ?? null, agunan: agunan ?? null }
}
