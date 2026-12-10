---
judul: Transaksi potongan gaji
ringkasan: Komponen potongan gaji setiap anggota aktif, cara sistem menghitungnya, dan cara memakai daftarnya.
menu: /dashboard/deductions
---
Sebagian besar setoran simpanan wajib dan angsuran dibayar lewat **potongan gaji** karyawan Mattel. Halaman **Potongan Gaji → Transaksi Potongan** menghitung **proyeksi potongan bulan berjalan** untuk setiap anggota **aktif**, langsung dari data saat halaman dibuka.

## Komponen potongan per anggota

| Komponen | Sumber angka |
| --- | --- |
| Simpanan pokok | 0 (simpanan pokok dibayar sekali saat masuk) |
| Simpanan wajib | Nilai simpanan wajib bulanan di data anggota |
| Simpanan sukarela | Nilai simpanan sukarela bulanan di data anggota |
| Pinjaman koperasi | Angsuran **berikutnya** semua pinjaman grup KOPERASI yang belum lunas: pokok + jasa + adm + provisi sesuai jadwal tagih. **Angsuran terakhir** sebesar sisa pokok + sisa jasa kontrak, supaya pinjaman pas lunas |
| Pinjaman bank | Sama, untuk grup BANK / PIHAK LAIN |
| KPR | Angsuran per bulan setiap KPR yang belum lunas, maksimal sebesar sisa pokoknya; angsuran terakhir sebesar sisa pokok |
| Adm bank | Biaya adm bank dari Pengaturan Perusahaan (saat ini Rp 2.000) |
| **Total** | Jumlah semua komponen |

Rumusnya sama dengan proses *generate* potongan di aplikasi desktop. Kolom **Generate terakhir** menampilkan total hasil generate desktop terakhir sebagai pembanding; angkanya **ditandai** bila berbeda dari proyeksi (misalnya karena ada angsuran yang dicatat setelah generate). Kolom ini tidak ikut tercetak.

## Memakai halaman ini

- Saring **Staff / Non staff / Semua staff**, atau cari kode anggota, KPK, atau nama.
- Kolom **Rekening** menampilkan bank dan nomor rekening anggota.
- Tekan **Cetak** untuk daftar yang diserahkan ke bagian penggajian.

> **Penting:** Halaman ini **hanya proyeksi**. Tidak ada transaksi yang tersimpan. Setelah gaji dipotong, setiap setoran simpanan dan angsuran tetap harus **dicatat** di menu masing-masing (Setoran Simpanan, Setoran Angsuran), supaya saldo anggota dan jurnal ikut berubah.

Karena dihitung dari angsuran berikutnya, angka potongan seorang anggota otomatis berubah begitu angsuran bulan ini dicatat. Cetak daftar potongan **sebelum** mencatat angsuran bulan itu.

## Daftar potongan per periode

Halaman detail satu periode di **Generate & Posting** dan cetakannya memakai kolom yang sama dengan sistem desktop: KPK, Nama, CB (cara bayar, selalu P), Accrek, Namarek, Bank, Kota, Pokok, Wajib, Sukarela, Koperasi, Bank, Kpr, Adm Bank, Total, dan Keterangan. Klik nama untuk mengubah nominal. **Total** tidak termasuk Pokok, karena simpanan pokok diposting terpisah bila bagiannya dicentang. **Ekspor** tetap berupa file potongan untuk bank.

Di halaman detail periode, saring tabel dengan pencarian (kode, KPK, nama), **Staff**, dan **Tampilkan**: *Semua Anggota*, *Hanya yang dipotong*, atau *Hanya tidak dipotong*. **Cetak** dan **Ekspor** mengikuti filter yang sedang aktif. Pilih **Hanya yang dipotong** sebelum mengekspor file untuk bank, karena *Semua Anggota* ikut memuat anggota yang tidak dipotong.

### Peringatan pra-posting & pengaman potong ganda

Sebelum melakukan **Posting**, perhatikan panel peringatan otomatis di halaman detail periode:

- **Pinjaman bank penuh tenor masih bersaldo:** menampilkan pinjaman grup `BANK / PIHAK LAIN` yang hitungan cicilannya baru saja penuh dalam 2 bulan terakhir, tetapi sisa pokoknya masih di atas Rp 100. Pastikan sisa resmi ke bank agar tidak terlewat dari pemotongan gaji berikutnya.
- **Pinjaman sudah dibayar di bulan sama:** menampilkan pinjaman di draf potongan yang ternyata sudah punya bukti angsuran manual di bulan periode berjalan, supaya tidak terpotong ganda.
- Saat **Posting** dijalankan, angsuran yang cicilannya ternyata sudah melampaui `angsuran_ke` di draf otomatis **dilewati** dan dilaporkan (tidak menggagalkan posting seluruh bagian).
