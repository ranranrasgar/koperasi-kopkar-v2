import "server-only"
import { query } from "@/lib/db"

const JKT = "AT TIME ZONE 'Asia/Jakarta'"

export interface BarisAbsensi { id: string; tanggal: string; kode_agt: string; nik: string | null; nama: string; masuk: string; pulang: string | null }

/** Absensi staff pada rentang tanggal, terbaru dulu. */
export function daftarAbsensi(dari: string, sampai: string) {
    return query<BarisAbsensi>(
        `SELECT s.id, to_char(s.tanggal, 'YYYY-MM-DD') AS tanggal, a.kode_agt, a.nik, a.nama,
                to_char(s.masuk ${JKT}, 'HH24:MI') AS masuk, to_char(s.pulang ${JKT}, 'HH24:MI') AS pulang
           FROM absensi_staff s JOIN anggota a ON a.id = s.anggota_id
          WHERE s.tanggal BETWEEN $1 AND $2
          ORDER BY s.tanggal DESC, s.masuk DESC`, [dari, sampai])
}

export interface BarisAbsenKaryawan {
    id: string; tanggal: string; kode: string; nama: string; masuk: string; pulang: string | null
    masuk_sumber: string; pulang_sumber: string | null; masuk_jarak_m: number | null; pulang_jarak_m: number | null
    telat_menit: number; tanda: string[]; ditinjau_oleh: string | null; foto_masuk: boolean; foto_pulang: boolean
}

/** Absensi aplikasi karyawan (selfie / QR karyawan) pada rentang tanggal, terbaru dulu; [] bila tabel belum dipasang. */
export async function daftarAbsenKaryawan(dari: string, sampai: string) {
    try {
        return await query<BarisAbsenKaryawan>(
            `SELECT s.id, to_char(s.tanggal, 'YYYY-MM-DD') AS tanggal, k.kode, k.nama,
                    to_char(s.masuk ${JKT}, 'HH24:MI') AS masuk, to_char(s.pulang ${JKT}, 'HH24:MI') AS pulang,
                    s.masuk_sumber, s.pulang_sumber, s.masuk_jarak_m, s.pulang_jarak_m, s.telat_menit, s.tanda, s.ditinjau_oleh,
                    EXISTS (SELECT 1 FROM absensi_karyawan_foto f WHERE f.absensi_id = s.id AND f.jenis = 'masuk') AS foto_masuk,
                    EXISTS (SELECT 1 FROM absensi_karyawan_foto f WHERE f.absensi_id = s.id AND f.jenis = 'pulang') AS foto_pulang
               FROM absensi_karyawan s JOIN karyawan k ON k.id = s.karyawan_id
              WHERE s.tanggal BETWEEN $1 AND $2
              ORDER BY s.tanggal DESC, s.masuk DESC`, [dari, sampai])
    } catch (e) {
        if ((e as { code?: string }).code === "42P01") return []
        throw e
    }
}
