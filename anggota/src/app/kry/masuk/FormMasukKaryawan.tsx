"use client"

import { useActionState, useEffect } from "react"
import { Kolom, KolomPassword, PesanGalat, tanpaReset, Tombol } from "@/components/form"
import { masukKaryawanAction } from "../aksi"

export function FormMasukKaryawan() {
    const [hasil, kirim, proses] = useActionState(masukKaryawanAction, null)
    const ke = hasil && "ke" in hasil ? hasil.ke : null
    // Pindah halaman lewat browser supaya melewati proxy.ts (lihat catatan di aksi.ts).
    useEffect(() => { if (ke) window.location.replace(ke) }, [ke])
    const galat = hasil && "error" in hasil ? hasil : null
    return (
        <form onSubmit={tanpaReset(kirim)} className="space-y-5" noValidate>
            <Kolom label="Kode karyawan" name="kode" placeholder="K001" autoComplete="username" autoCapitalize="characters"
                autoCorrect="off" spellCheck={false} required defaultValue={galat?.kode} />
            <KolomPassword label="Password" name="password" autoComplete="current-password" required />
            <PesanGalat pesan={galat?.error} />
            <Tombol proses={proses || !!ke} label="Memeriksa…">Masuk</Tombol>
        </form>
    )
}
