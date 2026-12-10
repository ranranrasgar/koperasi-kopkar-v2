"use client"

import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { Toaster } from "sonner"

type Theme = "light" | "dark"

interface ThemeContextValue {
    theme: Theme
    setTheme: (next: Theme) => void
}

const ThemeContext = createContext<ThemeContextValue>({
    theme: "light",
    setTheme: () => {},
})

function terapkanTema(tema: Theme) {
    const html = document.documentElement
    html.classList.remove("light", "dark")
    html.classList.add(tema)
    html.style.colorScheme = tema
}

/**
 * Pengelola tema terang/gelap native React 19 tanpa merender <script> di Client Component
 * (menggantikan next-themes yang memicu galat script tag di Next.js 16 + React 19).
 */
export function Providers({ children }: { children: React.ReactNode }) {
    const [theme, setThemeState] = useState<Theme>("light")

    useEffect(() => {
        const baca = (): Theme => {
            try {
                return localStorage.getItem("theme") === "dark" ? "dark" : "light"
            } catch {
                return "light"
            }
        }
        const awal = baca()
        setThemeState(awal)
        terapkanTema(awal)

        const onStorage = (e: StorageEvent) => {
            if (e.key !== "theme") return
            const baru: Theme = e.newValue === "dark" ? "dark" : "light"
            setThemeState(baru)
            terapkanTema(baru)
        }
        window.addEventListener("storage", onStorage)
        return () => window.removeEventListener("storage", onStorage)
    }, [])

    const setTheme = useCallback((next: Theme) => {
        const sah: Theme = next === "dark" ? "dark" : "light"
        setThemeState(sah)
        terapkanTema(sah)
        try {
            localStorage.setItem("theme", sah)
        } catch { /* abaikan di mode privat */ }
    }, [])

    return (
        <ThemeContext.Provider value={{ theme, setTheme }}>
            {children}
            <Toaster position="top-center" richColors theme={theme} />
        </ThemeContext.Provider>
    )
}

export const useTheme = () => useContext(ThemeContext)
