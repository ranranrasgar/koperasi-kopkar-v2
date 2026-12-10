"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react"
import { importKaryawanMattelAction } from "@/app/actions/master-aksi"
import type { HasilSimpan } from "@/app/actions/master"
import { ModalForm } from "@/components/ui/Modal"
import { buatXlsx, type SelGaya } from "@/lib/xlsx"

const HEADER_TEMPLATE = [
    "NIK", "Plant", "Nama", "Status", "Departemen", "Seksi", "Grade", "Tgl Masuk", "Tgl Lahir", "No. Rekening", "No. HP", "Alamat",
]
const CONTOH_TEMPLATE = [
    ["100336", "PTME", "CONTOH KARYAWAN", "No Staff", "MANUFACTURING - EAST PLANT", "DIE CUT", "M06", "2020-01-15", "1995-05-20", "602110091962", "081234567890", "Cikarang Selatan"],
    ["200451", "PTMW", "CONTOH STAFF", "Staff", "QUALITY", "QA", "S07", "2021-03-01", "1992-11-10", "602110099999", "081398765432", "Bekasi"],
]

export function unduhTemplateKaryawanMattel() {
    const baris: SelGaya[][] = [
        HEADER_TEMPLATE.map((h) => ({ v: h, g: "kepala" })),
        ...CONTOH_TEMPLATE.map((r) => r.map((v) => ({ v, g: "teks" as const }))),
    ]
    const bytes = buatXlsx({
        nama: "Karyawan Mattel",
        baris,
        lebarKolom: [12, 10, 26, 12, 28, 22, 10, 14, 14, 18, 16, 30],
        bergaya: true,
        bekuBaris: 1,
        lanskap: true,
    })
    const blob = new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "template-karyawan-mattel.xlsx"
    a.click()
    URL.revokeObjectURL(url)
}

export function ImportKaryawanMattel() {
    const router = useRouter()
    const [buka, setBuka] = useState(false)
    const [state, action, pending] = useActionState<HasilSimpan, FormData>(importKaryawanMattelAction, null)
    const formRef = useRef<HTMLFormElement>(null)

    useEffect(() => {
        if (state?.ok) {
            router.refresh()
            formRef.current?.reset()
        }
    }, [state, router])

    return (
        <>
            <button type="button" onClick={unduhTemplateKaryawanMattel}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium shadow-sm hover:bg-muted">
                <Download className="h-4 w-4" /> Template Excel
            </button>
            <button type="button" onClick={() => setBuka(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
                <Upload className="h-4 w-4" /> Import Excel / CSV
            </button>

            <ModalForm open={buka} onOpenChange={setBuka} judul="Import / Update Karyawan Mattel" lebar="sm:max-w-[34rem]"
                keterangan="Unggah file Excel (.xlsx) atau CSV sesuai template. Jika NIK / KPK sudah ada di sistem, field lainnya akan otomatis diperbarui bila ada perubahan.">
                <form ref={formRef} action={action} className="space-y-4 text-sm">
                    <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground space-y-1.5">
                        <p className="font-medium text-foreground">Aturan import:</p>
                        <ul className="list-disc space-y-1 pl-4">
                            <li>Kolom wajib: <b>NIK</b> (sebagai kunci unik) dan <b>Nama</b>.</li>
                            <li>Jika <b>NIK sudah ada</b>: field yang terisi &amp; berbeda otomatis di-update; sel kosong mempertahankan data lama.</li>
                            <li>Jika <b>NIK belum ada</b>: ditambahkan sebagai data karyawan baru.</li>
                            <li>Format tanggal: <code className="rounded bg-muted px-1">YYYY-MM-DD</code> atau <code className="rounded bg-muted px-1">DD/MM/YYYY</code> (atau format tanggal Excel).</li>
                        </ul>
                        <button type="button" onClick={unduhTemplateKaryawanMattel}
                            className="mt-1 inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400">
                            <FileSpreadsheet className="h-3.5 w-3.5" /> Unduh template-karyawan-mattel.xlsx
                        </button>
                    </div>

                    {state && (
                        <div role="alert" className={`rounded-md border px-3 py-2 text-sm ${state.ok ? "border-green-300 bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300" : "border-red-300 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300"}`}>
                            {state.ok ? state.pesan : state.error}
                        </div>
                    )}

                    <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-muted-foreground">Pilih file (.xlsx atau .csv, maks. 5 MB)</span>
                        <input
                            type="file"
                            name="file"
                            required
                            accept=".xlsx,.csv,.txt,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                            className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground hover:file:bg-accent"
                        />
                    </label>

                    <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={() => setBuka(false)} className="h-9 rounded-md border px-4 text-sm">Tutup</button>
                        <button type="submit" disabled={pending}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            {pending ? "Memproses..." : "Proses Import"}
                        </button>
                    </div>
                </form>
            </ModalForm>
        </>
    )
}
