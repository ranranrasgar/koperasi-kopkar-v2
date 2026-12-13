import Link from "next/link"
import qrcode from "qrcode-generator"
import { hexWarna } from "@kopkar/backend/src/kupon-umum.ts"
import type { InfoKupon } from "@kopkar/backend/src/kupon.ts"

const tglPanjang = (t: string | null) =>
    t ? new Date(`${t}T00:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "-"

/** Keadaan kupon untuk anggota: hanya kupon aktif di program yang masih terbit dan belum lewat tanggal berlaku yang bisa ditukar. */
export function keadaanKupon(k: InfoKupon): { label: string; bisaDitukar: boolean } {
    if (k.status === "ditukar") return { label: `Sudah ditukar ${k.ditukarPada ?? ""}`.trim(), bisaDitukar: false }
    if (k.status === "batal" || k.programStatus === "batal") return { label: "Dibatalkan", bisaDitukar: false }
    if (k.kedaluwarsa || k.programStatus === "selesai") return { label: "Kedaluwarsa", bisaDitukar: false }
    return { label: "Aktif", bisaDitukar: true }
}

function svgQr(teks: string) {
    const q = qrcode(0, "M")
    q.addData(teks)
    q.make()
    return q.createSvgTag({ cellSize: 6, margin: 0, scalable: true })
}

/** Kupon bergaya tiket; warna mengikuti sesi penukaran. `penuh` menampilkan QR dan rincian (halaman detail). */
export function KartuKuponAnggota({ k, penuh = false }: { k: InfoKupon; penuh?: boolean }) {
    const st = keadaanKupon(k)
    const isi = (
        <div className={`overflow-hidden rounded-[var(--radius-kartu)] text-white shadow-sm ${st.bisaDitukar ? "" : "opacity-60 grayscale"}`} style={{ backgroundColor: hexWarna(k.warna) }}>
            <div className="flex items-center justify-between px-5 pt-4 text-xs font-bold uppercase tracking-wider">
                <span>{k.sesi ?? "Kupon"}</span>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 normal-case tracking-normal">{st.label}</span>
            </div>
            <div className="px-5 pb-4 pt-2">
                <p className="text-lg font-bold leading-snug">{k.program}</p>
                <p className="mt-0.5 text-sm text-white/85">{k.hadiah}</p>
            </div>
            <div className="mx-5 border-t border-dashed border-white/40" />
            <div className="space-y-0.5 px-5 py-3 text-sm">
                <p className="font-semibold">{tglPanjang(k.tanggal)}</p>
                <p className="text-white/85">{k.jamMulai}–{k.jamSelesai} · {k.lokasi}</p>
                <p className="pt-1 font-mono text-base font-bold tracking-widest">{k.kode}</p>
            </div>
            {penuh && st.bisaDitukar && k.kode && (
                <div className="bg-white p-5">
                    <div className="mx-auto aspect-square w-full max-w-56" dangerouslySetInnerHTML={{ __html: svgQr(k.kode) }} />
                    <p className="mt-3 text-center text-xs text-black/60">Tunjukkan QR ini ke petugas. Berlaku sampai {tglPanjang(k.tglKedaluwarsa)}.</p>
                </div>
            )}
        </div>
    )
    return penuh ? isi : <Link href={`/kupon/${k.id}`} className="block active:opacity-90">{isi}</Link>
}
