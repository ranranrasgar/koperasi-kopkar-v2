// Konfigurasi tampilan tabel baca. Datanya diambil query SQL per halaman (src/lib/queries),
// bukan CRUD generik: transaksi hanya lewat mesin posting backend.

import { BADGE_SUMBER_PROSES, FILTER_SUMBER_PROSES } from "@kopkar/backend/src/posting/sumber-proses.ts"

export interface ColumnConfig {
    key: string
    label: string
    type: "string" | "number" | "currency" | "date" | "boolean" | "badge"
    sortable?: boolean
    hidden?: boolean
    mono?: boolean
    // Kunci data yang tampil sebagai baris kecil di bawah nilai (tabel dan cetak); di ekspor CSV menjadi kolom sendiri tepat setelah kolom ini.
    subKey?: string
    // Nilai sel menjadi tautan ke alamat ini; {kunci} diganti data baris. Teks, bukan fungsi, karena config dikirim ke komponen klien.
    tautan?: string
    // Untuk 'badge': nilai -> { label, color }
    badgeMap?: Record<string, { label: string; color: string }>
}

export interface FilterConfig {
    key: string
    label: string
    type: "select" | "text" | "date"
    options?: { label: string; value: string }[]
}

export interface ModuleConfig {
    title: string
    description: string
    rowKey: string
    columns: ColumnConfig[]
    filters?: FilterConfig[]
    // Jumlah filter yang tampil di baris filter; sisanya masuk Filter Lainnya. Bawaan 3.
    filterBaris?: number
    searchPlaceholder?: string
}

export interface PageData<T = Record<string, unknown>> {
    items: T[]
    total: number
    page: number
    pageSize: number
    totalPages: number
}

const AKTIF = { "true": { label: "Aktif", color: "green" }, "false": { label: "Non-Aktif", color: "red" } }

export const membersConfig: ModuleConfig = {
    title: "Daftar Anggota Koperasi",
    description: "Data keanggotaan koperasi aktif dan non-aktif.",
    rowKey: "kode_agt",
    searchPlaceholder: "Kode, KPK, atau nama",
    filters: [
        { key: "aktif", label: "Status", type: "select", options: [{ label: "Aktif", value: "true" }, { label: "Non-Aktif", value: "false" }] },
        { key: "pinjaman", label: "Pinjaman", type: "select", options: [{ label: "Meminjam", value: "ya" }, { label: "Tidak meminjam", value: "tidak" }] },
        { key: "status_staff", label: "Staff", type: "select", options: [{ label: "Staff", value: "Staff" }, { label: "No Staff", value: "No Staff" }] },
        { key: "agt_non_agt", label: "Anggota", type: "select", options: [{ label: "Anggota", value: "true" }, { label: "Non Anggota", value: "false" }] },
        { key: "grade", label: "Grade", type: "text" },
    ],
    columns: [
        { key: "kode_agt", label: "Kode Anggota", type: "string", sortable: true, mono: true },
        { key: "nik", label: "KPK", type: "string", sortable: true },
        { key: "nama", label: "Nama Lengkap", type: "string", sortable: true },
        { key: "aktif", label: "Status", type: "badge", sortable: true, badgeMap: AKTIF },
        { key: "agt_non_agt", label: "Anggota", type: "badge", sortable: true, hidden: true,
            badgeMap: { "true": { label: "Anggota", color: "blue" }, "false": { label: "Non-Anggota", color: "gray" } } },
        { key: "status_staff", label: "Staff", type: "badge", sortable: true,
            badgeMap: { "Staff": { label: "STAFF", color: "indigo" }, "No Staff": { label: "NON-STAFF", color: "orange" } } },
        { key: "grade", label: "Grade", type: "string", sortable: true },
        { key: "rp_grade", label: "Grade (Rp)", type: "currency", sortable: true, hidden: true },
        { key: "bank_no_rek", label: "No. Rekening", type: "string", subKey: "bank_atas_nama" },
        // Kolom tersembunyi: tampil di jendela Detail, bisa dimunculkan lewat Kolom, dan ikut ekspor.
        // Dipilih dari kolom anggota yang terisi untuk sebagian besar anggota (telp_rmh 7%, status_acc 0% tidak dimuat).
        { key: "jns_kelamin", label: "Jenis Kelamin", type: "badge", hidden: true,
            badgeMap: { "L": { label: "Laki-laki", color: "blue" }, "P": { label: "Perempuan", color: "indigo" } } },
        { key: "status_kawin", label: "Status Perkawinan", type: "string", hidden: true },
        { key: "alamat", label: "Alamat", type: "string", hidden: true },
        { key: "kota", label: "Kota", type: "string", hidden: true },
        { key: "kodepos", label: "Kode Pos", type: "string", hidden: true },
        { key: "hp", label: "No. HP", type: "string", hidden: true },
        { key: "bank_nama", label: "Bank", type: "string", hidden: true },
        { key: "bank_atas_nama", label: "Rekening Atas Nama", type: "string", hidden: true },
        { key: "simpanan_pokok", label: "Simpanan Pokok", type: "currency", hidden: true },
        { key: "simpanan_wajib", label: "Potongan Simp. Wajib / bulan", type: "currency", hidden: true },
        { key: "simpanan_sukarela", label: "Potongan Simp. Sukarela / bulan", type: "currency", hidden: true },
        { key: "tglpencatatan", label: "Tgl Daftar", type: "date", sortable: true },
        { key: "tgl_keluar", label: "Tgl Keluar", type: "date", hidden: true },
        { key: "alasan_keluar", label: "Alasan Keluar", type: "string", hidden: true },
        { key: "opr", label: "Dicatat Oleh", type: "string", hidden: true },
        { key: "saldo_simpanan", label: "Saldo Simpanan", type: "currency", sortable: true },
    ],
}

export const savingsLedgerConfig: ModuleConfig = {
    title: "Buku Simpanan",
    description: "Transaksi setoran dan pengambilan simpanan anggota.",
    rowKey: "no_bukti",
    searchPlaceholder: "No. bukti, kode, KPK, atau nama",
    filters: [
        { key: "jenis", label: "Jenis", type: "select", options: [] }, // diisi dari jenis_simpanan
        { key: "asal", label: "Asal Posting", type: "select", options: FILTER_SUMBER_PROSES },
        { key: "dari", label: "Dari Tanggal", type: "date" },
        { key: "sampai", label: "Sampai Tanggal", type: "date" },
    ],
    // Hanya Tanggal yang bisa diurutkan: Saldo adalah saldo berjalan (rekening koran), jadi baris harus tetap kronologis.
    columns: [
        { key: "tgl_transaksi", label: "Tanggal", type: "date", sortable: true },
        { key: "no_bukti", label: "No. Bukti", type: "string", mono: true },
        { key: "kode_agt", label: "Kode Agt", type: "string", mono: true },
        { key: "nik", label: "KPK", type: "string", hidden: true },
        { key: "nama", label: "Nama", type: "string" },
        { key: "nama_simpanan", label: "Jenis", type: "string" },
        { key: "rp_setoran", label: "Setoran", type: "currency" },
        { key: "rp_pengambilan", label: "Pengambilan", type: "currency" },
        { key: "rp_saldo", label: "Saldo", type: "currency" },
        { key: "status_koreksi", label: "Status", type: "badge", badgeMap: { batal: { label: "Dibatalkan", color: "red" }, pembalik: { label: "Pembalik", color: "orange" } } },
        { key: "sumber_proses", label: "Asal", type: "badge", badgeMap: BADGE_SUMBER_PROSES },
        { key: "deskripsi", label: "Keterangan", type: "string", hidden: true },
        { key: "opr", label: "Operator", type: "string", hidden: true },
    ],
}

export const loanLedgerConfig: ModuleConfig = {
    title: "Buku Pinjaman",
    description: "Bukti pembayaran angsuran pinjaman tunai dan KPR anggota.",
    rowKey: "id_baris",
    searchPlaceholder: "No. bukti, no. pinjaman, kode, KPK, atau nama",
    filterBaris: 4,
    filters: [
        { key: "grup", label: "Grup", type: "select", options: [] }, // diisi dari grup yang boleh dilihat operator
        { key: "kredit", label: "Jenis", type: "select", options: [] }, // diisi dari jenis_kredit
        { key: "asal", label: "Asal Posting", type: "select", options: FILTER_SUMBER_PROSES },
        { key: "dari", label: "Dari Tanggal", type: "date" },
        { key: "sampai", label: "Sampai Tanggal", type: "date" },
    ],
    // Hanya Tanggal yang bisa diurutkan: Sisa Pokok berjalan seperti rekening koran, jadi baris harus tetap kronologis.
    columns: [
        { key: "tanggal_angsuran", label: "Tanggal", type: "date", sortable: true },
        { key: "no_bukti", label: "No. Bukti", type: "string", mono: true },
        { key: "no_pinjaman", label: "No. Pinjaman", type: "string", mono: true, tautan: "/dashboard/loans/{no_pinjaman}" },
        { key: "kode_agt", label: "Kode Agt", type: "string", mono: true, hidden: true },
        { key: "nik", label: "KPK", type: "string", hidden: true },
        { key: "nama", label: "Nama", type: "string" },
        { key: "nama_kredit", label: "Jenis", type: "string" },
        { key: "grup", label: "Grup", type: "string", hidden: true },
        { key: "angsuran_ke", label: "Ke", type: "number" },
        { key: "pokok", label: "Pokok", type: "currency" },
        { key: "jasa", label: "Jasa", type: "currency" },
        { key: "adm", label: "Adm", type: "currency", hidden: true },
        { key: "provisi", label: "Provisi", type: "currency", hidden: true },
        { key: "total", label: "Total Bayar", type: "currency" },
        { key: "sisa_pokok", label: "Saldo Buku", type: "currency" },
        { key: "kas", label: "Kas/Bank", type: "string", hidden: true },
        { key: "jurnal", label: "Jurnal", type: "badge", badgeMap: { ada: { label: "Ada", color: "green" }, belum: { label: "Belum", color: "orange" } } },
        { key: "status_koreksi", label: "Status", type: "badge", badgeMap: { batal: { label: "Dibatalkan", color: "red" }, pembalik: { label: "Pembalik", color: "orange" } } },
        { key: "sumber_proses", label: "Asal", type: "badge", badgeMap: BADGE_SUMBER_PROSES },
        { key: "deskripsi", label: "Keterangan", type: "string", hidden: true },
    ],
}

const BADGE_ASAL_MS: Record<string, { label: string; color: string }> = {
    M: { label: "M", color: "blue" },
    S: { label: "S", color: "green" },
}

const FILTER_ASAL_MS = [
    { label: "M - Manual", value: "M" },
    { label: "S - Sistem", value: "S" },
]

export const savingsHistoryConfig: ModuleConfig = {
    title: "History Transaksi Simpanan",
    description: "Riwayat setoran, pencairan/pengambilan, dan pembatalan simpanan anggota (M = Manual, S = Sistem).",
    rowKey: "no_bukti",
    searchPlaceholder: "No. bukti, kode, KPK, atau nama anggota",
    filterBaris: 4,
    filters: [
        { key: "jenis", label: "Jenis Simpanan", type: "select", options: [] },
        {
            key: "jenis_trx",
            label: "Jenis Transaksi",
            type: "select",
            options: [
                { label: "Setoran", value: "setoran" },
                { label: "Pencairan / Pengambilan", value: "pengambilan" },
                { label: "Batal / Pembalik", value: "batal" },
            ],
        },
        { key: "asal", label: "Asal (M/S)", type: "select", options: FILTER_ASAL_MS },
        { key: "dari", label: "Dari Tanggal", type: "date" },
        { key: "sampai", label: "Sampai Tanggal", type: "date" },
    ],
    columns: [
        { key: "tgl_transaksi", label: "Tanggal", type: "date", sortable: true },
        { key: "no_bukti", label: "No. Bukti", type: "string", mono: true },
        { key: "kode_agt", label: "Kode Agt", type: "string", mono: true },
        { key: "nik", label: "KPK", type: "string", hidden: true },
        { key: "nama", label: "Nama Anggota", type: "string" },
        { key: "nama_simpanan", label: "Jenis", type: "string" },
        {
            key: "jenis_trx",
            label: "Transaksi",
            type: "badge",
            badgeMap: {
                setoran: { label: "Setoran", color: "green" },
                pengambilan: { label: "Pencairan", color: "orange" },
                batal: { label: "Batal", color: "red" },
            },
        },
        { key: "rp_setoran", label: "Setoran", type: "currency" },
        { key: "rp_pengambilan", label: "Pencairan", type: "currency" },
        { key: "asal_ms", label: "Asal", type: "badge", badgeMap: BADGE_ASAL_MS },
        { key: "deskripsi", label: "Keterangan", type: "string" },
        { key: "opr", label: "Operator", type: "string", hidden: true },
    ],
}

export const loanHistoryConfig: ModuleConfig = {
    title: "History Transaksi Pinjaman",
    description: "Riwayat pencairan, angsuran, pelunasan, dan pembatalan pinjaman anggota (M = Manual, S = Sistem).",
    rowKey: "id_baris",
    searchPlaceholder: "No. bukti, no. pinjaman, kode, KPK, atau nama",
    filterBaris: 4,
    filters: [
        { key: "grup", label: "Grup", type: "select", options: [] },
        { key: "kredit", label: "Jenis Pinjaman", type: "select", options: [] },
        {
            key: "jenis_trx",
            label: "Jenis Transaksi",
            type: "select",
            options: [
                { label: "Pencairan", value: "pencairan" },
                { label: "Angsuran / Pelunasan", value: "angsuran" },
                { label: "Batal / Pembalik", value: "batal" },
            ],
        },
        { key: "asal", label: "Asal (M/S)", type: "select", options: FILTER_ASAL_MS },
        { key: "dari", label: "Dari Tanggal", type: "date" },
        { key: "sampai", label: "Sampai Tanggal", type: "date" },
    ],
    columns: [
        { key: "tanggal_angsuran", label: "Tanggal", type: "date", sortable: true },
        { key: "no_bukti", label: "No. Bukti", type: "string", mono: true },
        { key: "no_pinjaman", label: "No. Pinjaman", type: "string", mono: true, tautan: "/dashboard/loans/{no_pinjaman}" },
        { key: "kode_agt", label: "Kode Agt", type: "string", mono: true, hidden: true },
        { key: "nik", label: "KPK", type: "string", hidden: true },
        { key: "nama", label: "Nama Anggota", type: "string" },
        { key: "nama_kredit", label: "Jenis", type: "string" },
        {
            key: "jenis_trx",
            label: "Transaksi",
            type: "badge",
            badgeMap: {
                pencairan: { label: "Pencairan", color: "blue" },
                angsuran: { label: "Angsuran", color: "green" },
                batal: { label: "Batal", color: "red" },
            },
        },
        { key: "angsuran_ke", label: "Ke", type: "number" },
        { key: "pokok", label: "Pokok", type: "currency" },
        { key: "jasa", label: "Jasa", type: "currency" },
        { key: "total", label: "Nominal", type: "currency" },
        { key: "asal_ms", label: "Asal", type: "badge", badgeMap: BADGE_ASAL_MS },
        { key: "deskripsi", label: "Keterangan", type: "string" },
        { key: "opr", label: "Operator", type: "string", hidden: true },
    ],
}

export const coaConfig: ModuleConfig = {
    title: "Chart of Accounts (COA)",
    description: "Bagan akun klasifikasi pembukuan koperasi.",
    rowKey: "kode_perkiraan",
    searchPlaceholder: "Kode atau nama akun",
    filters: [
        { key: "d_k", label: "Saldo Normal", type: "select", options: [{ label: "Debet (D)", value: "D" }, { label: "Kredit (C)", value: "C" }] },
    ],
    columns: [
        { key: "kode_perkiraan", label: "Kode Akun", type: "string", sortable: true, mono: true },
        { key: "nama_perkiraan", label: "Nama Perkiraan", type: "string", sortable: true },
        { key: "nama_induk", label: "Induk", type: "string" },
        { key: "d_k", label: "D/K", type: "string", sortable: true },
        { key: "rp_saldo_awal", label: "Saldo Awal", type: "currency", sortable: true },
        { key: "rp_budget", label: "Anggaran", type: "currency", hidden: true },
        { key: "keterangan", label: "Keterangan", type: "string", hidden: true },
    ],
}

export const journalConfig: ModuleConfig = {
    title: "Jurnal Umum",
    description: "Baris jurnal pembukuan dari semua transaksi.",
    rowKey: "urutan",
    searchPlaceholder: "No. bukti, akun, atau keterangan",
    filters: [
        { key: "dari", label: "Dari Tanggal", type: "date" },
        { key: "sampai", label: "Sampai Tanggal", type: "date" },
        { key: "jenis", label: "Jenis", type: "select", options: [{ label: "Jurnal penyesuaian", value: "penyesuaian" }, { label: "Bukan penyesuaian", value: "umum" }] },
        { key: "asal", label: "Asal Posting", type: "select", options: FILTER_SUMBER_PROSES },
        { key: "sumber", label: "Sumber", type: "select", options: [
            { label: "Simpanan", value: "simpanan" },
            { label: "Pencairan Pinjaman", value: "pinjaman_tunai" },
            { label: "Angsuran Pinjaman", value: "pinjaman_tunai_rincian" },
            { label: "Angsuran KPR", value: "kpr_rincian" },
            { label: "SHU", value: "shu" },
            { label: "Jurnal Umum (web)", value: "jurnal" },
            { label: "Jurnal Penyesuaian (web)", value: "penyesuaian" },
            { label: "Kas", value: "kas" },
            { label: "Tanpa sumber (data lama)", value: "lain" },
        ] },
    ],
    columns: [
        { key: "tanggal_jurnalumum", label: "Tanggal", type: "date", sortable: true },
        { key: "nomor_bukti", label: "No. Bukti", type: "string", sortable: true, mono: true },
        { key: "kode_perkiraan", label: "Kode Akun", type: "string", sortable: true, mono: true },
        { key: "nama_perkiraan", label: "Nama Akun", type: "string" },
        { key: "deskripsi", label: "Keterangan", type: "string" },
        { key: "debit_jurnalumum", label: "Debit", type: "currency", sortable: true },
        { key: "kredit_jurnalumum", label: "Kredit", type: "currency", sortable: true },
        { key: "jenis", label: "Jenis", type: "badge", badgeMap: { penyesuaian: { label: "Penyesuaian", color: "indigo" } } },
        { key: "sumber_proses", label: "Asal", type: "badge", badgeMap: BADGE_SUMBER_PROSES },
        { key: "sumber_tipe", label: "Sumber", type: "string", hidden: true },
        { key: "opr", label: "Operator", type: "string", hidden: true },
    ],
}

/** Jurnal Penyesuaian: jurnal_umum berstatus Penyesuaian (nomor JP/), dasar kolom penyesuaian neraca lajur. */
export const adjustingConfig: ModuleConfig = {
    title: "Jurnal Penyesuaian",
    description: "Jurnal penyesuaian akhir periode (penyusutan, beban dibayar di muka, pendapatan diterima di muka, dan sejenisnya). Tersimpan di jurnal umum dengan status Penyesuaian dan ikut dalam laporan; dipisahkan di neraca lajur.",
    rowKey: "urutan",
    searchPlaceholder: "No. bukti, akun, atau keterangan",
    filters: [
        { key: "dari", label: "Dari Tanggal", type: "date" },
        { key: "sampai", label: "Sampai Tanggal", type: "date" },
        { key: "asal", label: "Asal Posting", type: "select", options: FILTER_SUMBER_PROSES },
    ],
    columns: [
        { key: "tanggal_jurnalumum", label: "Tanggal", type: "date", sortable: true },
        { key: "nomor_bukti", label: "No. Bukti", type: "string", sortable: true, mono: true },
        { key: "kode_perkiraan", label: "Kode Akun", type: "string", sortable: true, mono: true },
        { key: "nama_perkiraan", label: "Nama Akun", type: "string" },
        { key: "deskripsi", label: "Keterangan", type: "string" },
        { key: "debit_jurnalumum", label: "Debit", type: "currency", sortable: true },
        { key: "kredit_jurnalumum", label: "Kredit", type: "currency", sortable: true },
        { key: "sumber_proses", label: "Asal", type: "badge", badgeMap: BADGE_SUMBER_PROSES },
        { key: "opr", label: "Operator", type: "string", hidden: true },
    ],
}

export const karyawanMattelConfig: ModuleConfig = {
    title: "Karyawan Mattel",
    description: "Data karyawan dari HR Mattel; kolom Anggota terisi bila karyawan sudah terdaftar sebagai anggota.",
    rowKey: "id",
    searchPlaceholder: "NIK, nama, departemen, atau seksi",
    filters: [
        { key: "anggota", label: "Keanggotaan", type: "select", options: [{ label: "Sudah anggota", value: "ya" }, { label: "Belum anggota", value: "tidak" }] },
    ],
    columns: [
        { key: "status_agt", label: "Status", type: "badge", sortable: true,
            badgeMap: { ya: { label: "Anggota", color: "green" }, nama: { label: "Anggota (cocok nama)", color: "blue" }, tidak: { label: "Belum", color: "gray" } } },
        { key: "nik", label: "NIK", type: "string", sortable: true, mono: true },
        { key: "nama", label: "Nama", type: "string", sortable: true },
        { key: "deptname", label: "Departemen", type: "string", sortable: true },
        { key: "sectname", label: "Seksi", type: "string", sortable: true },
        { key: "grade", label: "Grade", type: "string", sortable: true },
        { key: "joindate", label: "Tgl Masuk", type: "date", sortable: true },
        { key: "tgl_lahir", label: "Tgl Lahir", type: "date", hidden: true },
        { key: "no_rek", label: "No. Rekening", type: "string", hidden: true },
        { key: "emphone", label: "Telepon", type: "string", hidden: true },
        { key: "plant", label: "Plant", type: "string", hidden: true },
        { key: "kode_agt", label: "Anggota", type: "string", mono: true },
    ],
}

export const userMobileConfig: ModuleConfig = {
    title: "User Mobile",
    description: "Akun aplikasi Android anggota (tabel app_user).",
    rowKey: "id",
    searchPlaceholder: "Username, kode anggota, KPK, nama, atau email",
    filters: [
        { key: "status", label: "Status", type: "select", options: [{ label: "Anggota baru (menunggu)", value: "menunggu" }, { label: "Sudah disetujui", value: "disetujui" }, { label: "Ditolak", value: "ditolak" }, { label: "Aktif", value: "true" }, { label: "Tidak aktif", value: "false" }] },
    ],
    columns: [
        { key: "username", label: "Username", type: "string", sortable: true },
        { key: "kode_agt", label: "Kode Anggota", type: "string", sortable: true, mono: true },
        { key: "nik", label: "KPK", type: "string", sortable: true, mono: true },
        { key: "nama", label: "Nama", type: "string", sortable: true },
        { key: "email", label: "Email", type: "string" },
        { key: "status_email", label: "Verifikasi Email", type: "badge", badgeMap: { ya: { label: "Terverifikasi", color: "green" }, belum: { label: "Belum", color: "orange" }, kosong: { label: "Belum ada", color: "gray" } } },
        { key: "status_tampil", label: "Status", type: "badge", sortable: true,
            badgeMap: { "true": { label: "Aktif", color: "green" }, "false": { label: "Tidak aktif", color: "gray" }, "menunggu": { label: "Menunggu", color: "orange" }, "ditolak": { label: "Ditolak", color: "red" } } },
        { key: "punya_token", label: "Notifikasi", type: "boolean", hidden: true },
        { key: "dibuat", label: "Dibuat", type: "date", sortable: true },
        { key: "diubah", label: "Diubah", type: "date", hidden: true },
    ],
}

export const potonganConfig: ModuleConfig = {
    title: "Transaksi Potongan Gaji",
    description: "Proyeksi potongan gaji bulan berjalan untuk anggota aktif, dihitung langsung dari data (rumus sama dengan hasil generate desktop).",
    rowKey: "kode_agt",
    searchPlaceholder: "Kode, KPK, atau nama",
    filters: [
        { key: "status_staff", label: "Staff", type: "select", options: [{ label: "Staff", value: "Staff" }, { label: "No Staff", value: "No Staff" }] },
    ],
    columns: [
        { key: "kode_agt", label: "Kode Anggota", type: "string", sortable: true, mono: true },
        { key: "nik", label: "KPK", type: "string", sortable: true },
        { key: "nama", label: "Nama Lengkap", type: "string", sortable: true },
        { key: "status_staff", label: "Staff", type: "badge", sortable: true, hidden: true,
            badgeMap: { "Staff": { label: "STAFF", color: "indigo" }, "No Staff": { label: "NON-STAFF", color: "orange" } } },
        { key: "bank_nama", label: "Bank", type: "string", sortable: true, hidden: true },
        { key: "bank_no_rek", label: "No. Rekening", type: "string", hidden: true },
        { key: "s_wajib", label: "S. Wajib", type: "number", sortable: true },
        { key: "s_sukarela", label: "S. Sukarela", type: "number", sortable: true },
        { key: "koperasi", label: "Pinj. Koperasi", type: "number", sortable: true },
        { key: "bank", label: "Pinj. Bank", type: "number", sortable: true },
        { key: "kpr", label: "KPR", type: "number", sortable: true },
        { key: "adm", label: "Adm Bank", type: "number", sortable: true },
        { key: "total", label: "Total", type: "number", sortable: true },
        // Total dari hasil generate terakhir aplikasi desktop (temp_potongan_all), pembanding proyeksi.
        { key: "snap_total", label: "Generate Terakhir", type: "number", sortable: true },
    ],
}
