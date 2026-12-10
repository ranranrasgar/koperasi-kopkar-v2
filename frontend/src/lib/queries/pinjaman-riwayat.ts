import { sqlLunasTunai, sqlSisaPokokJadwal } from "@kopkar/backend/src/pinjaman-sisa.ts"
import "server-only"
import { SQL_ANGSURAN_POTONGAN } from "@kopkar/backend/src/posting/potongan.ts"
import { query } from "@/lib/db"

/** Batas kolektibilitas umum perbankan (OJK), dipakai juga di Kredit Macet: hari keterlambatan -> kategori. */
export function kolektibilitas(hari: number) {
    return hari <= 0 ? "Lancar" : hari > 180 ? "Macet" : hari > 120 ? "Diragukan" : hari > 90 ? "Kurang Lancar" : "Dalam Perhatian Khusus"
}

export interface RiwayatPinjaman {
    jenis: "tunai" | "kpr"; no_pinjaman: string; tgl_pinjaman: string; kode_kredit: string | null; nama_kredit: string | null
    pokok: number; lama: number; dibayar: number; sisa_pokok: number; angsuran_bulan: number
    /** Angsuran jatuh tempo (bulan jatuh temponya sudah berakhir) yang belum dibayar, dan hari sejak jatuh tempo tertua. */
    tunggak: number; rp_tunggak: number; hari_tunggak: number
    /** Keterlambatan bayar terlama (hari) dan jumlah angsuran yang dibayar lebih dari 30 hari setelah jatuh tempo, selama pinjaman ini. */
    maks_telat: number; kali_telat: number
    status: "Lunas" | "Berjalan" | "Menunggak"
}

export interface RiwayatAnggota {
    anggota: { nama: string; kode_agt: string; status_staff: string | null; rp_grade: number; tgl_masuk: string | null; aktif: boolean; simpanan: number }
    ringkas: {
        total: number; berjalan: number; lunas: number; sisa_pokok: number; angsuran_bulan: number
        tunggak_kali: number; rp_tunggak: number; hari_tunggak: number; kolektibilitas: string
        maks_telat: number; kali_telat: number; pernah_macet: number; macet_sekarang: number
    }
    daftar: RiwayatPinjaman[]
}

/** Sisa pokok sampai nilai ini dianggap lunas (receh pembulatan), sama dengan Daftar Pinjaman. */
const SISA_LUNAS = 100

/**
 * Profil dan riwayat pinjaman satu anggota untuk membantu keputusan pencairan: pinjaman yang pernah ada, sisa utang, tunggakan sekarang,
 * keterlambatan bayar dulu (tanggal bayar angsuran dibanding jatuh tempo di jadwal tagih), dan apakah pernah macet (terlambat lebih dari 180 hari).
 * Angsuran dari potongan gaji dibukukan akhir bulan sebelum jatuh tempo, jadi bayar lebih awal bukan keterlambatan.
 */
export async function riwayatAnggota(kodeAgt: string): Promise<RiwayatAnggota | null> {
    const [a] = await query<{ id: number; nama: string; kode_agt: string; status_staff: string | null; rp_grade: number | null; tgl: string | null; aktif: boolean }>(
        "SELECT id, nama, kode_agt, status_staff, rp_grade, tglpencatatan::text AS tgl, (aktif = 'Y') AS aktif FROM anggota WHERE kode_agt = $1", [kodeAgt])
    if (!a) return null
    const [[simp], tunai, kpr] = await Promise.all([
        query<{ total: number }>("SELECT COALESCE(SUM(rp_setoran - rp_pengambilan), 0) AS total FROM simpanan WHERE anggota_id = $1", [a.id]),
        query<Omit<RiwayatPinjaman, "jenis" | "status"> & { lunas: boolean }>(`
            WITH hari AS (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS ini)
            SELECT p.no_pinjaman, p.tgl_pinjaman::text AS tgl_pinjaman, jk.kode_kredit, jk.nama_kredit, p.rp_pinjaman_pokok AS pokok, p.lama_angsuran AS lama,
                   p.jml_cicilan AS dibayar, CASE WHEN COALESCE(b.sisa, 0) <= $2 THEN 0 ELSE ${sqlSisaPokokJadwal("p")} END AS sisa_pokok,
                   COALESCE((SELECT t.debit_pokok + t.debit_bunga FROM pinjaman_tunai_rincian_tagih t WHERE t.pinjaman_tunai_id = p.id AND t.angsuran_ke = p.jml_cicilan + 1), 0) AS angsuran_bulan,
                   CASE WHEN COALESCE(b.sisa, 1000000) > $2 THEN COALESCE(g.tunggak, 0) ELSE 0 END AS tunggak,
                   CASE WHEN COALESCE(b.sisa, 1000000) > $2 THEN COALESCE(g.rp_tunggak, 0) ELSE 0 END AS rp_tunggak,
                   CASE WHEN COALESCE(b.sisa, 1000000) > $2 AND g.tertua IS NOT NULL THEN GREATEST((SELECT ini FROM hari) - g.tertua, 0) ELSE 0 END AS hari_tunggak,
                   COALESCE(l.maks_telat, 0) AS maks_telat, COALESCE(l.kali_telat, 0) AS kali_telat, ${sqlLunasTunai("p")} AS lunas
              FROM pinjaman_tunai p LEFT JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id
              LEFT JOIN LATERAL (SELECT SUM(kredit_pokok - debit_pokok) AS sisa FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = p.id) b ON true
              LEFT JOIN LATERAL (
                   SELECT COUNT(*) FILTER (WHERE t.angsuran_ke > p.jml_cicilan) AS tunggak,
                          COALESCE(SUM(t.debit_pokok + t.debit_bunga + t.rp_adm + t.rp_provisi) FILTER (WHERE t.angsuran_ke > p.jml_cicilan), 0) AS rp_tunggak,
                          MIN(t.tanggal_angsuran) FILTER (WHERE t.angsuran_ke > p.jml_cicilan) AS tertua
                     FROM pinjaman_tunai_rincian_tagih t
                    WHERE t.pinjaman_tunai_id = p.id AND t.angsuran_ke > 0 AND t.tanggal_angsuran < date_trunc('month', (SELECT ini FROM hari))::date) g ON true
              LEFT JOIN LATERAL (
                   SELECT MAX(GREATEST(r.tanggal_angsuran - t.tanggal_angsuran, 0)) AS maks_telat,
                          COUNT(*) FILTER (WHERE r.tanggal_angsuran - t.tanggal_angsuran > 30) AS kali_telat
                     FROM pinjaman_tunai_rincian_tagih t
                     JOIN pinjaman_tunai_rincian r ON r.pinjaman_tunai_id = t.pinjaman_tunai_id AND r.angsuran_ke = t.angsuran_ke
                    WHERE t.pinjaman_tunai_id = p.id AND t.angsuran_ke > 0) l ON true
             WHERE p.anggota_id = $1 ORDER BY p.tgl_pinjaman DESC, p.id DESC`, [a.id, SISA_LUNAS]),
        query<Omit<RiwayatPinjaman, "jenis" | "status"> & { lunas: boolean }>(`
            SELECT k.no_pinjaman, k.tgl_pinjaman::text AS tgl_pinjaman, jk.kode_kredit, jk.nama_kredit, k.rp_pinjaman_pokok AS pokok, k.lama_angsuran AS lama,
                   k.jml_cicilan AS dibayar, COALESCE(b.sisa, 0) AS sisa_pokok, k.rp_angsuran_per_bulan AS angsuran_bulan,
                   0 AS tunggak, 0 AS rp_tunggak, 0 AS hari_tunggak, 0 AS maks_telat, 0 AS kali_telat, COALESCE(b.sisa, 0) <= ${SISA_LUNAS} AS lunas
              FROM kpr k LEFT JOIN jenis_kredit jk ON jk.id = k.jenis_kredit_id
              LEFT JOIN LATERAL (SELECT SUM(kredit_pokok - debit_pokok) AS sisa FROM kpr_rincian WHERE kpr_id = k.id) b ON true
             WHERE k.anggota_id = $1 ORDER BY k.tgl_pinjaman DESC, k.id DESC`, [a.id]),
    ])
    const daftar: RiwayatPinjaman[] = [
        ...tunai.map((p) => ({ ...p, jenis: "tunai" as const })), ...kpr.map((p) => ({ ...p, jenis: "kpr" as const })),
    ].map(({ lunas, ...p }) => ({ ...p, status: lunas ? "Lunas" as const : p.tunggak > 0 || p.dibayar >= p.lama ? "Menunggak" as const : "Berjalan" as const }))
        .sort((x, y) => (x.tgl_pinjaman < y.tgl_pinjaman ? 1 : -1))
    const aktif = daftar.filter((p) => p.status !== "Lunas")
    const hari = Math.max(0, ...daftar.map((p) => p.hari_tunggak))
    return {
        anggota: { nama: a.nama, kode_agt: a.kode_agt, status_staff: a.status_staff, rp_grade: a.rp_grade ?? 0, tgl_masuk: a.tgl, aktif: a.aktif, simpanan: simp?.total ?? 0 },
        ringkas: {
            total: daftar.length, berjalan: aktif.length, lunas: daftar.length - aktif.length,
            sisa_pokok: aktif.reduce((t, p) => t + p.sisa_pokok, 0), angsuran_bulan: aktif.reduce((t, p) => t + p.angsuran_bulan, 0),
            tunggak_kali: daftar.reduce((t, p) => t + p.tunggak, 0), rp_tunggak: daftar.reduce((t, p) => t + p.rp_tunggak, 0),
            hari_tunggak: hari, kolektibilitas: kolektibilitas(hari),
            maks_telat: Math.max(0, ...daftar.map((p) => p.maks_telat)), kali_telat: daftar.reduce((t, p) => t + p.kali_telat, 0),
            pernah_macet: daftar.filter((p) => p.maks_telat > 180 || p.hari_tunggak > 180).length, macet_sekarang: daftar.filter((p) => p.hari_tunggak > 180).length,
        },
        daftar,
    }
}

export interface PotonganBulanan {
    wajib: number; sukarela: number; admBank: number
    angsuran: { no_pinjaman: string; grup: string; jumlah: number }[]
    total: number
}

/** Potongan gaji bulan berikutnya untuk satu anggota, dengan aturan yang sama dengan Generate Potongan (generatePotongan). */
export async function potonganBulanan(anggotaId: number): Promise<PotonganBulanan> {
    const [[a], angsuran] = await Promise.all([
        query<{ wajib: number; sukarela: number; adm: number }>(
            `SELECT COALESCE(simpanan_wajib, 0) AS wajib, COALESCE(simpanan_sukarela, 0) AS sukarela,
                    COALESCE((SELECT rp_adm_bank FROM perusahaan ORDER BY id LIMIT 1), 0) AS adm FROM anggota WHERE id = $1`, [anggotaId]),
        query<PotonganBulanan["angsuran"][number]>(
            `SELECT x.no_pinjaman, x.grup, x.pokok + x.jasa + x.adm + x.provisi AS jumlah FROM (${SQL_ANGSURAN_POTONGAN}) x WHERE x.anggota_id = $1 ORDER BY x.no_pinjaman`, [anggotaId]),
    ])
    const wajib = a?.wajib ?? 0, sukarela = a?.sukarela ?? 0, admBank = a?.adm ?? 0
    return { wajib, sukarela, admBank, angsuran, total: wajib + sukarela + admBank + angsuran.reduce((t, x) => t + x.jumlah, 0) }
}

export interface IdentitasAnggota {
    nik: string; jns_kelamin: string; status: string; alamat: string; kota: string; hp: string; telp_rmh: string
    bank_nama: string; bank_no_rek: string; bank_atas_nama: string; grade: string; no_ktp: string | null; jabatan: string | null; rp_gaji_pokok: number | null
    plant: string | null; deptname: string | null; sectname: string | null; joindate: string | null; tgl_lahir: string | null
}

/** Pengajuan beserta identitas anggota (data anggota, detail terbaru, data HR Mattel bila tertaut) untuk ditinjau sebelum disetujui. */
export async function pengajuanUntukDitinjau(id: number) {
    const [p] = await query<{
        anggota_id: number; kode_agt: string; rp_pinjaman_pokok: number; lama_angsuran: number; persen_bunga: number; keterangan: string | null; status: string
        kd_kredit: string; nama_kredit: string | null; kunci_grade: boolean; maks_plafond: number; min_plafond: number
        persen_adm: number; persen_provisi: number; per_angsuran: boolean; anuitas: boolean; pakai_agunan: boolean
        /** Akun aplikasi anggota (null bila belum punya), emailnya, dan status verifikasi: ya, belum, atau kosong. */
        akun_id: number | null; email_akun: string | null; status_email: 'ya' | 'belum' | 'kosong'
    } & IdentitasAnggota>(`
        SELECT pp.anggota_id, a.kode_agt, pp.rp_pinjaman_pokok, pp.lama_angsuran, pp.persen_bunga, pp.keterangan, pp.status, pp.kd_kredit, jk.nama_kredit,
               COALESCE(jk.kunci_jika_melebihi_grade = 1, false) AS kunci_grade, COALESCE(jk.maks_plafond, 0) AS maks_plafond, COALESCE(jk.min_plafond, 0) AS min_plafond,
               COALESCE(pp.persen_adm, 0) AS persen_adm, COALESCE(pp.persen_provisi, 0) AS persen_provisi,
               upper(COALESCE(jk.bunga_per, '')) = 'PER ANGSURAN' AS per_angsuran,
               upper(COALESCE(jk.bunga_per, '')) = 'ANUITAS' AS anuitas,
               COALESCE(jk.pakai_agunan, false) AS pakai_agunan,
               a.nik, a.jns_kelamin, a.status, a.alamat, a.kota, a.hp, a.telp_rmh, a.bank_nama, a.bank_no_rek, a.bank_atas_nama, a.grade,
               ad.no_ktp_sim AS no_ktp, ad.jabatan, ad.rp_gaji_pokok,
               k.plant, k.deptname, k.sectname, k.joindate::text AS joindate, k.tgl_lahir::text AS tgl_lahir,
               u.id AS akun_id, u.email AS email_akun,
               CASE WHEN COALESCE(btrim(u.email), '') = '' THEN 'kosong'
                    WHEN EXISTS (SELECT 1 FROM app_user_email_verif v WHERE v.app_user_id = u.id AND v.email = lower(btrim(u.email)) AND v.terverifikasi_pada IS NOT NULL) THEN 'ya' ELSE 'belum' END AS status_email
          FROM pengajuan_pinjaman pp JOIN anggota a ON a.id = pp.anggota_id
          LEFT JOIN LATERAL (SELECT id, email FROM app_user WHERE anggota_id = a.id ORDER BY id LIMIT 1) u ON true
          LEFT JOIN jenis_kredit jk ON jk.id = pp.jenis_kredit_id
          LEFT JOIN karyawan_mattel k ON k.id = a.karyawan_mattel_id
          LEFT JOIN LATERAL (SELECT no_ktp_sim, jabatan, rp_gaji_pokok FROM anggota_detail WHERE anggota_id = a.id ORDER BY id DESC LIMIT 1) ad ON true
         WHERE pp.id = $1`, [id])
    return p ?? null
}

export interface AgunanPengajuan {
    id: number
    pengajuan_id: number
    tujuan: string | null
    rencana_penggunaan: string | null
    penghasilan_bersih: number
    kewajiban_lain: number
    dsr_persen: number | null
    jenis_sertifikat: string | null
    no_sertifikat: string | null
    atas_nama: string | null
    hubungan_pemilik: string | null
    shgb_berlaku_sampai: string | null
    alamat_agunan: string | null
    luas_tanah: number | null
    luas_bangunan: number | null
    nilai_pasar: number | null
    nilai_maks_ltv: number | null
    penilai: string | null
    tgl_penilaian: string | null
    tahap: string
    no_apht: string | null
    tgl_apht: string | null
    notaris: string | null
    biaya_pengikatan: number
    premi_asuransi: number
    catatan_analis: string | null
}

export async function agunanUntukPengajuan(pengajuanId: number): Promise<AgunanPengajuan | null> {
    const [a] = await query<AgunanPengajuan>(
        `SELECT id, pengajuan_id, tujuan, rencana_penggunaan, penghasilan_bersih, kewajiban_lain, dsr_persen,
                jenis_sertifikat, no_sertifikat, atas_nama, hubungan_pemilik, shgb_berlaku_sampai::text AS shgb_berlaku_sampai,
                alamat_agunan, luas_tanah, luas_bangunan, nilai_pasar, nilai_maks_ltv, penilai,
                tgl_penilaian::text AS tgl_penilaian, tahap, no_apht, tgl_apht::text AS tgl_apht,
                notaris, biaya_pengikatan, premi_asuransi, catatan_analis
           FROM pinjaman_agunan
          WHERE pengajuan_id = $1`,
        [pengajuanId],
    )
    return a ?? null
}
