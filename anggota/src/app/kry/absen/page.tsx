import type { Metadata } from "next"
import { absenHariIni, bacaPengaturanAbsen } from "@kopkar/backend/src/karyawan/absensi.ts"
import { TombolQr } from "@/components/TombolQr"
import { Baris, Kartu, Kepala } from "@/components/ui"
import { pool } from "@/lib/db"
import { wajibKaryawan } from "@/lib/karyawan"
import { buatQrKaryawanAction } from "../aksi"
import { AbsenSelfie } from "./AbsenSelfie"

export const metadata: Metadata = { title: "Absen" }

/** Absen masuk/pulang: selfie + lokasi di area kantor, atau QR yang dipindai petugas di admin. */
export default async function AbsenPage() {
    const k = await wajibKaryawan()
    const [hari, atur] = await Promise.all([absenHariIni(pool, k.id), bacaPengaturanAbsen(pool)])
    const label = !hari ? "Absen masuk" : !hari.pulang ? "Absen pulang" : null
    return (
        <main className="mx-auto w-full max-w-md px-5 pb-10">
            <Kepala judul="Absen" sub={`Jam masuk ${atur.jamMasuk}`} kembali="/beranda" />
            <Kartu className="px-5">
                <dl className="divide-y divide-garis">
                    <Baris label="Masuk hari ini" nilai={hari ? `${hari.masuk}${hari.telat_menit ? ` (telat ${hari.telat_menit} menit)` : ""}` : "Belum"} />
                    <Baris label="Pulang" nilai={hari?.pulang ?? "Belum"} />
                </dl>
            </Kartu>
            <div className="mt-6 space-y-3">
                {label ? <AbsenSelfie label={label} /> : <p className="text-center text-sm text-redup">Absen hari ini sudah lengkap.</p>}
                {label && (
                    <>
                        <p className="pt-2 text-center text-xs text-redup">Absen hanya bisa dari area kantor. Bila kamera atau lokasi bermasalah, minta petugas memindai QR absen Anda.</p>
                        <TombolQr nama={`${k.kode} · ${k.nama}`} aksi={buatQrKaryawanAction} judul="QR absen" petunjuk="Tunjukkan ke petugas (Scan Absen)." label="QR absen" />
                    </>
                )}
            </div>
        </main>
    )
}
