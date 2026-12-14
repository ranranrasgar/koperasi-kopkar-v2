"use client"

import Link from "next/link"
import { useActionState } from "react"
import { ATURAN_PASSWORD, KolomPassword, PesanBerhasil, PesanGalat, tanpaReset, Tombol } from "@/components/form"
import { gantiPasswordKaryawanAction } from "../aksi"

export function FormGantiPasswordKaryawan({ sementara }: { sementara: boolean }) {
    const [hasil, kirim, proses] = useActionState(gantiPasswordKaryawanAction, null)
    if (hasil?.ok) {
        return (
            <PesanBerhasil judul="Password diganti" pesan="Password berhasil diganti.">
                <Link href="/beranda" className="inline-flex h-11 items-center rounded-xl border border-garis px-5 text-sm font-semibold">Lanjutkan</Link>
            </PesanBerhasil>
        )
    }
    return (
        <form onSubmit={tanpaReset(kirim)} className="space-y-5">
            <KolomPassword label={sementara ? "Password sementara dari admin" : "Password lama"} name="lama" autoComplete="current-password" required />
            <KolomPassword label="Password baru" name="password" autoComplete="new-password" required catatan={ATURAN_PASSWORD} />
            <KolomPassword label="Ulangi password baru" name="ulangi" autoComplete="new-password" required />
            <PesanGalat pesan={hasil && !hasil.ok ? hasil.error : null} />
            <Tombol proses={proses} label="Menyimpan…">Simpan password</Tombol>
        </form>
    )
}
