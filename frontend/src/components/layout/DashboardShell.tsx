"use client"
import { Sidebar } from "./Sidebar"
import { Navbar } from "./Navbar"
import { useSidebar, SidebarProvider, type KoperasiTampil } from "./SidebarContext"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

export interface OperatorTampil { nama: string; namaLengkap: string; grup: string | null; izin: string[]; aksiTolak: string[] }

function ShellContent({ children, operator }: { children: React.ReactNode; operator: OperatorTampil }) {
    const { isOpen } = useSidebar()
    const pathname = usePathname()

    return (
        <div className="bg-[var(--tema-kanvas,var(--background))] text-on-background font-body-md min-h-screen flex overflow-x-clip">
            {/* Sidebar tetap untuk layar lebar; di HP menu dibuka sebagai laci dari tombol menu di Navbar. */}
            <div className={cn(
                "fixed inset-y-0 left-0 z-50 hidden md:block transition-transform duration-300 ease-in-out md:translate-x-0",
                !isOpen && "md:-translate-x-full"
            )}>
                <Sidebar className={cn(!isOpen && "md:-translate-x-full")} />
            </div>

            {/* Main Content */}
            <div className={cn(
                "flex-1 flex flex-col min-h-screen transition-all duration-300 w-full min-w-0",
                isOpen ? "md:ml-64" : "md:ml-0"
            )}>
                <Navbar operator={operator} />
                
                <main className={cn(
                    "flex-1 p-4 md:p-6 lg:p-8 w-full animate-in fade-in duration-500",
                    lebarPenuh(pathname) ? "max-w-full" : "max-w-7xl mx-auto"
                )}>
                    {children}
                </main>
            </div>
        </div>
    )
}

/**
 * Halaman yang tabelnya benar-benar banyak kolom (sekitar 10 ke atas, atau kolomnya bisa ditambah pengguna) selebar layar.
 * Tabel 5-8 kolom (Karyawan, User Mobile, Buku Simpanan, Jurnal, Neraca Saldo, Bank Book), form, kartu, dan detail dibatasi supaya proporsional.
 * Awalan dengan "/" di akhir berlaku untuk seluruh turunannya; tanpa itu hanya alamat persis.
 */
const HALAMAN_LEBAR = [
    "/dashboard/members",          // Daftar Anggota: 25 kolom bisa dipilih
    "/dashboard/savings",          // Rekap Simpanan: 17+ kolom
    "/dashboard/savings/history",  // History Transaksi Simpanan: banyak kolom & keterangan panjang
    "/dashboard/loans",            // Daftar Pinjaman: 26 kolom
    "/dashboard/loans/history",    // History Transaksi Pinjaman: banyak kolom & keterangan panjang
    "/dashboard/loans/kpr",        // Daftar KPR: 16 kolom
    "/dashboard/loans/ledger",     // Buku Pinjaman: 13+ kolom
    "/dashboard/loans/bad-debts",  // Kredit Macet: 10 kolom
    "/dashboard/deductions",       // Transaksi Potongan: 11 kolom
    "/dashboard/deductions/",      // Generate & Posting dan rinciannya
    "/dashboard/accounting/worksheet", // Neraca Lajur: 12 kolom angka
    "/dashboard/accounting/journal",   // Jurnal Umum: 8 kolom ditambah Jenis dan aksi
    "/dashboard/accounting/adjusting", // Jurnal Penyesuaian: sama dengan Jurnal Umum
]
const lebarPenuh = (path: string) => HALAMAN_LEBAR.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p))

export function DashboardShell({ children, operator, koperasi, lencana = {} }: { children: React.ReactNode; operator: OperatorTampil; koperasi: KoperasiTampil; lencana?: Record<string, number> }) {
    return (
        <SidebarProvider izin={operator.izin} aksiTolak={operator.aksiTolak} koperasi={koperasi} lencana={lencana}>
            <ShellContent operator={operator}>{children}</ShellContent>
        </SidebarProvider>
    )
}
