import { NextResponse, type NextRequest } from "next/server"
import { hostKaryawan } from "@/lib/host"
import { bacaSesi, COOKIE_SESI } from "@/lib/sesi"
import { bacaSesiKaryawan, COOKIE_KARYAWAN } from "@/lib/sesi-karyawan"

// Halaman aplikasi anggota yang wajib login.
const HALAMAN_ANGGOTA = ["/beranda", "/simpanan", "/pinjaman", "/potongan", "/shu", "/riwayat", "/notifikasi", "/pesan", "/ajukan", "/akun",
    "/lengkapi-email", "/ganti-password", "/selamat-datang"]
// Halaman aplikasi karyawan yang boleh dibuka tanpa login.
const PUBLIK_KARYAWAN = ["/masuk", "/luring", "/manifest.webmanifest"]

const di = (p: string, awal: string) => p === awal || p.startsWith(`${awal}/`)

// Pemeriksaan awal: tanda tangan dan masa berlaku cookie. Status akun diperiksa ulang ke database oleh setiap halaman dan
// server action (lib/anggota.ts, lib/karyawan.ts).
export function proxy(request: NextRequest) {
    const p = request.nextUrl.pathname

    // Alamat kry.: semua halaman diambil dari app/kry (URL di browser tetap tanpa /kry).
    if (hostKaryawan(request.headers.get("host"))) {
        if (!PUBLIK_KARYAWAN.includes(p) && !bacaSesiKaryawan(request.cookies.get(COOKIE_KARYAWAN)?.value)) {
            return NextResponse.redirect(new URL("/masuk", request.url))
        }
        const url = request.nextUrl.clone()
        url.pathname = `/kry${p === "/" ? "" : p}`
        return NextResponse.rewrite(url)
    }
    // Halaman karyawan tidak bisa dibuka dari alamat anggota.
    if (di(p, "/kry")) return new NextResponse("Halaman tidak ditemukan", { status: 404 })

    if (!HALAMAN_ANGGOTA.some((h) => di(p, h)) || bacaSesi(request.cookies.get(COOKIE_SESI)?.value)) return NextResponse.next()
    return NextResponse.redirect(new URL("/masuk", request.url))
}

export const config = {
    // Semua alamat kecuali file statis (berlaku sama untuk kedua aplikasi).
    matcher: ["/((?!_next/static|_next/image|ikon/|logo.png|sw.js|favicon.ico).*)"],
}
