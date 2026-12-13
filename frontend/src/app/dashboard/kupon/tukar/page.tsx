import { LayarTukar } from "@/components/kupon/LayarTukar"
import { FormCard } from "@/components/transaksi/common"
import { bolehAksi, MENU } from "@/config/akses"
import { wajibIzin } from "@/lib/operator"

export default async function TukarKuponPage() {
    const o = await wajibIzin("/dashboard/kupon/tukar") // layout tidak dijalankan ulang pada navigasi antarhalaman
    return (
        <div className="max-w-4xl space-y-6">
            <FormCard title="Tukar Kupon" description="Pindai QR kupon di HP anggota, atau ketik kode kupon / kode anggota / nama (anggota aplikasi Android lama cukup menyebut kode anggota). Periksa nama dan warna sesi, lalu Serahkan.">
                <LayarTukar bolehBatal={bolehAksi(o.izin, o.aksiTolak, [MENU.tukarKupon], "ubah")} />
            </FormCard>
        </div>
    )
}
