"use client"

import { useEffect, useRef } from "react"
import { keluarOtomatisAction } from "@/app/actions/auth"

const IDLE_MS = 10 * 60 * 1000 // 10 menit tanpa aktivitas -> auto-logout
const CEK_MS = 15 * 1000
const THROTTLE_MS = 5 * 1000
const KEY_TAB = "kopkar_sesi_aktif"

function punyaCookie(nama: string): boolean {
    return document.cookie.split(";").some((c) => c.trim().startsWith(`${nama}=`))
}

function hapusCookie(nama: string) {
    document.cookie = `${nama}=; path=/; max-age=0; samesite=lax`
}

/**
 * Penjaga keamanan & privasi sesi PWA anggota:
 * 1. Setiap kali aplikasi/tab dibuka ulang (sessionStorage kosong & bukan hasil login baru) -> paksa login ulang.
 * 2. Jika tidak ada aktivitas selama 10 menit (termasuk saat HP sleep/background) -> auto-logout.
 */
export function PenjagaSesi({ cookieBaruMasuk }: { cookieBaruMasuk: string }) {
    const terakhirAktif = useRef<number>(Date.now())
    const sedangKeluar = useRef(false)

    useEffect(() => {
        const keluar = (alasan: "idle" | "buka-ulang") => {
            if (sedangKeluar.current) return
            sedangKeluar.current = true
            try { sessionStorage.removeItem(KEY_TAB) } catch {}
            void keluarOtomatisAction(alasan)
        }

        // 1. Cek apakah tab ini hasil login baru atau sesi yang memang masih berjalan
        if (punyaCookie(cookieBaruMasuk)) {
            hapusCookie(cookieBaruMasuk)
            try { sessionStorage.setItem(KEY_TAB, "1") } catch {}
            terakhirAktif.current = Date.now()
        } else {
            let aktif = false
            try { aktif = sessionStorage.getItem(KEY_TAB) === "1" } catch {}
            if (!aktif) {
                keluar("buka-ulang")
                return
            }
        }

        // 2. Pantau aktivitas pengguna (ringan, di-throttle 5 detik)
        let catatTerakhir = 0
        const tandaiAktif = () => {
            const now = Date.now()
            if (now - catatTerakhir < THROTTLE_MS) return
            catatTerakhir = now
            if (now - terakhirAktif.current >= IDLE_MS) {
                keluar("idle")
                return
            }
            terakhirAktif.current = now
        }

        const periksaIdle = () => {
            if (Date.now() - terakhirAktif.current >= IDLE_MS) {
                keluar("idle")
            }
        }

        const onVis = () => { if (document.visibilityState === "visible") periksaIdle() }
        const events: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "touchstart", "scroll"]
        for (const ev of events) window.addEventListener(ev, tandaiAktif, { passive: true })
        window.addEventListener("focus", periksaIdle)
        window.addEventListener("pageshow", periksaIdle)
        document.addEventListener("visibilitychange", onVis)
        const timer = setInterval(periksaIdle, CEK_MS)

        return () => {
            for (const ev of events) window.removeEventListener(ev, tandaiAktif)
            window.removeEventListener("focus", periksaIdle)
            window.removeEventListener("pageshow", periksaIdle)
            document.removeEventListener("visibilitychange", onVis)
            clearInterval(timer)
        }
    }, [cookieBaruMasuk])

    return null
}
