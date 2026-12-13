---
judul: Program kupon hadiah dan penukarannya
ringkasan: Membagikan kupon hadiah (sembako, dll.) kepada anggota yang mencairkan pinjaman dalam periode tertentu, membagi ke sesi penukaran, dan menukarnya.
menu: /dashboard/kupon
---
Menu **Komunikasi → Program Kupon** dipakai untuk membuat program kupon. Menu **Komunikasi → Tukar Kupon** dipakai petugas di lokasi penukaran. Kedua izin diatur terpisah di Kelola Hak Akses.

Kupon **tidak dicatat di pembukuan**. Biaya hadiah dibukukan sendiri lewat Jurnal Umum bila perlu.

## Alur singkat

1. **Program baru**: isi nama, hadiah, periode **tanggal cair pinjaman** (dari–sampai, termasuk kedua tanggal), dan tanggal kupon berlaku. Syarat tambahan opsional: sumber pinjaman (Koperasi, Bank / pihak lain, KPR), plafon minimal per pinjaman, dan status anggota.
2. **Tambah sesi**: tanggal, jam, lokasi, kuota, dan **warna kupon**. Warna ini menjadi warna kupon di HP anggota.
3. **Saring & Bagi** (tombol di kartu program, paling atas halaman program): sistem mencari anggota aktif yang punya pinjaman cair dalam periode (pinjaman yang pencairannya dibatalkan tidak dihitung). **Satu anggota mendapat satu kupon**, walau meminjam lebih dari sekali. Anggota diisikan ke sesi berurutan sampai kuota penuh, menurut urutan yang dipilih (nama, kode anggota, atau tanggal cair).
4. **Periksa daftar anggota**: centang anggota lalu **Geser ke** sesi lain bila perlu. Tombol hapus mengeluarkan anggota dengan alasan. **Tambah manual** menambah anggota aktif mana pun (tidak harus memenuhi syarat), dengan alasan.
5. **Terbitkan**: semua kupon mendapat kode `KPN-XXXXXX`. Anggota menerima notifikasi (HP, aplikasi, email), dan kupon tampil di menu **Kupon saya** aplikasi anggota.

Tips: hitung kebutuhan kuota dulu. Total kuota semua sesi sebaiknya sama atau lebih dari perkiraan jumlah anggota yang lolos, supaya semua anggota mendapat sesi pada Saring & Bagi pertama.

Program draf bisa diubah, disaring ulang, atau dihapus, langsung dari kolom **Aksi** di daftar program (ikon pensil dan tempat sampah) atau dari halaman program. Saring ulang mengatur ulang geseran dan anggota yang dikeluarkan, tetapi tambahan manual tetap. Program yang sudah terbit atau selesai tidak bisa diubah maupun dihapus (riwayat penukaran disimpan). Program yang **dibatalkan** boleh dihapus; seluruh kupon dan riwayat penukarannya ikut terhapus dan tidak bisa dikembalikan.

## Setelah terbit

| Aksi | Keterangan |
| --- | --- |
| Geser kupon | Kupon yang belum ditukar boleh pindah sesi; anggota diberi tahu jadwal barunya. Kode dan QR tetap. |
| Keluarkan | Kupon menjadi *Dibatalkan*, anggota diberi tahu. |
| Tambah manual | Kupon langsung aktif dan anggota diberi tahu. |
| Kirim pengingat (ikon lonceng di sesi) | Ke anggota sesi itu yang belum menukar. |
| Selesaikan | Program ditutup; kupon tidak bisa ditukar lagi. |
| Batalkan program | Semua kupon yang belum ditukar batal, anggota diberi tahu alasannya. |

Jumlah per sesi yang melebihi kuota ditandai merah.

## Tukar Kupon

1. Pindai QR kupon di HP anggota (**Pindai QR**), atau ketik **kode kupon**, **kode anggota**, atau **nama**. Anggota pengguna aplikasi Android lama cukup menyebut kode anggotanya.
2. Periksa nama dan warna sesi pada kartu, isi **Diambil oleh** bila diwakilkan, lalu **Serahkan**.
3. Bila muncul **Perhatian** (bukan jadwal sesinya, atau anggota sudah keluar), petugas memutuskan. **Tetap serahkan** dicatat.
4. Kupon yang sudah ditukar ditolak dan menampilkan kapan serta oleh siapa. Dua petugas yang menekan bersamaan tidak bisa menukar kupon yang sama dua kali.

Salah tekan? Pemegang izin *ubah* Tukar Kupon bisa **Batalkan penukaran** dengan alasan.

## Laporan

Bagian **Laporan** di halaman program memuat rekap per sesi (kupon, ditukar, belum, di luar sesi) dan daftar kupon. Tersedia **Cetak** dan **Ekspor**. Cetak daftar sebelum hari penukaran sebagai cadangan bila sinyal di lokasi buruk.

## Pertanyaan umum

**Daftar Anggota penerima masih kosong.** Anggota belum disaring. Sistem tidak memilih anggota sendiri; klik **Saring & Bagi** di kartu program lalu **Ya**. Daftar terisi setelahnya. Bila tetap kosong, tidak ada anggota yang cocok: periksa periode tanggal cair, sumber pinjaman, plafon minimal, dan status anggota pada **Ubah program**.

**Muncul "N anggota belum mendapat sesi".** Kuota semua sesi lebih kecil dari jumlah anggota yang lolos. **Terbitkan ditolak** sampai semua anggota mendapat sesi. Pilih salah satu:
- naikkan kuota sesi (ikon pensil di sesi) atau **Tambah sesi**, lalu klik **Saring & Bagi** lagi; atau
- centang anggota tanpa sesi di daftar lalu **Geser ke** sesi yang dipilih (geseran manual boleh melebihi kuota, ditandai merah).

**Anggota yang seharusnya dapat tidak masuk daftar.** Penyebab umum: pinjamannya cair di luar periode, sumbernya tidak dicentang, plafonnya di bawah batas minimal, pencairannya dibatalkan, atau anggotanya sudah tidak aktif. Bila tetap ingin diberi kupon, pakai **Tambah manual** dengan alasan.

**Mengubah program setelah terbit.** Program yang sudah terbit tidak bisa diubah. Jadwal, lokasi, dan kuota sesi masih bisa diubah; bila jadwal atau lokasi berubah, anggota di sesi itu otomatis diberi tahu.

**Anggota belum menerima kupon.** Kupon baru dikirim ke anggota setelah **Terbitkan**. Program yang masih **Draf** belum terlihat di aplikasi anggota.
