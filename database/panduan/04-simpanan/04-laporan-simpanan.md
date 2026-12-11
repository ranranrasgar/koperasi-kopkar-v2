---
judul: Laporan simpanan
ringkasan: Rekap simpanan, buku simpanan, kartu simpanan anggota, grafik analisa, dan simpanan berjangka.
menu: /dashboard/savings
---
## Rekap Simpanan

**Simpanan → Rekap Simpanan** menampilkan setoran, pengambilan, dan saldo per jenis simpanan untuk setiap anggota aktif sampai tanggal yang dipilih (**S/d Tanggal**). Bisa disaring per status staff dan dicari dengan KPK atau nama.

## History Transaksi Simpanan

**Simpanan → History Transaksi** menampilkan riwayat lengkap transaksi simpanan (**Setoran**, **Pencairan / Pengambilan**, serta **Batal / Pembalik**) untuk mencari bukti transaksi setiap anggota secara cepat tanpa membuka saldo berjalan. Kolom **Asal** memakai penanda ringkas **`M`** = Manual dan **`S`** = Sistem (Potongan Gaji, SHU, Online, Pembatalan), dan dilengkapi filter Jenis Transaksi serta Asal (`M` / `S`).

## Buku Simpanan

**Simpanan → Buku Simpanan** berisi semua transaksi setoran dan pengambilan. Saring dengan **Jenis**, **Asal Posting**, **Dari Tanggal**, dan **Sampai Tanggal**, atau cari nomor bukti, kode anggota, KPK, atau nama. Kolom **Asal** menandai apakah transaksi diinput manual atau oleh sistem.

Kolom **Saldo** berlaku seperti rekening koran: saldo anggota untuk jenis simpanan itu **setelah** transaksi di baris tersebut. Saldo dihitung dari seluruh riwayat anggota, bukan hanya dari periode yang sedang ditampilkan, sehingga saldo baris terbaru sama dengan saldo akhir di Kartu Simpanan.

Karena saldonya berjalan, tabel ini hanya bisa diurutkan menurut **Tanggal** (terbaru atau terlama). Kolom lain sengaja tidak bisa diurutkan, supaya baris tetap kronologis dan saldo tetap terbaca.

Di ujung setiap baris Buku Simpanan dan Kartu Simpanan ada dua ikon: **Lihat bukti** menampilkan rincian transaksi dan jurnalnya, **Cetak ulang kwitansi** mencetak kwitansi bertanda *CETAK ULANG*. Keduanya hanya membaca.

### Membatalkan transaksi simpanan

Transaksi yang sudah diposting tidak bisa diubah atau dihapus. Bila salah, operator berizin **D** di baris Audit Data pada Kelola Hak Akses (awalnya hanya superadmin) membuka **Lihat bukti**, mengisi alasan minimal 10 karakter, lalu menekan **Batalkan Transaksi**.

- Transaksi asal tetap ada dan ditandai **Dibatalkan**. Sistem membuat bukti pembalik `BTL-...` bertanggal hari ini: setoran dibalik menjadi pengambilan dan sebaliknya, beserta jurnal kebalikannya. Bila nilainya salah, input ulang transaksi yang benar.
- Pembatalan tidak bisa diurungkan, dan bukti yang sudah dibatalkan atau bukti pembalik tidak bisa dibatalkan lagi.
- Ditolak bila saldo tersisa tidak cukup untuk membatalkan setoran, untuk bukti SHU, dan untuk bukti dari Potongan Gaji yang diposting di web.
- Di aplikasi anggota, pembalik tampil sebagai mutasi biasa.
- Semua pembatalan tercatat di **Sistem → Audit Data**, bagian Riwayat koreksi.
- Khusus **Superadmin** untuk transaksi **tahun buku berjalan** (belum tutup buku) dan bukan dari Potongan Gaji, tersedia opsi **Hapus Permanen** agar mutasi bulan asal (termasuk akun Bank) langsung bersih tanpa pembalik lintas bulan; arsip data & jurnalnya tetap tersimpan di **Audit Data**.

Klik **Kode Agt** atau **Nama** di tabel untuk membuka Kartu Simpanan anggota itu (bila Anda punya izin Kartu Simpanan).

Saat mencari anggota, muncul ringkasan di atas tabel:

- **Satu anggota cocok**: nama, kode, KPK, kartu **Total Simpanan**, dan satu kartu per jenis simpanan (saldo, jumlah setor, jumlah ambil). Klik kartu jenis untuk menampilkan buku jenis itu di tabel; klik **Total Simpanan** untuk kembali ke semua jenis. Tombol **Kartu Simpanan** membuka kartu anggota tersebut.
- **Beberapa anggota cocok**: daftar anggota beserta total simpanannya. Klik salah satu untuk memilihnya.

Saldo di ringkasan dihitung dari seluruh riwayat sampai filter **Sampai Tanggal** (bila diisi), sama dengan kolom Saldo. Filter **Dari Tanggal** dan **Jenis** hanya menyaring tabel. Ringkasan tidak ikut tercetak.

> **Tips:** Untuk membaca seperti rekening koran, cari satu anggota, klik kartu jenisnya, lalu klik judul kolom **Tanggal** untuk mengurutkan dari yang terlama.

## Kartu Simpanan

**Simpanan → Kartu Simpanan** menampilkan mutasi **satu anggota** per jenis simpanan dengan saldo berjalan, seperti buku tabungan.

1. Ketik kode anggota, KPK, atau nama, lalu pilih anggota.
2. Isi periode **Dari** dan **Sampai**.
3. Setiap jenis simpanan tampil sebagai **tab** beserta saldonya. Pilih tab untuk melihat tabelnya: saldo awal, baris setor/ambil, dan saldo akhir.
4. Tekan **Cetak** untuk mencetak kartu. Semua jenis ikut tercetak, bukan hanya tab yang terbuka.

Jika tidak ada transaksi pada periode itu, tampil *Tidak ada mutasi pada periode ini.*

## Grafik Analisa

**Simpanan → Grafik Analisa** menampilkan arus simpanan **per bulan** untuk tahun yang dipilih:

- **Arus Simpanan per Bulan**: batang kiri setoran (berwarna per jenis), batang kanan pengambilan.
- **Saldo Akhir per Bulan**: saldo seluruh simpanan di akhir tiap bulan.
- **Rincian per Bulan**: angka di balik grafik, termasuk saldo awal tahun dan total setoran/pengambilan.

## Simpanan Berjangka

**Simpanan → Simpanan Berjangka** menampilkan saldo simpanan berjangka (jenis 05) per anggota. Tombol **Setor** dan **Pengambilan** di halaman ini membuka form simpanan dengan jenis *Simpanan Berjangka* sudah terpilih. Klik nama anggota untuk membuka Kartu Simpanan anggota itu.
