# Desain: Modul Kupon Anggota

Tanggal: 13 Desember 2026. Status: disetujui pendekatannya, menunggu persetujuan dokumen.

## Maksud dan alasan

Koperasi ingin membagikan kupon hadiah (sembako dan lain-lain, ditentukan admin) kepada anggota yang **mengambil pinjaman dalam periode tertentu**. Tujuannya apresiasi/promosi pinjaman. Anggota yang lolos menerima pemberitahuan dan kupon di aplikasi; kupon ditukar pada sesi penukaran yang dijadwalkan admin, dan **warna kupon berbeda per sesi** supaya petugas dan anggota langsung tahu jadwalnya.

## Tujuan
- Admin membuat program kupon, menyaring anggota yang lolos, membagi mereka ke sesi penukaran, meninjau, lalu menerbitkan.
- Anggota diberi tahu (notifikasi riwayat + Web Push + email) dan melihat kupon di PWA.
- Petugas menukar kupon dengan memindai QR atau mencari kode/kode anggota/nama; kupon tidak bisa dipakai dua kali.
- Laporan per sesi: sudah/belum ditukar, dapat dicetak/diekspor.

## Bukan tujuan (versi pertama)
- **Tidak ada jurnal/pembukuan** biaya hadiah (diputuskan pengguna). Akuntan mencatat sendiri lewat Jurnal Umum bila perlu.
- Tidak mengurangi stok kantin.
- Tidak ada layar kupon di aplikasi Android lama (diputuskan pengguna): anggota Android cukup menerima notifikasi; di lokasi petugas mencari kuponnya dengan kode anggota/nama.
- Anggota tidak memilih sesi sendiri.
- Jumlah kupon bertingkat menurut plafon: tidak; **1 anggota = 1 kupon per program**.
- Tidak ada kolom bagian/departemen baru di data anggota.

## Anti-tujuan (gagal walau "jalan")
- Satu kupon bisa ditukar dua kali, atau anggota tak berhak bisa mendapat kupon.
- Modul ini menyentuh mesin posting uang (`backend/src/posting/*`) atau mengubah data pinjaman.
- Anggota bisa melihat kupon anggota lain (setiap query PWA wajib memakai `anggotaId` dari sesi).

## Keputusan pengguna
1. Sesi penukaran ditetapkan admin (bukan dipilih anggota).
2. Pembagian ke sesi: **aturan otomatis + geser manual**.
3. Tanpa pembukuan pada versi pertama.
4. Android lama: cukup lewat pemberitahuan.
5. Pendekatan: modul kupon tersendiri (lihat Pendekatan).

## Pendekatan yang dipertimbangkan
1. **Modul Kupon tersendiri (dipilih).** Tiga tabel baru, logika di satu file backend dipakai admin dan PWA, memakai ulang QR (`qrcode-generator`, `PindaiQr`) dan sistem notifikasi yang sudah ada. Satu-satunya cara yang mencatat status per anggota dengan andal.
2. Menumpang Promo/Himbauan: sasaran hanya "semua/Staff/No Staff", tanpa status per anggota, tanpa QR, tanpa tanda ditukar. Ditolak.
3. Kupon sebagai notifikasi berkode saja tanpa tabel: tidak ada tempat andal untuk "sudah ditukar". Ditolak.

## Alur

### 1. Program (admin)
Field: nama program, deskripsi hadiah (teks, mis. "Paket Sembako: beras 5 kg, minyak 2 L, gula 1 kg"), gambar opsional (memakai `pengumuman_gambar`), periode pinjaman `tgl_dari`–`tgl_sampai` (inklusif), tanggal kedaluwarsa kupon, status `draf | terbit | selesai | batal`.

Syarat penyaringan:
- Wajib: anggota `aktif`, `tgl_keluar` kosong, punya pinjaman dengan **tanggal cair** (`pinjaman_tunai.tgl_pinjaman`, `kpr.tgl_pinjaman`) dalam periode.
- Opsional: sumber pinjaman (pinjaman tunai grup KOPERASI / BANK / PIHAK LAIN / KPR, centang), plafon minimal (pokok pinjaman), `status_staff`.
- Pinjaman yang dibatalkan tidak dihitung. Cara mengenalinya ikut aturan yang sudah dipakai query pinjaman (`frontend/src/lib/queries/pinjaman-sql.ts`, pembatalan BTLA / `sumber_proses = 'sistem_batal'`); `pinjaman_tunai.status` selalu kosong sehingga tidak bisa dipakai.
- Satu anggota dengan beberapa pinjaman tetap 1 kupon.

### 2. Sesi (admin)
Field: nama (mis. "Sesi 1"), tanggal, jam mulai–selesai, lokasi, warna (pilihan palet tetap ±8 warna yang kontras dengan teks putih), kuota, urutan.

### 3. Pembagian
- Admin memilih aturan urutan: **nama**, **kode anggota**, atau **tanggal cair pinjaman** (pinjaman pertama dalam periode). Sistem mengisi sesi berurutan sampai kuota tiap sesi penuh.
- Bila jumlah lolos > total kuota, sisa ditandai "belum dapat sesi" dan program **tidak bisa diterbitkan** sampai admin menambah kuota/sesi atau menggeser.
- Admin bisa menggeser satu/beberapa anggota ke sesi lain (boleh melebihi kuota dengan peringatan), dan mengeluarkan anggota tertentu dari program (dengan alasan).
- Selama `draf`, "Hitung ulang" menjalankan penyaringan + pembagian lagi; geseran manual hilang (diberi peringatan).

### 4. Pratinjau dan terbit
- Pratinjau: jumlah per sesi, daftar anggota per sesi, total paket hadiah.
- Terbitkan: membuat baris `kupon` (kode unik), mengubah status program ke `terbit`, lalu mengirim pemberitahuan per anggota lewat `kirimNotifikasi` (`backend/src/anggota/push.ts`): tercatat di `log_notifikasi` (sehingga juga terbaca di aplikasi Android), Web Push, dan email. Isi: nama program, sesi, tanggal/jam/lokasi, kode kupon, tautan `/kupon/<id>`.
- Setelah terbit: anggota masih bisa digeser antar sesi (kupon yang belum ditukar) dan anggota diberi tahu ulang; anggota bisa ditambahkan manual. Penyaringan ulang otomatis tidak dilakukan.
- **Tambah manual (keputusan pengguna):** admin boleh menambahkan anggota aktif mana pun tanpa harus memenuhi syarat, dengan alasan wajib (disimpan di kupon dan dicatat `catatAksi`).
- **Anggota berhenti memenuhi syarat setelah terbit (keputusan pengguna):** kupon tetap sah. Saat penukaran, bila anggota sudah keluar/tidak aktif, petugas melihat **peringatan** (bukan penolakan otomatis) dan memutuskan; keputusan "tetap serahkan" dicatat di kupon.
- Pengingat H-1 sesi ke yang belum menukar: tombol "Kirim pengingat" di halaman sesi (bukan penjadwal otomatis pada versi pertama).

### 5. Kupon di PWA
- Menu "Kupon Saya" (`anggota/src/app/(app)/kupon`) dan kartu di Beranda bila ada kupon aktif.
- Kartu bergaya tiket, warna = warna sesi: nama program, hadiah, sesi, tanggal/jam/lokasi, QR berisi kode kupon, kode pendek `KPN-XXXX` (huruf/angka tanpa yang mirip: 0/O, 1/I/L), status Aktif / Ditukar (waktu) / Kedaluwarsa / Dibatalkan.

### 6. Penukaran (admin)
- Halaman "Tukar Kupon": pindai QR (memakai `PindaiQr`) atau ketik kode kupon / kode anggota / nama.
- Tampil: nama, kode anggota, program, sesi (dengan warna), status.
- Tolak bila sudah ditukar (tampilkan kapan dan oleh siapa), kedaluwarsa, program batal. Bila **bukan sesinya**: peringatan + pilihan "tetap serahkan", dicatat `di_luar_sesi = true`.
- Kolom opsional "diambil oleh" (perwakilan).
- Tombol "Serahkan" mengubah status secara atomik: `UPDATE kupon SET status='ditukar', ... WHERE id=$1 AND status='aktif'` dan memeriksa jumlah baris; dua petugas yang menekan bersamaan tidak bisa menukar dua kali.
- Pembatalan penukaran (salah tekan): hanya pemegang izin ubah, dengan alasan, tercatat.

### 7. Laporan
Per program dan per sesi: jumlah kupon, sudah ditukar, belum, di luar sesi; daftar anggota dengan status; cetak (kop seperti dokumen cetak lain) dan ekspor. Daftar cetak juga cadangan bila sinyal di lokasi buruk.

## Data (tabel khusus web, di `database/postgres/anggota-web.sql`, dipasang `npm run anggota:pasang`)
- `kupon_program` (id, nama, hadiah, gambar_id, tgl_dari, tgl_sampai, tgl_kedaluwarsa, syarat jsonb, aturan_urut, status, dibuat/diubah oleh/pada, diterbitkan_pada/oleh).
- `kupon_sesi` (id, program_id FK CASCADE, nama, tanggal, jam_mulai, jam_selesai, lokasi, warna, kuota, urut).
- `kupon` (id, program_id FK, sesi_id FK nullable, anggota_id FK anggota, kode UNIQUE nullable, status `draf|dikeluarkan|aktif|ditukar|batal`, ditukar_pada, ditukar_oleh (opr), diambil_oleh, di_luar_sesi, alasan (keluarkan/batal), dibuat_pada; UNIQUE(program_id, anggota_id)).
  - *Keputusan pembangun:* baris `kupon` sudah dibuat saat penyaringan dalam `draf` (pembagian sesi dan geseran tersimpan di sini; `sesi_id` NULL = belum dapat sesi); dikeluarkan admin = `dikeluarkan` + alasan. Saat terbit, baris `draf` menjadi `aktif` dan diberi `kode`. "Hitung ulang" menghapus baris `draf`/`dikeluarkan` lalu menyaring ulang. Setelah terbit, dikeluarkan = `batal` + alasan.

## Keputusan pembangun lainnya (boleh dikoreksi pengguna)
- Status program: `draf` (bisa dihapus) → `terbit` → `selesai` (ditutup admin; penukaran dan geser berhenti) atau `batal` (semua kupon `aktif` menjadi `batal`, anggota diberi tahu). Program yang sudah terbit tidak bisa dihapus, hanya dibatalkan.
- Plafon minimal diperiksa **per pinjaman** (minimal satu pinjaman dalam periode dengan pokok ≥ batas), memakai `rp_pinjaman_pokok` untuk pinjaman tunai dan KPR.
- Batal penukaran: izin ubah pada menu **Tukar Kupon**.
- Kupon yang digeser tetap memakai kode/QR yang sama; kupon yang sudah ditukar tidak bisa digeser. Program yang berbeda saling lepas (anggota bisa punya kupon di beberapa program).
- FK ke `anggota`/`opr` ikut daftar FK yang dipasang ulang `anggota:pasang` (lihat catatan FK hilang di WORKLOG).
- Kedaluwarsa dihitung saat dibaca (`tgl_kedaluwarsa < hari ini`), tidak disimpan sebagai status.

## Kode
- `backend/src/kupon.ts`: saring, bagi, geser, terbit, tukar, batal tukar, pengingat, query laporan. Diuji di `backend/test/kupon.test.ts` (saringan periode inklusif, 1 kupon per anggota, kuota & sisa, tukar dua kali ditolak, di luar sesi, kedaluwarsa).
- Admin: `frontend/src/app/dashboard/kupon/**` (Program, detail program dengan tab Sesi/Anggota/Laporan, Tukar Kupon), server action `frontend/src/app/actions/kupon.ts` dengan `operatorAktif` + `catatAksi`.
- Izin baru di `MENU`/`AKSES_HALAMAN`/`menu.ts`: **"Program Kupon"** (kelola program; aksi tambah/ubah/hapus) dan **"Tukar Kupon"** (petugas penukaran) sebagai dua menu sidebar terpisah.
- PWA: halaman `kupon` + kartu Beranda, query di `backend/src/anggota/queries.ts` menerima `anggotaId` dari sesi.
- Panduan: artikel baru di `database/panduan` (admin: program & penukaran; anggota: kupon saya), lalu `npm run panduan:pasang`.
- Mode uji: semua tulis lewat `tx()` sehingga ikut rollback; kirim notifikasi hanya bila transaksi benar-benar di-commit (ikuti pola modul pengumuman yang sudah ada).
- Perbarui `docs/DEPLOY-VPS.md`/`update-vps.sh` hanya bila ada skrip pasang baru (rencana: tidak, karena memakai `anggota:pasang`).

## Diserahkan ke pembangun
Tata letak halaman admin mengikuti gaya halaman yang ada; palet warna sesi; format kode kupon yang tepat; bentuk ekspor (ikuti ekspor yang ada).
