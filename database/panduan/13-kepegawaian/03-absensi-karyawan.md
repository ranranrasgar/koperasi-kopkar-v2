---
judul: Absensi karyawan per periode gaji
ringkasan: Membuka periode gaji, mengisi kode kehadiran harian (ATN, RD, ABS, ANN, MED, MAT, UNP), mengisi hari kosong otomatis, absen selfie dari aplikasi karyawan, dan pindai QR.
menu: /dashboard/attendance
---
Menu: **Kepegawaian → Absensi Karyawan**. Izinnya baris **Absensi Karyawan** di Kelola Hak Akses.

## Membuka periode

Periode gaji diberi nama menurut bulan akhirnya. Dengan tanggal awal 23 (Pengaturan Gaji), periode **November 2026** = 23 Oktober s/d 22 November 2026. Pilih bulan di kotak periode lalu **Tampilkan**. Bila periode belum ada, tekan **Buka periode**. Rentang tanggalnya diambil saat dibuka dan tidak berubah walaupun Pengaturan Gaji diubah kemudian.

## Kode kehadiran

| Kode | Arti | Pengaruh ke gaji |
| --- | --- | --- |
| ATN | Hadir | Hari kerja dibayar: tunjangan transport dan makan |
| RD | Libur / hari istirahat | Tidak ada |
| ABS | Tidak hadir (X) | Upah dipotong 1/30 per hari |
| UNP | Izin tanpa upah | Upah dipotong 1/30 per hari |
| ANN | Cuti tahunan (L) | Tidak memotong upah, mengurangi sisa cuti |
| MED | Sakit (S) | Tidak memotong upah |
| MAT | Melahirkan (M) | Tidak memotong upah |

Pilih kode di kotak tanggal; isian langsung tersimpan. Pilih **-** untuk mengosongkan. Kolom di kanan menghitung jumlah per kode.

## Isi hari kosong

**Isi hari kosong (semua)** atau ikon tongkat di ujung baris karyawan mengisi hari yang masih kosong: cuti/izin yang disetujui di Cuti Karyawan mengisi kodenya (ANN, MED, MAT, UNP), hari yang punya absen dari aplikasi karyawan (selfie atau QR karyawan) menjadi ATN, hari kerja lain ATN, dan hari istirahat RD (Minggu; Sabtu juga bila Pengaturan Gaji 5 hari kerja). Isian yang sudah ada tidak berubah, jadi isi dulu ABS, cuti, atau sakit, lalu tekan tombol ini, lalu perbaiki hari libur bergilir bila ada.

## Absen dari aplikasi karyawan

Karyawan absen sendiri dari HP di aplikasi karyawan (**kry.kopkarmjsmattel.com**, menu **Absen**): kamera depan terbuka langsung (tidak bisa memilih foto lama), lokasi HP dibaca, lalu **Ambil foto & absen masuk/pulang**. Absen pertama hari itu = masuk, absen berikutnya (minimal 5 menit kemudian) = pulang.

- **Ditolak** bila HP berada di luar radius semua lokasi absen aktif, atau lokasi HP kurang akurat dari batas. Lokasi, radius, jam masuk, toleransi, batas akurasi, dan lama simpan foto diatur di **Kepegawaian → Pengaturan Gaji** (bagian Absensi aplikasi karyawan dan Lokasi Absen).
- **Telat** dicatat bila masuk lewat jam masuk + toleransi (hanya dicatat, tidak memotong gaji).
- **HP bukan HP terdaftar**: absen tetap tercatat, barisnya berwarna kuning dengan tombol **Tinjau**. Lihat fotonya, lalu tekan Tinjau bila wajar (atau hapus absennya). Ganti HP yang sah: Lepas HP di Data Karyawan.
- **Foto** selfie (tautan masuk/pulang) disimpan sesuai lama simpan (bawaan 3 hari) lalu dihapus otomatis. Foto absen yang perlu ditinjau ditahan sampai ditinjau.
- Bila kamera atau lokasi HP bermasalah, karyawan membuka **QR absen** di aplikasinya dan petugas memindainya dengan **Scan Absen** (tanpa foto dan lokasi).

## Pindai QR anggota Staff

Tombol **Scan Absen** juga mencatat jam masuk dan pulang dari **QR saya** aplikasi anggota untuk **anggota berstatus Staff**. Karyawan koperasi yang juga anggota ditolak di sini: ia memakai QR absen dari aplikasi karyawan. Pindai pertama hari itu masuk, berikutnya pulang. Daftar pindai mengikuti rentang periode yang dipilih; jam bisa dikoreksi atau dihapus dengan ikon pensil dan tempat sampah.
