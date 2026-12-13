import { daftarStatusStaff } from "@kopkar/backend/src/anggota/sasaran.ts"
import { DaftarProgram, type BarisProgram } from "@/components/kupon/DaftarProgram"
import { FormCard } from "@/components/transaksi/common"
import { bolehAksi, MENU } from "@/config/akses"
import { pool, query } from "@/lib/db"
import { wajibIzin } from "@/lib/operator"

export default async function ProgramKuponPage() {
    const o = await wajibIzin("/dashboard/kupon") // layout tidak dijalankan ulang pada navigasi antarhalaman
    const [daftar, status] = await Promise.all([
        query<BarisProgram>(
            `SELECT p.id, p.nama, p.status, to_char(p.tgl_dari, 'YYYY-MM-DD') AS "tglDari", to_char(p.tgl_sampai, 'YYYY-MM-DD') AS "tglSampai",
                    to_char(p.tgl_kedaluwarsa, 'YYYY-MM-DD') AS "tglKedaluwarsa", p.hadiah, p.syarat, p.aturan_urut AS "aturanUrut", g.token AS gambar,
                    (SELECT count(*) FROM kupon_sesi s WHERE s.program_id = p.id)::int AS sesi,
                    (SELECT count(*) FROM kupon k WHERE k.program_id = p.id AND k.status IN ('draf', 'aktif', 'ditukar'))::int AS kupon,
                    (SELECT count(*) FROM kupon k WHERE k.program_id = p.id AND k.status = 'ditukar')::int AS ditukar
               FROM kupon_program p LEFT JOIN pengumuman_gambar g ON g.id = p.gambar_id ORDER BY p.id DESC`),
        daftarStatusStaff(pool),
    ])
    const izin = (["tambah", "ubah", "hapus"] as const).reduce((a, x) => ({ ...a, [x]: bolehAksi(o.izin, o.aksiTolak, [MENU.programKupon], x) }), { tambah: false, ubah: false, hapus: false })
    return (
        <div className="max-w-5xl space-y-6">
            <FormCard title="Program Kupon" description="Kupon hadiah untuk anggota yang mencairkan pinjaman dalam periode tertentu. Buat program, tambahkan sesi penukaran (warna kupon per sesi), Saring & Bagi, periksa, lalu Terbitkan: anggota menerima notifikasi dan kupon di aplikasi.">
                <DaftarProgram daftar={daftar} opsiStatus={status.map((s) => s.nama)} izin={izin} />
            </FormCard>
        </div>
    )
}
