import { namaKoperasi } from "@/lib/koperasi"

// Manifest PWA aplikasi karyawan (kry./manifest.webmanifest, lewat proxy.ts). Dipasang sebagai aplikasi terpisah dari
// aplikasi anggota karena alamatnya (origin) berbeda. Ikon sama dengan aplikasi anggota.
export async function GET() {
    const nama = await namaKoperasi()
    return Response.json({
        id: "/",
        name: `${nama} · Aplikasi Karyawan`,
        short_name: "Karyawan MJS",
        description: "Aplikasi karyawan koperasi.",
        lang: "id",
        dir: "ltr",
        start_url: "/beranda",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#ffffff",
        icons: [
            { src: "/ikon/ikon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/ikon/ikon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/ikon/ikon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
            { src: "/ikon/ikon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
    }, { headers: { "Content-Type": "application/manifest+json" } })
}
