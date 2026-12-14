"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { KeyRound, Loader2, Power, Smartphone } from "lucide-react"
import { aturAkunKaryawanAction, lepasPerangkatKaryawanAction, passwordSementaraKaryawanAction } from "@/app/actions/karyawan-akun"
import { FormCard } from "@/components/transaksi/common"
import { beriTahu, tanyaYa } from "@/components/ui/Tanya"
import type { BarisAkunKaryawan } from "@/lib/queries/gaji"

/** Akun aplikasi karyawan (kry.) per karyawan aktif: buat akun / password sementara, aktifkan / nonaktifkan. */
export function AkunKaryawan({ baris, alamat }: { baris: BarisAkunKaryawan[] | null; alamat: string | null }) {
    const router = useRouter()
    const [sibuk, mulai] = useTransition()

    const passwordSementara = async (b: BarisAkunKaryawan) => {
        if (!(await tanyaYa(b.punya_akun
            ? `Buat password sementara baru untuk ${b.kode} ${b.nama}? Password lama tidak berlaku lagi dan HP yang sedang masuk akan keluar.`
            : `Buat akun aplikasi karyawan untuk ${b.kode} ${b.nama}?`))) return
        mulai(async () => {
            const h = await passwordSementaraKaryawanAction(b.id)
            if (!h.ok) void beriTahu(h.error, { ok: false })
            else void beriTahu(`${h.pesan}. Password ini hanya tampil sekali: salin lalu sampaikan langsung ke ${b.nama}. Masuk dengan kode ${b.kode}${alamat ? ` di ${alamat}` : ""}; password wajib diganti setelah masuk.

${h.passwordSementara}`, { judul: "Password sementara", ok: true })
            router.refresh()
        })
    }

    const atur = async (b: BarisAkunKaryawan) => {
        const aktif = !b.akun_aktif
        if (!aktif && !(await tanyaYa(`Nonaktifkan akun aplikasi ${b.kode} ${b.nama}? Ia tidak bisa masuk sampai diaktifkan lagi.`))) return
        mulai(async () => {
            const h = await aturAkunKaryawanAction(b.id, aktif)
            void beriTahu(h.ok ? h.pesan : h.error, { ok: h.ok })
            router.refresh()
        })
    }

    const lepasHp = async (b: BarisAkunKaryawan) => {
        if (!(await tanyaYa(`Lepas HP terdaftar ${b.kode} ${b.nama} (mis. ganti HP)? HP yang dipakai absen berikutnya menjadi HP terdaftar.`))) return
        mulai(async () => {
            const h = await lepasPerangkatKaryawanAction(b.id)
            void beriTahu(h.ok ? h.pesan : h.error, { ok: h.ok })
            router.refresh()
        })
    }

    return (
        <FormCard title="Akun Aplikasi Karyawan"
            description={`Login aplikasi karyawan${alamat ? ` (${alamat})` : ""} memakai kode karyawan. Akun terpisah dari akun anggota. Karyawan nonaktif tidak bisa masuk. HP pertama yang dipakai absen menjadi HP terdaftar; absen dari HP lain ditandai untuk ditinjau.`}>
            {baris === null ? (
                <p className="text-sm text-amber-700">Tabel akun karyawan belum dipasang. Jalankan <code>npm run anggota:pasang</code> di server.</p>
            ) : (
                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted text-muted-foreground text-xs">
                            <tr>
                                <th className="px-3 py-2 text-left">Kode</th><th className="px-3 py-2 text-left">Nama</th>
                                <th className="px-3 py-2 text-left">Status akun</th><th className="px-3 py-2 text-left">Masuk terakhir</th><th className="px-3 py-2 text-left">HP terdaftar</th>
                                <th className="px-3 py-2"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {baris.map((b) => (
                                <tr key={b.id} className="border-t hover:bg-muted/30">
                                    <td className="px-3 py-2">{b.kode}</td>
                                    <td className="px-3 py-2">{b.nama}</td>
                                    <td className="px-3 py-2">
                                        {!b.punya_akun ? <span className="text-muted-foreground">Belum ada akun</span>
                                            : !b.akun_aktif ? <span className="text-red-600">Nonaktif</span>
                                            : b.wajib_ganti_password ? <span className="text-amber-700">Aktif, password sementara</span>
                                            : <span className="text-green-700">Aktif</span>}
                                    </td>
                                    <td className="px-3 py-2">{b.masuk_terakhir ?? "-"}</td>
                                    <td className="px-3 py-2">{b.hp_terdaftar ? `Sejak ${b.hp_terdaftar}` : "-"}</td>
                                    <td className="px-3 py-2 text-right whitespace-nowrap">
                                        <button type="button" disabled={sibuk} onClick={() => passwordSementara(b)}
                                            className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-muted disabled:opacity-50"
                                            title={b.punya_akun ? "Password sementara" : "Buat akun"}>
                                            {sibuk ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                                            {b.punya_akun ? "Password sementara" : "Buat akun"}
                                        </button>
                                        {b.punya_akun && (
                                            <button type="button" disabled={sibuk} onClick={() => atur(b)}
                                                className="ml-1 inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-muted disabled:opacity-50">
                                                <Power className="h-4 w-4" />{b.akun_aktif ? "Nonaktifkan" : "Aktifkan"}
                                            </button>
                                        )}
                                        {b.hp_terdaftar && (
                                            <button type="button" disabled={sibuk} onClick={() => lepasHp(b)}
                                                className="ml-1 inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-muted disabled:opacity-50">
                                                <Smartphone className="h-4 w-4" />Lepas HP
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                            {!baris.length && <tr><td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">Belum ada karyawan aktif.</td></tr>}
                        </tbody>
                    </table>
                </div>
            )}
        </FormCard>
    )
}
