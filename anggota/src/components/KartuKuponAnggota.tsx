import Link from "next/link"
import { Gift } from "lucide-react"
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

const tglPendek = (t: string | null) =>
    t ? new Date(`${t}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "-"

// Tepi bergerigi kiri-kanan seperti potongan kupon kertas (gigi 8px).
const GERIGI = "conic-gradient(from -135deg at right, #0000, #000 1deg 89deg, #0000 90deg) right/51% 16px repeat-y, " +
    "conic-gradient(from 45deg at left, #0000, #000 1deg 89deg, #0000 90deg) left/51% 16px repeat-y"

/** Potongan kupon: sobekan kiri (KUPON + sesi + gambar program) dan badan putih; warna mengikuti sesi yang ditentukan admin.
 *  `penuh` menambahkan QR untuk ditunjukkan ke petugas (halaman detail). */
export function KartuKuponAnggota({ k, penuh = false }: { k: InfoKupon; penuh?: boolean }) {
    const st = keadaanKupon(k)
    const warna = hexWarna(k.warna)
    const tiket = (
        <div className={`drop-shadow-sm ${st.bisaDitukar ? "" : "opacity-60 grayscale"}`}>
            <div className="flex min-h-44 text-white" style={{ backgroundColor: warna, mask: GERIGI, WebkitMask: GERIGI }}>
                <div className="flex w-[34%] shrink-0 flex-col items-center justify-center gap-2.5 py-5 pl-4 pr-1 text-center">
                    <p className="text-[1.35rem] font-black uppercase leading-[0.95] tracking-tight">Kupon<br />{k.sesi ?? "Hadiah"}</p>
                    {k.gambarToken
                        ? <img src={`/gambar/${k.gambarToken}`} alt="" className="size-16 rounded-xl border-2 border-white/70 object-cover" />
                        : <span className="grid size-14 place-items-center rounded-full bg-white/20"><Gift className="size-7" aria-hidden /></span>}
                </div>
                <div className="relative my-4 border-l-[3px] border-dotted border-white/80">
                    <span className="absolute -top-[26px] left-[-13px] size-[22px] rounded-full bg-latar" />
                    <span className="absolute -bottom-[26px] left-[-13px] size-[22px] rounded-full bg-latar" />
                </div>
                <div className="flex min-w-0 flex-1 py-3.5 pl-2.5 pr-5">
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-sm bg-white p-3" style={{ color: warna }}>
                        <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 break-words text-[1.2rem] font-black uppercase leading-[1.02] tracking-tight">{k.program}</p>
                            <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ backgroundColor: warna }}>{st.label}</span>
                        </div>
                        <p className="line-clamp-2 text-xs leading-snug opacity-90">{k.hadiah}</p>
                        <p className="self-start rounded border px-2 py-0.5 text-xs font-bold" style={{ borderColor: `${warna}66`, backgroundColor: `${warna}14` }}>{tglPendek(k.tanggal)}</p>
                        <p className="text-[11px] leading-snug opacity-90">{k.jamMulai}–{k.jamSelesai} · {k.lokasi}</p>
                        {k.kode && <p className="mt-auto font-mono text-xs font-bold tracking-widest">{k.kode}</p>}
                    </div>
                </div>
            </div>
        </div>
    )
    if (!penuh) return <Link href={`/kupon/${k.id}`} aria-label={`Kupon ${k.program}, ${st.label}`} className="block active:opacity-90">{tiket}</Link>
    return (
        <div className="space-y-4">
            {tiket}
            <p className="text-center text-sm font-semibold">{tglPanjang(k.tanggal)}</p>
            {st.bisaDitukar && k.kode && (
                <div className="rounded-[var(--radius-kartu)] border border-garis bg-white p-5">
                    <div className="mx-auto aspect-square w-full max-w-56" dangerouslySetInnerHTML={{ __html: svgQr(k.kode) }} />
                    <p className="mt-3 text-center text-xs text-black/60">Tunjukkan QR ini ke petugas. Berlaku sampai {tglPanjang(k.tglKedaluwarsa)}.</p>
                </div>
            )}
        </div>
    )
}
