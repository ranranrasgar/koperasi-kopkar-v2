import { redirect } from "next/navigation"

// kry.kopkarmjsmattel.com/ langsung ke Beranda (proxy.ts sudah mengalihkan yang belum masuk ke /masuk).
export default function AwalKaryawan() {
    redirect("/beranda")
}
