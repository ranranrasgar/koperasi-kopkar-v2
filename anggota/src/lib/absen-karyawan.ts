/** Nama hari dan tanggal Indonesia untuk tanggal 'YYYY-MM-DD' (tanpa geser zona waktu). */
export function tanggalPanjang(t: string, opsi: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) {
    return new Intl.DateTimeFormat("id-ID", { ...opsi, timeZone: "UTC" }).format(new Date(`${t}T00:00:00Z`))
}

/** Tanggal hari ini di Jakarta, 'YYYY-MM-DD'. */
export function hariIniJakarta() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())
}

export function salam() {
    const jam = Number(new Intl.DateTimeFormat("id-ID", { hour: "numeric", hour12: false, timeZone: "Asia/Jakarta" }).format(new Date()))
    return jam < 11 ? "Selamat pagi" : jam < 15 ? "Selamat siang" : jam < 19 ? "Selamat sore" : "Selamat malam"
}

export function inisial(nama: string) {
    return nama.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase()
}
