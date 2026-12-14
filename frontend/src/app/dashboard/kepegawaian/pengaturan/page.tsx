import { FormCard } from "@/components/transaksi/common"
import { FormEdit, type FieldSpec } from "@/components/master/FormEdit"
import { DaftarEdit } from "@/components/master/DaftarEdit"
import { simpanLokasiAbsenAction, simpanPengaturanAbsenAction, simpanPengaturanGajiAction } from "@/app/actions/gaji"
import { pool } from "@/lib/db"
import { formatAngka } from "@/lib/format"
import { ringkasTer } from "@/lib/queries/gaji"
import { wajibIzin } from "@/lib/operator"
import { bacaPengaturanGaji, LABEL_PENGATURAN } from "@kopkar/backend/src/gaji/pengaturan.ts"
import type { PengaturanGaji } from "@kopkar/backend/src/gaji/hitung.ts"
import { bacaPengaturanAbsen, daftarLokasi } from "@kopkar/backend/src/karyawan/absensi.ts"

export const dynamic = "force-dynamic"

const PETUNJUK: Partial<Record<keyof PengaturanGaji, string>> = {
    tanggalAwal: "Periode Oktober = tanggal ini September s/d sehari sebelumnya Oktober (Excel: 23).",
    pembagiHarian: "Potongan tidak hadir = hari / pembagi x upah (Excel: 30).",
    pembagiLembur: "Upah lembur per jam = jml. upah / pembagi (Excel: 173).",
    hariKerjaSeminggu: "6 atau 5: menentukan bobot lembur di hari istirahat.",
    jhtPersen: "Dasar jml. upah. Excel 2015: 2%.",
    jpPersen: "Dasar jml. upah. 0 bila tidak ikut JP. Excel 2015: tidak ada.",
    kesPersen: "Dasar jml. upah. Excel 2015: 0,5%.",
    premiPerusahaanPersen: "Dasar gaji. Tidak memotong gaji, tetapi masuk bruto PPh 21.",
    kesPerusahaanPersen: "Dasar jml. upah. Tidak memotong gaji, tetapi masuk bruto PPh 21.",
}
const FIELD_ABSEN: FieldSpec[] = [
    { name: "jamMasuk", label: "Jam masuk", type: "time", required: true, hint: "Dasar keterlambatan (hanya dicatat, tidak memotong gaji)." },
    { name: "toleransiMenit", label: "Toleransi telat (menit)", type: "number", required: true, hint: "Masuk sampai jam masuk + toleransi tidak dicatat telat." },
    { name: "akurasiMaksM", label: "Akurasi lokasi maksimal (m)", type: "number", required: true, hint: "Absen ditolak bila GPS HP kurang akurat dari ini. Saran: 100." },
    { name: "simpanFotoHari", label: "Lama simpan foto selfie (hari)", type: "number", required: true, hint: "Foto absen bertanda yang belum ditinjau tetap disimpan sampai ditinjau." },
]
const FIELD_LOKASI: FieldSpec[] = [
    { name: "nama", label: "Nama lokasi", required: true },
    { name: "radius_m", label: "Radius (meter)", type: "number", required: true, hint: "Absen di luar radius ditolak. 10 sampai 5000." },
    { name: "lat", label: "Latitude", required: true, hint: "Dari Google Maps: tekan lama titik kantor, salin angka pertama (mis. -6.123456)." },
    { name: "lng", label: "Longitude", required: true, hint: "Angka kedua dari Google Maps (mis. 106.123456)." },
    { name: "aktif", label: "Aktif", type: "checkbox" },
]
const NAMA_KATEGORI: Record<string, string> = { A: "TK/0, TK/1, K/0", B: "TK/2, TK/3, K/1, K/2", C: "K/3" }

export default async function PengaturanGajiPage() {
    await wajibIzin("/dashboard/kepegawaian/pengaturan") // layout tidak dijalankan ulang pada navigasi antarhalaman
    const [p, ter, absen, lokasi] = await Promise.all([bacaPengaturanGaji(pool), ringkasTer(), bacaPengaturanAbsen(pool),
        daftarLokasi(pool).catch((e) => { if ((e as { code?: string }).code === "42P01") return null; throw e })])
    const fields: FieldSpec[] = (Object.keys(LABEL_PENGATURAN) as (keyof PengaturanGaji)[]).map((k) => (
        k === "hariKerjaSeminggu"
            ? { name: k, label: LABEL_PENGATURAN[k], type: "select", required: true, hint: PETUNJUK[k], options: [{ value: "6", label: "6 hari" }, { value: "5", label: "5 hari" }] }
            : { name: k, label: LABEL_PENGATURAN[k], type: "number", required: true, hint: PETUNJUK[k], step: k.endsWith("Persen") ? "0.01" : "1" }))
    return (
        <div className="space-y-6">
            <FormCard title="Pengaturan Gaji" description="Dasar hitung penggajian karyawan koperasi. Periksa persen BPJS dengan bendahara; perubahan berlaku untuk hitungan berikutnya, slip yang sudah final tidak berubah.">
                <FormEdit fields={fields} nilai={Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)]))} aksi={simpanPengaturanGajiAction} kolom={3} />
            </FormCard>
            <FormCard title="Absensi aplikasi karyawan" description="Absen selfie + lokasi dari aplikasi karyawan (kry.). Absen di luar radius lokasi aktif ditolak.">
                <FormEdit fields={FIELD_ABSEN} nilai={Object.fromEntries(Object.entries(absen).map(([k, v]) => [k, String(v)]))} aksi={simpanPengaturanAbsenAction} kolom={2} />
            </FormCard>
            {lokasi ? (
                <DaftarEdit title="Lokasi Absen" description="Titik kantor tempat karyawan boleh absen. Nonaktifkan lokasi yang tidak dipakai lagi."
                    kolom={[{ key: "nama", label: "Nama" }, { key: "lat", label: "Latitude" }, { key: "lng", label: "Longitude" },
                        { key: "radius_m", label: "Radius (m)", align: "right" }, { key: "aktif", label: "Aktif", align: "center", format: "ya" }]}
                    baris={lokasi.map((l) => ({ ...l }))} fields={FIELD_LOKASI} fieldsBaru={[]} nilaiBaru={{ aktif: true, radius_m: 100 }} aksi={simpanLokasiAbsenAction} />
            ) : <p className="text-sm text-amber-700">Tabel lokasi absen belum dipasang. Jalankan <code>npm run anggota:pasang</code> di server.</p>}
            <FormCard title="Tarif PPh 21 (TER)" description="Tarif efektif rata-rata bulanan PMK 168/2023, berlaku Januari s/d November. PPh = tarif x bruto bulanan (gaji kotor + premi BPJS yang dibayar koperasi), dibulatkan ke bawah.">
                <table className="w-full text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                        <tr><th className="px-3 py-2 text-left">Kategori</th><th className="px-3 py-2 text-left">Status PTKP</th><th className="px-3 py-2 text-right">Baris tarif</th><th className="px-3 py-2 text-right">Mulai kena pajak (bruto/bulan)</th></tr>
                    </thead>
                    <tbody>
                        {ter.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">Tabel TER kosong; jalankan npm run anggota:pasang.</td></tr>}
                        {ter.map((t) => (
                            <tr key={t.kategori} className="border-t">
                                <td className="px-3 py-1.5 font-semibold">{t.kategori}</td>
                                <td className="px-3 py-1.5">{NAMA_KATEGORI[t.kategori]}</td>
                                <td className="px-3 py-1.5 text-right tabular-nums">{t.baris}</td>
                                <td className="px-3 py-1.5 text-right tabular-nums">Rp {formatAngka(Number(t.batas_kena))}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </FormCard>
        </div>
    )
}
