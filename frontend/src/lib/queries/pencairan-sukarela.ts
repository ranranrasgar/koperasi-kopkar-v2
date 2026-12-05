import "server-only"
import { query } from "@/lib/db"
import { KODE_SUKARELA, type StatusPencairanSukarela } from "@kopkar/backend/src/anggota/pencairan-sukarela.ts"

export interface BarisPengajuanSukarela {
    id: number
    anggota_id: number
    kode_agt: string
    nik: string | null
    nama: string
    jumlah: number
    saldo_sukarela: number
    keterangan: string | null
    bank_nama: string | null
    bank_no_rek: string | null
    bank_atas_nama: string | null
    status: StatusPencairanSukarela
    alasan_tolak: string | null
    diproses_oleh: string | null
    diproses_pada: string | null
    dicairkan_oleh: string | null
    dicairkan_pada: string | null
    tgl_cair: string | null
    no_bukti: string | null
    dibuat_pada: string
}

export interface RingkasStatusSukarela {
    menunggu: number
    siap_cair: number
    cair: number
    ditolak: number
    semua: number
}

export async function ringkasStatusSukarela(): Promise<RingkasStatusSukarela> {
    const rows = await query<{ status: StatusPencairanSukarela; n: number }>(
        `SELECT status, COUNT(*)::int AS n FROM pengajuan_pencairan_sukarela GROUP BY status`,
    )
    const m = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<StatusPencairanSukarela, number>>
    const menunggu = m.menunggu ?? 0
    const siap_cair = m.siap_cair ?? 0
    const cair = m.cair ?? 0
    const ditolak = m.ditolak ?? 0
    return { menunggu, siap_cair, cair, ditolak, semua: menunggu + siap_cair + cair + ditolak }
}

export async function daftarPengajuanSukarela(opts: { status?: string; search?: string; limit?: number } = {}): Promise<BarisPengajuanSukarela[]> {
    const conds: string[] = []
    const params: unknown[] = []
    if (opts.status && ["menunggu", "siap_cair", "cair", "ditolak"].includes(opts.status)) {
        params.push(opts.status)
        conds.push(`p.status = $${params.length}`)
    }
    const q = (opts.search ?? "").trim()
    if (q) {
        params.push(`%${q}%`)
        const idx = `$${params.length}`
        conds.push(`(a.nama ILIKE ${idx} OR p.kode_agt ILIKE ${idx} OR a.nik ILIKE ${idx} OR COALESCE(p.bank_no_rek, a.bank_no_rek, '') ILIKE ${idx} OR COALESCE(p.no_bukti, '') ILIKE ${idx})`)
    }
    const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500)
    params.push(limit)
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : ""
    return query<BarisPengajuanSukarela>(`
        SELECT p.id::int, p.anggota_id::int, p.kode_agt, a.nik, a.nama,
               p.jumlah::float8 AS jumlah,
               COALESCE((
                   SELECT SUM(s.rp_setoran - s.rp_pengambilan)
                     FROM simpanan s JOIN jenis_simpanan j ON j.id = s.jenis_simpanan_id
                    WHERE s.anggota_id = p.anggota_id AND j.kode_simpanan = '${KODE_SUKARELA}'
               ), 0)::float8 AS saldo_sukarela,
               p.keterangan,
               COALESCE(NULLIF(p.bank_nama, ''), a.bank_nama) AS bank_nama,
               COALESCE(NULLIF(p.bank_no_rek, ''), a.bank_no_rek) AS bank_no_rek,
               COALESCE(NULLIF(p.bank_atas_nama, ''), a.bank_atas_nama) AS bank_atas_nama,
               p.status, p.alasan_tolak,
               p.diproses_oleh, to_char(p.diproses_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS diproses_pada,
               p.dicairkan_oleh, to_char(p.dicairkan_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS dicairkan_pada,
               p.tgl_cair::text, p.no_bukti,
               to_char(p.dibuat_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS dibuat_pada
          FROM pengajuan_pencairan_sukarela p
          JOIN anggota a ON a.id = p.anggota_id
          ${where}
         ORDER BY p.id DESC
         LIMIT $${params.length}
    `, params)
}
