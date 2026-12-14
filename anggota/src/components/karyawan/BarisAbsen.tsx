import { tanggalPanjang } from "@/lib/absen-karyawan"

/** Satu hari absen: tanggal, jam masuk - pulang, dan tanda telat. Dipakai juga di halaman Riwayat. */
export function BarisAbsen({ b }: { b: { tanggal: string; masuk: string; pulang: string | null; telat_menit: number } }) {
    return (
        <li className="flex items-center gap-3 px-5 py-3">
            <span className={`size-2.5 shrink-0 rounded-full ${b.telat_menit ? "bg-tunggu" : "bg-masuk"}`} />
            <div className="min-w-0 flex-1">
                <p className="truncate text-[0.9375rem] font-medium">{tanggalPanjang(b.tanggal)}</p>
                <p className="text-xs text-redup">{b.telat_menit ? `Telat ${b.telat_menit} menit` : "Tepat waktu"}</p>
            </div>
            <p className="angka text-right text-[0.9375rem] font-semibold">{b.masuk} <span className="text-redup">–</span> {b.pulang ?? "--:--"}</p>
        </li>
    )
}
