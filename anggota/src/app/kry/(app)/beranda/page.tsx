import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, CalendarCheck, CircleCheckBig, Clock, FileHeart, Fingerprint, MapPinned, ReceiptText, type LucideIcon } from "lucide-react"
import { absenBulanIni, absenHariIni, bacaPengaturanAbsen } from "@kopkar/backend/src/karyawan/absensi.ts"
import { tugasKaryawan } from "@kopkar/backend/src/karyawan/survei.ts"
import { BarisAbsen } from "@/components/karyawan/BarisAbsen"
import { JudulBagian, Kartu } from "@/components/ui"
import { hariIniJakarta, inisial, salam, tanggalPanjang } from "@/lib/absen-karyawan"
import { pool } from "@/lib/db"
import { wajibKaryawan } from "@/lib/karyawan"

export const metadata: Metadata = { title: "Beranda" }

/** Menu aplikasi karyawan. Yang belum ada (Fase 3-5 di docs/superpowers/specs/2026-12-14-aplikasi-karyawan-design.md) tampil "Segera". */
const MENU: { href?: string; label: string; ikon: LucideIcon; lencana?: "survei" }[] = [
    { href: "/absen", label: "Absen", ikon: Fingerprint },
    { href: "/riwayat", label: "Riwayat absen", ikon: CalendarCheck },
    { label: "Cuti & izin", ikon: FileHeart },
    { label: "Gaji & lembur", ikon: ReceiptText },
    { href: "/survei", label: "Tugas survei", ikon: MapPinned, lencana: "survei" },
]

/** Beranda aplikasi karyawan: status absen hari ini, ringkasan bulan ini, menu (lencana = tugas survei yang perlu dikerjakan), dan absen terakhir. */
export default async function BerandaKaryawanPage() {
    const k = await wajibKaryawan()
    const [hari, bulan, atur, tugas] = await Promise.all([absenHariIni(pool, k.id), absenBulanIni(pool, k.id), bacaPengaturanAbsen(pool),
        tugasKaryawan(pool, k.id).catch(() => [])])
    const tugasAktif = tugas.filter((t) => ["ditugaskan", "dikerjakan", "dikembalikan"].includes(t.status)).length
    const telat = bulan.filter((b) => b.telat_menit > 0)
    const status = !hari ? { judul: "Belum absen masuk", tombol: "Absen masuk" }
        : !hari.pulang ? { judul: `Masuk pukul ${hari.masuk}`, tombol: "Absen pulang" }
        : { judul: "Absen hari ini lengkap", tombol: null }

    return (
        <main className="px-5">
            <header className="flex items-center gap-3 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
                <div className="min-w-0 flex-1">
                    <p className="text-sm text-redup">{salam()},</p>
                    <h1 className="truncate text-2xl font-bold tracking-tight">{k.nama}</h1>
                    <p className="mt-0.5 truncate text-xs text-redup">{[k.kode, k.jabatan, k.bidang].filter(Boolean).join(" · ")}</p>
                </div>
                <Link href="/akun" aria-label="Akun" className="grid size-12 shrink-0 place-items-center rounded-full bg-utama-lembut text-base font-bold text-utama">
                    {inisial(k.nama)}
                </Link>
            </header>

            <section className="hero rounded-[var(--radius-kartu)] p-5">
                <p className="relative text-xs font-semibold uppercase tracking-[0.12em] opacity-80">{tanggalPanjang(hariIniJakarta(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
                <p className="relative mt-2 flex items-center gap-2 text-[1.625rem] font-bold leading-tight tracking-tight">
                    {hari?.pulang && <CircleCheckBig size={26} strokeWidth={2} />}{status.judul}
                </p>
                <p className="relative mt-1 text-sm opacity-80">
                    {hari?.telat_menit ? `Terlambat ${hari.telat_menit} menit` : `Jam masuk ${atur.jamMasuk}, toleransi ${atur.toleransiMenit} menit`}
                </p>
                <div className="relative mt-5 grid grid-cols-2 gap-2">
                    {[{ label: "Masuk", nilai: hari?.masuk }, { label: "Pulang", nilai: hari?.pulang }].map((j) => (
                        <div key={j.label} className="rounded-2xl bg-white/12 px-4 py-3">
                            <p className="text-xs opacity-75">{j.label}</p>
                            <p className="angka mt-0.5 text-xl font-bold">{j.nilai ?? "--:--"}</p>
                        </div>
                    ))}
                </div>
                {status.tombol && (
                    <Link href="/absen" className="relative mt-4 flex h-12 items-center justify-center gap-2 rounded-xl bg-white text-base font-semibold text-utama">
                        <Fingerprint size={19} /> {status.tombol} <ArrowRight size={17} />
                    </Link>
                )}
            </section>

            <JudulBagian>Bulan ini</JudulBagian>
            <div className="grid grid-cols-3 gap-2">
                {[
                    { label: "Hari hadir", nilai: bulan.length, ikon: CalendarCheck, warna: "text-masuk" },
                    { label: "Kali telat", nilai: telat.length, ikon: Clock, warna: telat.length ? "text-tunggu" : "text-masuk" },
                    { label: "Menit telat", nilai: telat.reduce((t, b) => t + b.telat_menit, 0), ikon: Clock, warna: telat.length ? "text-tunggu" : "text-masuk" },
                ].map(({ label, nilai, ikon: Ikon, warna }) => (
                    <div key={label} className="rounded-2xl border border-garis bg-permukaan px-3 py-3">
                        <Ikon size={18} strokeWidth={1.75} className={warna} />
                        <p className="angka mt-2 text-2xl font-bold leading-none">{nilai}</p>
                        <p className="mt-1 text-xs text-redup">{label}</p>
                    </div>
                ))}
            </div>

            <JudulBagian>Menu</JudulBagian>
            <nav aria-label="Menu karyawan" className="grid grid-cols-3 gap-2">
                {MENU.map(({ href, label, ikon: Ikon, lencana }) => {
                    const isi = (
                        <>
                            <span className={`grid size-11 place-items-center rounded-full ${href ? "bg-utama-lembut text-utama" : "bg-garis/60 text-redup"}`}>
                                <Ikon size={21} strokeWidth={1.75} />
                            </span>
                            <span className="leading-tight">{label}</span>
                            {lencana && tugasAktif > 0 && <span className="absolute right-2 top-2 grid min-w-5 place-items-center rounded-full bg-keluar px-1.5 py-0.5 text-[0.6875rem] font-bold leading-none text-white">{tugasAktif}</span>}
                            {!href && <span className="absolute right-2 top-2 rounded-full bg-tunggu/15 px-1.5 py-0.5 text-[0.625rem] font-bold text-tunggu">Segera</span>}
                        </>
                    )
                    const kelas = "relative flex flex-col items-center gap-2 rounded-2xl border border-garis bg-permukaan px-2 py-4 text-center text-xs font-medium"
                    return href
                        ? <Link key={label} href={href} className={`${kelas} transition-colors active:bg-garis/50`}>{isi}</Link>
                        : <div key={label} aria-disabled="true" title="Segera hadir" className={`${kelas} text-redup`}>{isi}</div>
                })}
            </nav>

            <JudulBagian href={bulan.length ? "/riwayat" : undefined}>Absen terakhir</JudulBagian>
            {bulan.length === 0 ? (
                <p className="py-1 text-sm text-redup">Belum ada absen bulan ini.</p>
            ) : (
                <Kartu>
                    <ul className="divide-y divide-garis">
                        {bulan.slice(0, 4).map((b) => <BarisAbsen key={b.tanggal} b={b} />)}
                    </ul>
                </Kartu>
            )}
        </main>
    )
}
