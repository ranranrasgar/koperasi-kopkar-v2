import { ModuleTable } from "@/components/ui/ModuleTable"
import { karyawanMattelConfig } from "@/config/modules"
import { daftarKaryawanMattel } from "@/lib/queries/keanggotaan"
import { bolehAksi, MENU } from "@/config/akses"
import { wajibIzin } from "@/lib/operator"
import { AksiKaryawanMattel } from "@/components/master/AksiKaryawanMattel"
import { ImportKaryawanMattel } from "@/components/master/ImportKaryawanMattel"

export default async function KaryawanMattelPage(props: PageProps<"/dashboard/members/karyawan-mattel">) {
    const operator = await wajibIzin("/dashboard/members/karyawan-mattel") // layout tidak dijalankan ulang pada navigasi antarhalaman
    const bolehUbah = operator.izin.includes(MENU.karyawanMattel) || operator.izin.includes(MENU.daftarKaryawan)
    const bolehImport = bolehAksi(operator.izin, operator.aksiTolak, [MENU.karyawanMattel, MENU.daftarKaryawan], "ubah")
    return <ModuleTable config={karyawanMattelConfig} data={await daftarKaryawanMattel(await props.searchParams)}
        actions={bolehImport ? <ImportKaryawanMattel /> : undefined}
        aksiBaris={bolehUbah ? AksiKaryawanMattel : undefined} />
}
