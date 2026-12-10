import { MENIT_ONLINE } from "@kopkar/backend/src/aktivitas.ts"
import { query } from "@/lib/db"

const JKT = "AT TIME ZONE 'Asia/Jakarta'"
export const BATAS_RIWAYAT = 5000

export interface BarisOnline { kanal: string; pengguna_id: number; nama: string; kode: string | null; halaman: string | null; perangkat: string | null; detik: number }
export interface BarisLog { id: number; waktu: string; kanal: string; nama: string; aksi: string; modul: string | null; ket: string | null }
export interface FilterLog { dari: string; sampai: string; kanal: string; aksi: string; cari: string }
export interface BarisPenggunaPwa {
    id: number
    username: string
    nama: string
    kode_agt: string | null
    nik: string | null
    perangkat: string | null
    terpasang: boolean
    terpasang_pada: string | null
    terakhir_aktif: string | null
    push_aktif: boolean
}

export interface BarisBelumPakaiPwa {
    anggota_id: number
    kode_agt: string
    nik: string | null
    nama: string
    username: string | null
    email: string | null
    punya_akun: boolean
    status_akun: string | null
}

const CTE_LOG_PWA = `
    log_pwa AS (
        SELECT pengguna_id, MAX(waktu) AS waktu
          FROM log_aktivitas
         WHERE kanal = 'pwa' AND pengguna_id IS NOT NULL
         GROUP BY pengguna_id
    )`

export const penggunaOnline = () => query<BarisOnline>(
    `SELECT kanal, pengguna_id, nama, kode, halaman, perangkat, EXTRACT(EPOCH FROM now() - terakhir)::int AS detik
       FROM pengguna_aktif WHERE terakhir > now() - make_interval(mins => $1) ORDER BY kanal, terakhir DESC`, [MENIT_ONLINE])

/** Jumlah anggota yang sudah install PWA, pakai web belum install, dan anggota aktif yang belum pernah memakai aplikasi. */
export const ringkasPwa = async () => {
    const [r] = await query<{ terpasang: number; belum_install: number; belum_pakai: number }>(
        `WITH ${CTE_LOG_PWA},
              pwa_user AS (
                  SELECT u.id, u.anggota_id, u.pwa_terpasang
                    FROM app_user u
                    LEFT JOIN app_user_intro i ON i.app_user_id = u.id
                    LEFT JOIN pengguna_aktif pa ON pa.kanal = 'pwa' AND pa.pengguna_id = u.id
                    LEFT JOIN log_pwa lp ON lp.pengguna_id = u.id
                   WHERE u.pwa_terakhir IS NOT NULL
                      OR u.pwa_terpasang = true
                      OR i.app_user_id IS NOT NULL
                      OR pa.pengguna_id IS NOT NULL
                      OR lp.pengguna_id IS NOT NULL
              )
         SELECT (SELECT COUNT(*) FILTER (WHERE pwa_terpasang = true)::int FROM pwa_user) AS terpasang,
                (SELECT COUNT(*) FILTER (WHERE pwa_terpasang = false)::int FROM pwa_user) AS belum_install,
                (SELECT COUNT(*)::int FROM anggota a
                  WHERE a.aktif = true
                    AND NOT EXISTS (SELECT 1 FROM pwa_user pu WHERE pu.anggota_id = a.id)) AS belum_pakai`,
    )
    return { terpasang: r?.terpasang ?? 0, belumInstall: r?.belum_install ?? 0, belumPakai: r?.belum_pakai ?? 0 }
}

/** Daftar anggota yang sudah menggunakan PWA, dipisahkan menurut status sudah install (standalone) atau belum. */
export function daftarPenggunaPwa(terpasang: boolean, cari = "") {
    const params: unknown[] = [terpasang]
    let filterCari = ""
    if (cari) {
        params.push(`%${cari}%`)
        const idx = `$${params.length}`
        filterCari = ` AND (COALESCE(a.nama, u.username) ILIKE ${idx} OR u.username ILIKE ${idx} OR COALESCE(a.kode_agt, '') ILIKE ${idx} OR COALESCE(a.nik, '') ILIKE ${idx} OR COALESCE(u.pwa_perangkat, pa.perangkat, '') ILIKE ${idx})`
    }
    return query<BarisPenggunaPwa>(`
        WITH ${CTE_LOG_PWA},
             push_pwa AS (SELECT DISTINCT app_user_id FROM app_user_push),
             kandidat AS (
                 SELECT u.id::int, u.username, COALESCE(a.nama, u.username) AS nama, a.kode_agt, a.nik,
                        COALESCE(u.pwa_perangkat, pa.perangkat) AS perangkat,
                        u.pwa_terpasang AS terpasang,
                        to_char(u.pwa_terpasang_pada ${JKT}, 'YYYY-MM-DD HH24:MI') AS terpasang_pada,
                        COALESCE(u.pwa_terakhir, pa.terakhir, lp.waktu, i.dilihat_pada) AS terakhir_ts,
                        (pp.app_user_id IS NOT NULL) AS push_aktif
                   FROM app_user u
                   LEFT JOIN anggota a ON a.id = u.anggota_id
                   LEFT JOIN pengguna_aktif pa ON pa.kanal = 'pwa' AND pa.pengguna_id = u.id
                   LEFT JOIN app_user_intro i ON i.app_user_id = u.id
                   LEFT JOIN log_pwa lp ON lp.pengguna_id = u.id
                   LEFT JOIN push_pwa pp ON pp.app_user_id = u.id
                  WHERE u.pwa_terpasang = $1
                    AND (u.pwa_terakhir IS NOT NULL OR u.pwa_terpasang = true OR i.app_user_id IS NOT NULL OR pa.pengguna_id IS NOT NULL OR lp.pengguna_id IS NOT NULL)
                    ${filterCari}
             )
        SELECT id, username, nama, kode_agt, nik, perangkat, terpasang, terpasang_pada,
               to_char(terakhir_ts ${JKT}, 'YYYY-MM-DD HH24:MI') AS terakhir_aktif,
               push_aktif
          FROM kandidat
         ORDER BY terakhir_ts DESC NULLS LAST, id DESC
    `, params)
}

/** Daftar anggota aktif yang belum pernah membuka aplikasi anggota (PWA) sama sekali (belum punya akun atau belum pernah login PWA). */
export function daftarAnggotaBelumPakaiPwa(cari = "") {
    const params: unknown[] = []
    let filterCari = ""
    if (cari) {
        params.push(`%${cari}%`)
        const idx = `$${params.length}`
        filterCari = ` AND (a.nama ILIKE ${idx} OR a.kode_agt ILIKE ${idx} OR COALESCE(a.nik, '') ILIKE ${idx} OR COALESCE(u.username, '') ILIKE ${idx} OR COALESCE(u.email, '') ILIKE ${idx})`
    }
    return query<BarisBelumPakaiPwa>(`
        WITH ${CTE_LOG_PWA},
             pwa_user AS (
                 SELECT u.anggota_id
                   FROM app_user u
                   LEFT JOIN app_user_intro i ON i.app_user_id = u.id
                   LEFT JOIN pengguna_aktif pa ON pa.kanal = 'pwa' AND pa.pengguna_id = u.id
                   LEFT JOIN log_pwa lp ON lp.pengguna_id = u.id
                  WHERE u.anggota_id IS NOT NULL
                    AND (u.pwa_terakhir IS NOT NULL OR u.pwa_terpasang = true OR i.app_user_id IS NOT NULL OR pa.pengguna_id IS NOT NULL OR lp.pengguna_id IS NOT NULL)
             )
        SELECT a.id::int AS anggota_id, a.kode_agt, a.nik, a.nama,
               u.username, COALESCE(NULLIF(u.email, ''), NULLIF(a.email, '')) AS email,
               (u.id IS NOT NULL) AS punya_akun, u.status AS status_akun
          FROM anggota a
          LEFT JOIN LATERAL (
              SELECT id, username, email, status
                FROM app_user
               WHERE anggota_id = a.id
               ORDER BY id DESC LIMIT 1
          ) u ON true
         WHERE a.aktif = true
           AND NOT EXISTS (SELECT 1 FROM pwa_user pu WHERE pu.anggota_id = a.id)
           ${filterCari}
         ORDER BY (u.id IS NOT NULL) DESC, a.nama ASC
    `, params)
}

/** Angka kartu ringkasan untuk hari ini (zona Jakarta). */
export const ringkasHariIni = async () => (await query<{ simpan: number; login: number; gagal: number }>(
    `SELECT COUNT(*) FILTER (WHERE aksi = 'simpan')::int AS simpan, COUNT(*) FILTER (WHERE aksi = 'login')::int AS login, COUNT(*) FILTER (WHERE aksi = 'login_gagal')::int AS gagal
       FROM log_aktivitas WHERE waktu >= date_trunc('day', now() ${JKT}) ${JKT}`))[0]

export function riwayatAktivitas(f: FilterLog) {
    const v: unknown[] = [f.dari, f.sampai]
    let where = `(waktu ${JKT})::date BETWEEN $1 AND $2`
    if (f.kanal === "admin") where += " AND kanal = 'admin'"
    if (f.kanal === "anggota") where += " AND kanal <> 'admin'"
    // "Buka halaman" jauh lebih banyak daripada aksi lain, jadi hanya tampil bila dipilih (supaya login dan simpan tidak tenggelam).
    if (f.aksi) { v.push(f.aksi); where += ` AND aksi = $${v.length}` } else where += " AND aksi <> 'buka'"
    if (f.cari) { v.push(`%${f.cari}%`); where += ` AND (nama ILIKE $${v.length} OR modul ILIKE $${v.length} OR ket ILIKE $${v.length})` }
    return query<BarisLog>(
        `SELECT id, to_char(waktu ${JKT}, 'YYYY-MM-DD HH24:MI:SS') AS waktu, kanal, nama, aksi, modul, ket
           FROM log_aktivitas WHERE ${where} ORDER BY id DESC LIMIT ${BATAS_RIWAYAT}`, v)
}
