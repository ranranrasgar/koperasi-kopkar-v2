import { cookies } from "next/headers"
import { COOKIE_KARYAWAN } from "@/lib/sesi-karyawan"

// Keluar dari aplikasi karyawan (form POST /keluar di alamat kry.). Route handler, bukan server action, supaya redirect ke
// /masuk melewati proxy.ts. Cookie sameSite=lax tidak terkirim dari situs lain, jadi tidak bisa dipicu dari luar.
export async function POST() {
    ;(await cookies()).delete(COOKIE_KARYAWAN)
    return new Response(null, { status: 303, headers: { Location: "/masuk" } })
}
