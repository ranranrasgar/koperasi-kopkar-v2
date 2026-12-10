---
judul: Karyawan Mattel
ringkasan: Data karyawan dari HR Mattel, status tautan anggota, dan aksi ubah atau hapus.
menu: /dashboard/members/karyawan-mattel
---
Halaman **Keanggotaan → Karyawan Mattel** berisi data karyawan dari HR Mattel: NIK, nama, departemen, seksi, grade, dan tanggal masuk. Kolom tambahan (tanggal lahir, nomor rekening, telepon, plant) bisa dimunculkan lewat tombol **Kolom**.

## Kegunaan

- **Mengecek calon anggota.** Pakai filter **Keanggotaan → Belum anggota** untuk melihat karyawan yang belum terdaftar sebagai anggota koperasi.
- **Mencocokkan data.** Kolom **Status** menandai keanggotaan: **Anggota** (tertaut langsung ke data anggota), **Anggota (cocok nama)** (belum tertaut, tetapi namanya sama persis dengan satu anggota; nama kembar tidak ditandai), atau **Belum**. Kolom **Anggota** menampilkan kode anggotanya. Filter Keanggotaan memakai kedua penanda ini.
- Cari dengan NIK, nama, departemen, atau seksi.

## Mengelola data karyawan

Operator dengan izin **Karyawan Mattel** atau **Daftar Nama Karyawan** dapat mengubah data karyawan. NIK tidak dapat diubah karena menjadi identitas karyawan. Perubahan dicatat di riwayat operator.

Karyawan hanya dapat dihapus bila belum tertaut langsung ke anggota atau akun aplikasi. Baris yang tertaut menonaktifkan tombol hapus. Aksi yang berhasil mengikuti database yang dipilih, termasuk database uji bila server uji sedang dipakai.

## Import & Update Massal (Excel / CSV)

1. Tekan tombol **Template Excel** di kanan atas untuk mengunduh file `template-karyawan-mattel.xlsx`.
2. Isi atau perbarui data sesuai kolom pada template (`NIK`, `Plant`, `Nama`, `Status`, `Departemen`, `Seksi`, `Grade`, `Tgl Masuk`, `Tgl Lahir`, `No. Rekening`, `No. HP`, `Alamat`). Kolom wajib: **NIK** dan **Nama**.
3. Tekan **Import Excel / CSV**, pilih file `.xlsx` atau `.csv` (maks. 5 MB), lalu tekan **Proses Import**.
   - **Jika NIK / KPK sudah ada:** field yang terisi dan berbeda otomatis diperbarui; sel kosong mempertahankan data lama, dan tautan ke anggota/akun aplikasi tetap aman.
   - **Jika NIK / KPK belum ada:** otomatis ditambahkan sebagai karyawan baru.
   - **Jika semua field sama:** dilewati tanpa perubahan.
