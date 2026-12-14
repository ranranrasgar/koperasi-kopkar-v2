"use client"

import { useEffect, useRef, useState } from "react"
import { Camera, CircleCheckBig, LoaderCircle, MapPin, TriangleAlert } from "lucide-react"
import { absenSelfieAction, type HasilAbsen } from "../../aksi"

type Posisi = { lat: number; lng: number; akurasi: number }

/** Lebar maksimal foto selfie yang dikirim; dikompres JPEG supaya kecil (±50-100 KB) di sinyal lemah. */
const LEBAR = 480

/**
 * Absen selfie + lokasi. Kamera depan dibuka langsung di halaman (bukan pemilih file, jadi tidak bisa memakai foto lama),
 * lokasi dipantau selama kamera terbuka supaya akurasinya membaik. Waktu absen dan pemeriksaan radius ada di server.
 */
export function AbsenSelfie({ label }: { label: string }) {
    const video = useRef<HTMLVideoElement>(null)
    const aliran = useRef<MediaStream | null>(null)
    const pantau = useRef<number | null>(null)
    const [buka, setBuka] = useState(false)
    const [posisi, setPosisi] = useState<Posisi | null>(null)
    const [galat, setGalat] = useState("")
    const [kirim, setKirim] = useState(false)
    const [hasil, setHasil] = useState<HasilAbsen | null>(null)

    const tutup = () => {
        aliran.current?.getTracks().forEach((t) => t.stop())
        aliran.current = null
        if (pantau.current !== null) navigator.geolocation.clearWatch(pantau.current)
        pantau.current = null
        setBuka(false)
    }
    useEffect(() => tutup, [])

    const mulai = async () => {
        setGalat(""); setHasil(null); setPosisi(null)
        if (!navigator.mediaDevices?.getUserMedia || !navigator.geolocation) {
            setGalat("HP/browser ini tidak mendukung kamera atau lokasi. Pakai Chrome terbaru.")
            return
        }
        pantau.current = navigator.geolocation.watchPosition(
            (p) => setPosisi({ lat: p.coords.latitude, lng: p.coords.longitude, akurasi: p.coords.accuracy }),
            (e) => setGalat(e.code === e.PERMISSION_DENIED ? "Izin lokasi ditolak. Izinkan lokasi untuk aplikasi ini di pengaturan browser." : "Lokasi belum terbaca. Nyalakan GPS lalu coba lagi."),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 })
        try {
            aliran.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } }, audio: false })
            setBuka(true)
        } catch {
            tutup()
            setGalat("Kamera tidak bisa dibuka. Izinkan kamera untuk aplikasi ini di pengaturan browser.")
        }
    }
    useEffect(() => {
        if (buka && video.current && aliran.current) video.current.srcObject = aliran.current
    }, [buka])

    const ambil = async () => {
        const v = video.current
        if (!v || !posisi || !v.videoWidth) return
        const skala = Math.min(1, LEBAR / v.videoWidth)
        const c = document.createElement("canvas")
        c.width = Math.round(v.videoWidth * skala); c.height = Math.round(v.videoHeight * skala)
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height)
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.7))
        if (!blob) { setGalat("Foto gagal diambil. Coba lagi."); return }
        const f = new FormData()
        f.set("foto", blob, "selfie.jpg")
        f.set("lat", String(posisi.lat)); f.set("lng", String(posisi.lng)); f.set("akurasi", String(posisi.akurasi))
        setKirim(true)
        try {
            const h = await absenSelfieAction(f)
            setHasil(h)
            if (h.ok) tutup()
        } catch {
            setHasil({ ok: false, error: "Tidak ada koneksi. Periksa internet lalu coba lagi." })
        } finally {
            setKirim(false)
        }
    }

    if (hasil?.ok) {
        return (
            <div role="status" className="rounded-[var(--radius-kartu)] border border-garis bg-permukaan p-6 text-center">
                <CircleCheckBig size={40} strokeWidth={1.5} className={`mx-auto ${hasil.jenis === "sudah" ? "text-tunggu" : "text-masuk"}`} />
                <p className="mt-3 font-semibold">{hasil.pesan}</p>
                <button type="button" onClick={() => window.location.reload()} className="mt-5 inline-flex h-11 items-center rounded-xl border border-garis px-5 text-sm font-semibold">Selesai</button>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            {buka ? (
                <>
                    <div className="relative overflow-hidden rounded-[var(--radius-kartu)] bg-black">
                        <video ref={video} autoPlay playsInline muted className="aspect-[3/4] w-full -scale-x-100 object-cover" />
                    </div>
                    <p className="flex items-center gap-2 text-sm text-redup">
                        <MapPin size={16} strokeWidth={1.75} />
                        {posisi ? <>Lokasi terbaca, akurasi <span className="angka font-semibold text-teks">±{Math.round(posisi.akurasi)} m</span></> : "Membaca lokasi…"}
                    </p>
                    <button type="button" onClick={ambil} disabled={!posisi || kirim}
                        className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-utama text-base font-semibold text-pada-utama disabled:opacity-60">
                        {kirim ? <LoaderCircle size={18} className="animate-spin" /> : <Camera size={18} />}
                        {kirim ? "Menyimpan…" : `Ambil foto & ${label.toLowerCase()}`}
                    </button>
                    <button type="button" onClick={tutup} className="w-full text-sm font-semibold text-redup">Batal</button>
                </>
            ) : (
                <button type="button" onClick={mulai}
                    className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-utama text-base font-semibold text-pada-utama hover:bg-utama-tekan">
                    <Camera size={18} /> {label}
                </button>
            )}
            {(galat || (hasil && !hasil.ok)) && (
                <p role="alert" className="flex gap-2 rounded-xl bg-keluar-lembut px-4 py-3 text-sm font-medium text-keluar">
                    <TriangleAlert size={18} strokeWidth={1.75} className="mt-px shrink-0" />{galat || (hasil && !hasil.ok ? hasil.error : "")}
                </p>
            )}
        </div>
    )
}
