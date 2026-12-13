import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { daftarStatusStaff } from "@kopkar/backend/src/anggota/sasaran.ts"
import { ATURAN_URUT, LABEL_STATUS_PROGRAM } from "@kopkar/backend/src/kupon-umum.ts"
import { daftarKuponProgram, rekapProgram, type Syarat } from "@kopkar/backend/src/kupon.ts"
import { AksiProgram, DaftarAnggotaKupon, DaftarSesi, LaporanProgram, type Sesi } from "@/components/kupon/DetailProgram"
import { FormCard } from "@/components/transaksi/common"
import { bolehAksi, MENU } from "@/config/akses"
import { pool, query } from "@/lib/db"
import { wajibIzin } from "@/lib/operator"

export default async function DetailProgramKuponPage(props: { params: Promise<{ id: string }> }) {
    const o = await wajibIzin("/dashboard/kupon/[id]") // layout tidak dijalankan ulang pada navigasi antarhalaman
    const id = Number((await props.params).id)
    if (!Number.isInteger(id) || id <= 0) notFound()
    const [p] = await query<{
        id: number; nama: string; hadiah: string; status: string; tglDari: string; tglSampai: string; tglKedaluwarsa: string
        syarat: Syarat; aturanUrut: string; gambar: string | null; alasanBatal: string | null; diterbitkan: string | null
    }>(`SELECT p.id, p.nama, p.hadiah, p.status, to_char(p.tgl_dari, 'YYYY-MM-DD') AS "tglDari", to_char(p.tgl_sampai, 'YYYY-MM-DD') AS "tglSampai",
               to_char(p.tgl_kedaluwarsa, 'YYYY-MM-DD') AS "tglKedaluwarsa", p.syarat, p.aturan_urut AS "aturanUrut", g.token AS gambar,
               p.alasan_batal AS "alasanBatal",
               CASE WHEN p.diterbitkan_pada IS NULL THEN NULL ELSE to_char(p.diterbitkan_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') || ' oleh ' || p.diterbitkan_oleh END AS diterbitkan
          FROM kupon_program p LEFT JOIN pengumuman_gambar g ON g.id = p.gambar_id WHERE p.id = $1`, [id])
    if (!p) notFound()
    const [sesi, rekap, kupon, status] = await Promise.all([
        query<Sesi>(`SELECT id, nama, to_char(tanggal, 'YYYY-MM-DD') AS tanggal, to_char(jam_mulai, 'HH24:MI') AS "jamMulai",
                            to_char(jam_selesai, 'HH24:MI') AS "jamSelesai", lokasi, warna, kuota, urut
                       FROM kupon_sesi WHERE program_id = $1 ORDER BY urut, id`, [id]),
        rekapProgram(pool, id), daftarKuponProgram(pool, id), daftarStatusStaff(pool),
    ])
    const izin = (["tambah", "ubah", "hapus"] as const).reduce((a, x) => ({ ...a, [x]: bolehAksi(o.izin, o.aksiTolak, [MENU.programKupon], x) }), { tambah: false, ubah: false, hapus: false })
    const syarat = [
        p.syarat.sumber?.length ? `sumber ${p.syarat.sumber.join(", ")}` : "semua sumber pinjaman",
        p.syarat.plafonMin ? `plafon ≥ Rp ${Number(p.syarat.plafonMin).toLocaleString("id-ID")}` : null,
        p.syarat.statusStaff?.length ? `status ${p.syarat.statusStaff.join(", ")}` : null,
    ].filter(Boolean).join("; ")
    return (
        <div className="max-w-6xl space-y-6">
            <Link href="/dashboard/kupon" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"><ArrowLeft className="h-4 w-4" /> Program Kupon</Link>
            <FormCard title={`${p.nama} · ${LABEL_STATUS_PROGRAM[p.status] ?? p.status}`}
                description={`Hadiah: ${p.hadiah}. Pinjaman cair ${p.tglDari} s.d. ${p.tglSampai} (${syarat}). Dibagi menurut ${ATURAN_URUT[p.aturanUrut as keyof typeof ATURAN_URUT] ?? p.aturanUrut}. Kupon berlaku sampai ${p.tglKedaluwarsa}.${p.diterbitkan ? ` Diterbitkan ${p.diterbitkan}.` : ""}${p.alasanBatal ? ` Alasan batal: ${p.alasanBatal}.` : ""}`}>
                <AksiProgram program={p} rekap={rekap.sesi} opsiStatus={status.map((s) => s.nama)} izin={izin} />
            </FormCard>
            <FormCard title="Sesi penukaran" description="Warna kupon mengikuti sesi. Kuota membatasi pembagian otomatis; geseran manual boleh melebihinya (ditandai merah).">
                <DaftarSesi programId={id} status={p.status} sesi={sesi} rekap={rekap.sesi} izin={izin} />
            </FormCard>
            <FormCard title="Anggota penerima" description={p.status === "draf" ? "Hasil Saring & Bagi. Periksa, geser bila perlu, lalu Terbitkan." : "Kupon yang sudah terbit. Geser atau batalkan kupon yang belum ditukar; anggota diberi tahu."}>
                <DaftarAnggotaKupon programId={id} status={p.status} sesi={sesi} kupon={kupon} izin={izin} />
            </FormCard>
            <FormCard title="Laporan" description="Rekap per sesi; cetak daftar sebagai cadangan di lokasi penukaran.">
                <LaporanProgram nama={p.nama} rekap={rekap.sesi} kupon={kupon} />
            </FormCard>
        </div>
    )
}
