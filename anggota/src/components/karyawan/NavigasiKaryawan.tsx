"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Fingerprint, House, MapPinned, UserRound, type LucideIcon } from "lucide-react"

const MENU: { href: string; label: string; ikon: LucideIcon }[] = [
    { href: "/beranda", label: "Beranda", ikon: House },
    { href: "/absen", label: "Absen", ikon: Fingerprint },
    { href: "/survei", label: "Survei", ikon: MapPinned },
    { href: "/akun", label: "Akun", ikon: UserRound },
]

/** Navigasi bawah aplikasi karyawan (alamat kry.); bentuknya sama dengan Navigasi aplikasi anggota. */
export function NavigasiKaryawan() {
    const path = usePathname()
    return (
        <nav aria-label="Menu utama"
            className="fixed inset-x-0 bottom-0 z-20 border-t border-garis bg-permukaan/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
            <ul className="mx-auto grid max-w-md grid-cols-4">
                {MENU.map(({ href, label, ikon: Ikon }) => {
                    // usePathname di host kry. bisa berisi awalan /kry hasil rewrite proxy.
                    const p = path.replace(/^\/kry(?=\/|$)/, "") || "/"
                    const aktif = p === href || p.startsWith(href + "/")
                    return (
                        <li key={href}>
                            <Link href={href} aria-current={aktif ? "page" : undefined}
                                className={`flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium transition-colors
                                    ${aktif ? "text-utama" : "text-redup hover:text-teks"}`}>
                                <Ikon size={22} strokeWidth={aktif ? 2.1 : 1.75} />
                                {label}
                            </Link>
                        </li>
                    )
                })}
            </ul>
        </nav>
    )
}
