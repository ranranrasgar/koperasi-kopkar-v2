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
3. **Saring & Bagi**: sistem mencari anggota aktif yang punya pinjaman cair dalam periode (pinjaman yang pencairannya dibatalkan tidak dihitung). **Satu anggota mendapat satu kupon**, walau meminjam lebih dari sekali. Anggota diisikan ke sesi berurutan sampai kuota penuh, menurut urutan yang dipilih (nama, kode anggota, atau tanggal cair).
4. **Periksa daftar anggota**: centang anggota lalu **Geser ke** sesi lain bila perlu. Tombol hapus mengeluarkan anggota dengan alasan. **Tambah manual** menambah anggota aktif mana pun (tidak harus memenuhi syarat), dengan alasan.
5. **Terbitkan**: semua kupon mendapat kode `KPN-XXXXXX`. Anggota menerima notifikasi (HP, aplikasi, email), dan kupon tampil di menu **Kupon saya** aplikasi anggota.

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
