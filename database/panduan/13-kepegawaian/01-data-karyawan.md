---
judul: Data karyawan koperasi
ringkasan: Menambah dan mengubah karyawan yang digaji koperasi, tautan ke anggota, dan isian gaji (UMK, tunjangan jabatan, status PTKP).
menu: /dashboard/kepegawaian/karyawan
---
Menu: **Kepegawaian → Data Karyawan**. Izinnya baris **Data Karyawan** di Kelola Hak Akses (bawaan: superadmin dan grup admin; isi gaji bersifat pribadi).

Karyawan di sini adalah **karyawan koperasi sendiri** (kasir toko, staf keuangan, dan sebagainya), bukan anggota berstatus Staff. Status Staff/No Staff di data anggota adalah golongan karyawan Mattel untuk potongan gaji.

## Menambah karyawan

1. Tekan **Tambah**.
2. Tab **Data diri**: **Kode karyawan** (mis. `K015`, sama dengan nomor karyawan di slip lama; tidak bisa diubah setelah disimpan), nama, jenis kelamin, NIK KTP, NPWP. **Kode anggota** diisi bila karyawan itu juga anggota koperasi: dipakai untuk menarik cicilan pinjaman koperasinya sebagai potongan. Absensi karyawan tidak memakai QR anggota, tetapi aplikasi karyawan (lihat di bawah). Satu anggota hanya bisa tertaut ke satu karyawan.
3. Tab **Pekerjaan**: status (Kontrak/Tetap), tanggal masuk, akhir kontrak (EOC), bidang, jabatan, atasan, dan centang **Masih bekerja (aktif)**. Karyawan tidak aktif tidak ikut dihitung di periode gaji berikutnya.
4. Tab **Gaji & rekening**: **UMK**, **Tunjangan jabatan**, **Status PTKP** (menentukan kategori tarif PPh 21), bank, nomor dan atas nama rekening.
5. **Simpan**.

## Dasar hitung dari isian ini

| Kolom | Dipakai untuk |
| --- | --- |
| Jml. Upah = UMK + tunjangan jabatan | Upah lembur per jam (jml. upah / 173), JHT, JP, dan BPJS Kesehatan |
| UMK dan tunjangan jabatan | Dipotong per hari tidak hadir: hari / 30 x nilainya |
| Status PTKP | Kategori TER: A (TK/0, TK/1, K/0), B (TK/2, TK/3, K/1, K/2), C (K/3) |

Mengubah UMK atau tunjangan berlaku untuk hitungan gaji berikutnya; slip periode yang sudah final tidak berubah.

## Akun aplikasi karyawan (kry.)

Karyawan koperasi punya aplikasi HP sendiri di alamat **kry.kopkarmjsmattel.com** (bisa dipasang ke layar utama seperti aplikasi anggota). Akunnya **terpisah dari akun anggota**: karyawan yang juga anggota tetap memakai akun anggotanya di aplikasi anggota, dan akun karyawan di aplikasi karyawan.

Kartu **Akun Aplikasi Karyawan** di bawah daftar karyawan berisi semua karyawan aktif:

1. **Buat akun**: membuat akun dan password sementara. Password tampil **sekali saja**: salin lalu sampaikan langsung ke karyawan. Ia masuk dengan **kode karyawan** (mis. `K001`) dan password itu, lalu wajib membuat password sendiri.
2. **Password sementara**: untuk karyawan yang lupa password. Password lama tidak berlaku lagi dan HP yang sedang masuk akan keluar.
3. **Nonaktifkan / Aktifkan**: karyawan yang dinonaktifkan tidak bisa masuk. Karyawan yang tidak dicentang **Masih bekerja (aktif)** juga otomatis tidak bisa masuk.
4. **Lepas HP**: HP pertama yang dipakai karyawan untuk absen menjadi **HP terdaftar** (kolom HP terdaftar). Absen dari HP lain tetap tercatat tetapi ditandai untuk ditinjau. Bila karyawan ganti HP, tekan Lepas HP; HP yang dipakai absen berikutnya menjadi HP terdaftar.

Kolom **Masuk terakhir** menunjukkan kapan karyawan terakhir masuk ke aplikasi. Absensi selfie sudah tersedia (lihat Absensi karyawan); cuti, gaji, dan tugas survei di aplikasi karyawan menyusul bertahap.
