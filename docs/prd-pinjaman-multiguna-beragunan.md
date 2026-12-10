# PRD Pinjaman Multiguna Beragunan ("MJS Sejahtera")

| | |
| --- | --- |
| Status | **Disetujui pengguna 10 Desember 2026** (pendekatan terintegrasi di menu Pinjaman Tunai & Jenis Pinjaman yang sudah ada) |
| Sumber | Dokumen *Pinjaman Multiguna Beragunan "MJS Sejahtera" — Konsep Ketentuan Program* (Program Kerja Tahun Buku 2027) |
| Modul Terkait | Data Master Jenis Pinjaman, Pengajuan Kredit, Pinjaman Tunai, Detail Pinjaman, Potongan Gaji, Akuntansi, PWA Anggota |

---

## 1. Latar Belakang & Tujuan

Program **Pinjaman Multiguna Beragunan "MJS Sejahtera"** adalah program pembiayaan baru KOPKAR MJS untuk Tahun Buku 2027 dengan agunan tanah/rumah bersertifikat (SHM/SHGB). Program ini ditujukan bagi anggota aktif untuk kebutuhan renovasi rumah, pembukaan/pengembangan usaha, serta kebutuhan keluarga lainnya dengan plafon **Rp 50.000.000 – Rp 100.000.000** dan tenor **24, 36, 48, atau 60 bulan**.

---

## 2. Arsitektur: Terintegrasi di Pinjaman Tunai yang Sudah Ada

Sesuai keputusan bersama, modul ini **tidak dibuat terpisah dari nol**, melainkan **menambah 1 Jenis Pinjaman baru** di `jenis_kredit` (misalnya **MJS Sejahtera**) dengan penanda aturan khusus, sehingga:
* **Tabel transaksi utama tetap sama** (`pengajuan_pinjaman`, `pinjaman_tunai`, `pinjaman_tunai_rincian`, `pinjaman_tunai_rincian_tagih`).
* **Akun COA** (Kredit, Jasa, Adm, Provisi) langsung diatur dari **Data Master → Jenis Pinjaman** (`/dashboard/settings/jenis-pinjaman`).
* **Pembayaran angsuran** otomatis ikut **Potongan Gaji** bulanan serta mendukung **Setoran Angsuran** manual, **Buku Pinjaman**, **Kredit Macet**, **SHU**, **Jurnal Umum**, dan **Audit Data** tanpa duplikasi mesin.

### Perbedaan Aturan Khusus MJS Sejahtera vs Pinjaman Biasa

| Aspek | Pinjaman Tunai Biasa | MJS Sejahtera (Beragunan) |
| --- | --- | --- |
| **Pengaturan di Jenis Pinjaman** | `Per` = `PER ANGSURAN` / `PER LAMA ANGSURAN` (Flat) | `Per` = **`ANUITAS`** (1%/bln atas sisa pokok) + centang **`Pakai Agunan`** |
| **Alur Pengajuan & Tinjau** | `Menunggu (P)` → `Disetujui (Y)` → `Cair` | Pengajuan + Upload Dokumen → Tinjau & Analisis **DSR ≤ 35%** + Appraisal Agunan **LTV ≤ 60%** → Pengikatan **APHT/Notaris** → `Disetujui (Y)` → `Cair` |
| **Biaya Pencairan** | Adm & Provisi ditagih di angsuran ke-1 | Adm **1%** dikenakan 1x saat pencairan, Provisi **Rp 0**; biaya notaris/APHT & asuransi dicatat transparan sebelum akad |
| **Pelunasan Dipercepat** | Sisa pokok + seluruh sisa jasa kontrak | **Tanpa penalti**: bayar sisa pokok + jasa berjalan s/d tanggal lunas + biaya roya (jasa bulan berikutnya **tidak** ditagih) |

---

## 3. Perubahan di Menu Admin & Aplikasi Anggota

### A. Data Master → Jenis Pinjaman (`/dashboard/settings/jenis-pinjaman`)
1. Dropdown **`Per`** (`bunga_per`) ditambah opsi ke-3: **`ANUITAS`** *(per bulan atas sisa pokok)*.
2. Bagian **Pengaturan Umum** ditambah kotak centang: **`Pakai Agunan`** (`pakai_agunan boolean`).
3. COA Kredit, Jasa, Adm, Provisi, batas minimal/maksimal plafon (50–100 jt), dan maksimal tenor (60 bln) diatur langsung di form yang sama.

### B. Admin — Menu Pinjaman Tunai yang Sudah Ada (Tanpa Menu Baru)
1. **Pengajuan Kredit (`/dashboard/loans/apply`):**
   * Pengajuan MJS Sejahtera masuk ke daftar yang sama dengan lencana **Beragunan** & status tahapannya.
   * Saat klik **Tinjau**, khusus pengajuan `pakai_agunan`, modal tinjauan otomatis menampilkan bagian tambahan:
     * **Dokumen Upload** (KTP, KK/Buku Nikah, Slip Gaji 3 bulan, RAB/Rencana Usaha, Sertifikat SHM/SHGB, Foto Agunan).
     * **Analisis DSR (≤ 35%) & Masa Kerja:** otomatis menarik angsuran koperasi berjalan + input penghasilan bersih & kewajiban luar.
     * **Appraisal Agunan (LTV ≤ 60%):** input jenis/no. sertifikat, masa berlaku SHGB, nilai pasar → otomatis menghitung plafon maksimal `60% × Nilai Pasar`.
     * **Checklist Pengikatan Agunan (Notaris/PPAT & APHT/HT)** + rincian biaya pengikatan & asuransi sebelum disetujui/dicairkan.
2. **Pencairan Pinjaman (`/dashboard/loans/create-cash`):**
   * Jika jenisnya `ANUITAS`, jadwal tagih dibuat dengan **rumus Anuitas 1%** (angsuran bulanan tetap, porsi pokok naik & jasa turun) dan **Adm 1%** dicatat saat pencairan.
3. **Detail Pinjaman (`/dashboard/loans/[no]`):**
   * Untuk pinjaman beragunan, tampil kartu **Info Agunan, APHT & Status Roya**, serta tombol **Pelunasan Dipercepat (Tanpa Penalti)** yang menghitung sisa pokok + jasa berjalan + biaya roya dan menutup pinjaman sebagai Lunas.

### C. Aplikasi Anggota / PWA (`anggota`)
1. **Menu Ajukan (`/ajukan`):**
   * Saat anggota memilih jenis beragunan (**MJS Sejahtera**), tampilan otomatis menyesuaikan:
     * **Simulasi Anuitas** (plafon 50–100 jt, tenor pilihan **24 / 36 / 48 / 60 bulan**, estimasi angsuran tetap & adm 1%).
     * Input tujuan (Renovasi / Usaha / Kebutuhan Keluarga), rencana penggunaan dana, penghasilan bersih, kewajiban lain, dan **upload dokumen persyaratan**.
     * **Pelacak Status Tahapan** + notifikasi push & email (template bisa diatur di Pengaturan Perusahaan).

---

## 4. Aturan Bisnis & Rumus Perhitungan

### 4.1. Rumus Anuitas (1% per bulan)
Dengan plafon disetujui $P$, suku bunga bulanan $r = 0{,}01$, dan tenor $n \in \{24, 36, 48, 60\}$:

$$A = \text{ROUND}\left(P \times \frac{r(1 + r)^n}{(1 + r)^n - 1}\right)$$

Untuk setiap angsuran ke-$k$ ($1 \le k \le n$):
* Jika $k < n$: $\text{Jasa}_k = \text{ROUND}(\text{SisaPokok}_{k-1} \times 0{,}01)$, $\text{Pokok}_k = A - \text{Jasa}_k$, $\text{SisaPokok}_k = \text{SisaPokok}_{k-1} - \text{Pokok}_k$.
* Jika $k = n$ (penyesuaian pembulatan akhir): $\text{Pokok}_n = \text{SisaPokok}_{n-1}$, $\text{Jasa}_n = \text{ROUND}(\text{SisaPokok}_{n-1} \times 0{,}01)$.

*Validasi terhadap tabel simulasi dokumen (cocok):*
* Rp 50.000.000: 36 bln = **Rp 1.660.715**, 48 bln = **Rp 1.316.692**, 60 bln = **Rp 1.112.222**.
* Rp 75.000.000: 36 bln = **Rp 2.491.073**, 48 bln = **Rp 1.975.038**, 60 bln = **Rp 1.668.334**.
* Rp 100.000.000: 36 bln = **Rp 3.321.431**, 48 bln = **Rp 2.633.384**, 60 bln = **Rp 2.224.445**.

### 4.2. Kelayakan, LTV, dan DSR
* **Keanggotaan:** Anggota aktif dan tidak memiliki tunggakan kewajiban di koperasi.
* **Plafon:** Rp 50.000.000 – Rp 100.000.000, serta $\le \mathbf{60\%}$ dari nilai pasar agunan hasil penilaian koperasi.
* **DSR:** Total angsuran bulanan (pinjaman koperasi aktif + kewajiban luar + angsuran pengajuan) $\le \mathbf{35\%}$ dari penghasilan bersih rutin terverifikasi.
* **Sisa Masa Kerja & SHGB:** Memeriksa batas pensiun (wajib sumber bayar lanjutan bila melewati) dan masa berlaku SHGB.

---

## 5. Rancangan Penambahan Skema Database

1. **`jenis_kredit`:** Tambah kolom `pakai_agunan boolean NOT NULL DEFAULT false` dan izinkan nilai `'ANUITAS'` pada pilihan `bunga_per` (atau kolom `metode_bunga varchar(10) DEFAULT 'FLAT'` yang dipetakan dari dropdown `Per`).
2. **`pinjaman_agunan`:** Berelasi ke `pengajuan_pinjaman_id` dan `pinjaman_tunai_id` (diisi saat cair): `tujuan`, `rencana_penggunaan`, `penghasilan_bersih`, `kewajiban_lain`, `dsr_persen`, `jenis_sertifikat` (`SHM`/`SHGB`), `no_sertifikat`, `atas_nama`, `hubungan_pemilik`, `shgb_berlaku_sampai`, `alamat_agunan`, `nilai_pasar`, `nilai_maks_ltv`, `tahap` (`verifikasi`, `appraisal`, `pengikatan`, `siap_cair`, `cair`, `ditolak`), `no_apht`, `tgl_apht`, `notaris`, `biaya_pengikatan`, `premi_asuransi`, `status_roya`, `tgl_roya`.
3. **`pinjaman_dokumen`:** Metadata dokumen persyaratan (`pengajuan_id`, `jenis_dokumen`, `nama_file`, `path_disk`, `ukuran`, `diunggah_pada`), file fisik disimpan di folder disk server (volume Docker khusus berkas agunan) agar ukuran database PostgreSQL tetap ringan.

---

## 6. Fase-Fase Pengerjaan

### Fase 1 — Pondasi Mesin Anuitas, Skema DB & Jenis Pinjaman
* Tambah opsi **`ANUITAS`** di dropdown `Per` + centang **`Pakai Agunan`** pada **Data Master → Jenis Pinjaman**.
* Buat fungsi murni `hitungJadwalAnuitas()` di `backend/src/posting/` (dengan penyesuaian pembulatan akhir) dan unit test terhadap tabel simulasi dokumen.
* Pasang tabel `pinjaman_agunan` dan `pinjaman_dokumen` lewat `anggota-web.sql` / `anggota:pasang`.

### Fase 2 — Simulasi Anuitas, Form Pengajuan & Upload Berkas di PWA Anggota
* Sesuaikan halaman `/ajukan` di `anggota/` agar saat memilih jenis `ANUITAS` / `pakai_agunan` otomatis tampil simulasi anuitas (24/36/48/60 bln), isian tujuan/penghasilan/kewajiban, serta upload dokumen persyaratan (KTP, slip gaji, RAB/usaha, sertifikat, foto agunan).
* Tampilkan pelacak tahapan pengajuan beragunan untuk anggota + notifikasi lonceng admin.

### Fase 3 — Panel Verifikasi, DSR 35%, & Appraisal LTV 60% di Pengajuan Kredit Admin
* Perluas modal **Tinjau Pengajuan** (`/dashboard/loans/apply`) untuk pengajuan beragunan: lihat/unduh berkas, kalkulator otomatis **DSR ≤ 35%**, form input agunan & **LTV ≤ 60%**, serta update tahapan + notifikasi push/email.

### Fase 4 — Pengikatan APHT/Notaris & Pencairan Anuitas Terintegrasi Akuntansi
* Tambahkan checklist pengikatan **APHT/Notaris & Asuransi** (rincian biaya transparan) sebelum pencairan.
* Sesuaikan mesin pencairan pinjaman (`cairkanPinjaman`) agar untuk `ANUITAS` memakai jadwal anuitas di `pinjaman_tunai_rincian_tagih`, memungut **Adm 1% saat pencairan**, menautkan `pinjaman_agunan.pinjaman_tunai_id`, dan mengirim email PDF jadwal anuitas ke anggota.

### Fase 5 — Pelunasan Dipercepat (Tanpa Penalti) & Roya Agunan
* Tambahkan kartu **Info Agunan & Roya** + fitur **Pelunasan Dipercepat** di Detail Pinjaman (`/dashboard/loans/[no]`): hitung sisa pokok + jasa berjalan s/d tanggal lunas + biaya roya, posting jurnal pelunasan, tandai pinjaman **Lunas** (penyesuaian `sqlLunasTunai` di `backend/src/pinjaman-sisa.ts`), dan catat status roya agunan.

### Fase 6 — Uji Menyeluruh, Pusat Panduan, & Peluncuran
* Unit test menyeluruh (anuitas, LTV, DSR, pencairan, potongan gaji, pelunasan dipercepat, paritas audit/neraca) dan uji end-to-end di database uji (`3101`/`3201`).
* Pembuatan artikel **Pusat Panduan** & deploy ke VPS (`update-vps.sh`).
