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

const SYARAT_PERNAH_PWA = `(
    u.pwa_terakhir IS NOT NULL
    OR u.pwa_terpasang = true
    OR EXISTS (SELECT 1 FROM app_user_intro i WHERE i.app_user_id = u.id)
    OR EXISTS (SELECT 1 FROM pengguna_aktif pa WHERE pa.kanal = 'pwa' AND pa.pengguna_id = u.id)
    OR EXISTS (SELECT 1 FROM log_aktivitas l WHERE l.kanal = 'pwa' AND l.pengguna_id = u.id)
)`

export const penggunaOnline = () => query<BarisOnline>(
    `SELECT kanal, pengguna_id, nama, kode, halaman, perangkat, EXTRACT(EPOCH FROM now() - terakhir)::int AS detik
       FROM pengguna_aktif WHERE terakhir > now() - make_interval(mins => $1) ORDER BY kanal, terakhir DESC`, [MENIT_ONLINE])

/** Jumlah anggota yang sudah install PWA vs sudah menggunakan aplikasi lewat browser tetapi belum install. */
export const ringkasPwa = async () => {
    const [r] = await query<{ terpasang: number; belum_install: number }>(
        `SELECT COUNT(*) FILTER (WHERE u.pwa_terpasang = true)::int AS terpasang,
                COUNT(*) FILTER (WHERE u.pwa_terpasang = false)::int AS belum_install
           FROM app_user u
          WHERE ${SYARAT_PERNAH_PWA}`,
    )
    return { terpasang: r?.terpasang ?? 0, belumInstall: r?.belum_install ?? 0 }
}

/** Daftar anggota yang sudah menggunakan PWA, dipisahkan menurut status sudah install (standalone) atau belum. */
export function daftarPenggunaPwa(terpasang: boolean, cari = "") {
    const params: unknown[] = [terpasang]
    let filterCari = ""
    if (cari) {
        params.push(`%${cari}%`)
        const idx = `$${params.length}`
        filterCari = ` AND (COALESCE(a.nama, u.username) ILIKE ${idx} OR u.username ILIKE ${idx} OR COALESCE(a.kode_agt, '') ILIKE ${idx} OR COALESCE(a.nik, '') ILIKE ${idx} OR COALESCE(u.pwa_perangkat, '') ILIKE ${idx})`
    }
    return query<BarisPenggunaPwa>(`
        SELECT u.id::int, u.username, COALESCE(a.nama, u.username) AS nama, a.kode_agt, a.nik,
               COALESCE(u.pwa_perangkat, (SELECT pa.perangkat FROM pengguna_aktif pa WHERE pa.kanal = 'pwa' AND pa.pengguna_id = u.id LIMIT 1)) AS perangkat,
               u.pwa_terpasang AS terpasang,
               to_char(u.pwa_terpasang_pada ${JKT}, 'YYYY-MM-DD HH24:MI') AS terpasang_pada,
               to_char(
                   COALESCE(
                       u.pwa_terakhir,
                       (SELECT pa.terakhir FROM pengguna_aktif pa WHERE pa.kanal = 'pwa' AND pa.pengguna_id = u.id LIMIT 1),
                       (SELECT MAX(l.waktu) FROM log_aktivitas l WHERE l.kanal = 'pwa' AND l.pengguna_id = u.id),
                       (SELECT i.dilihat_pada FROM app_user_intro i WHERE i.app_user_id = u.id LIMIT 1)
                   ) ${JKT},
                   'YYYY-MM-DD HH24:MI'
               ) AS terakhir_aktif,
               EXISTS (SELECT 1 FROM app_user_push p WHERE p.app_user_id = u.id) AS push_aktif
          FROM app_user u
          LEFT JOIN anggota a ON a.id = u.anggota_id
         WHERE ${SYARAT_PERNAH_PWA} AND u.pwa_terpasang = $1${filterCari}
         ORDER BY COALESCE(
             u.pwa_terakhir,
             (SELECT pa.terakhir FROM pengguna_aktif pa WHERE pa.kanal = 'pwa' AND pa.pengguna_id = u.id LIMIT 1),
             (SELECT MAX(l.waktu) FROM log_aktivitas l WHERE l.kanal = 'pwa' AND l.pengguna_id = u.id),
             (SELECT i.dilihat_pada FROM app_user_intro i WHERE i.app_user_id = u.id LIMIT 1)
         ) DESC NULLS LAST, u.id DESC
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
