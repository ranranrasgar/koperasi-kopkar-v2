# Desain: Aplikasi Karyawan Koperasi (`kry.kopkarmjsmattel.com`)

Tanggal: 14 Desember 2026. Status: rancangan lengkap (semua pertanyaan dijawab 14 Desember), menunggu persetujuan untuk mulai Fase 1. Belum ada kode.

## Maksud
Karyawan koperasi (tabel `karyawan`, **bukan** `karyawan_mattel` dan **bukan** anggota) memakai HP pribadi untuk absen selfie + radius,
mengajukan cuti/sakit, melihat gaji dan lembur, mengelola akun, dan mengerjakan tugas survei lapangan atas pengajuan pinjaman beragunan.

## Keputusan pengguna (14 Desember)
1. Karyawan bukan anggota. Bila ia juga anggota, akunnya **terpisah**. Alamat sendiri `kry.kopkarmjsmattel.com`, tetapi kodenya tetap di
   workspace `anggota/` (tidak membuat project/build/container baru), hanya beda alamat.
2. Lokasi dan radius absen diatur admin.
3. Toleransi keterlambatan diatur admin.
4. QR absen karyawan terpisah dari QR anggota: tabel sendiri yang menunjuk `karyawan`, tidak membaca tabel `anggota`.
5. Cuti, sakit, dan izin lain disetujui admin. Sakit wajib melampirkan surat dokter.
6. Admin melihat daftar pengajuan beragunan yang perlu disurvei dan menugaskannya ke karyawan tertentu.
7. HP pribadi.
8. Foto selfie disimpan 3 hari (bawaan), lama simpan bisa diatur admin.
9. Selfie yang bertanda "perlu ditinjau" ditahan sampai admin memeriksanya.
10. Absen di luar radius **ditolak**.
11. Keterlambatan sementara hanya dicatat dan ditampilkan (tidak memotong gaji).
12. Survei: jenis dokumen/foto yang diminta ditentukan admin (fleksibel), dan surveyor mengisi taksiran harga agunan.
13. Absensi karyawan yang sudah tercatat di `absensi_staff` dipindah ke tabel baru.

## Bukan tujuan (versi pertama)
- Pengenalan wajah otomatis.
- Absen tanpa sinyal (waktu absen selalu waktu server).
- Lupa password mandiri lewat email: reset oleh admin di Data Karyawan.
- Persetujuan cuti bertingkat (atasan lalu admin).
- Hasil survei langsung mengubah data agunan tanpa diterima admin.

## Anti-tujuan
- Sesi karyawan berlaku di `anggota.` atau sebaliknya; karyawan melihat data karyawan lain; surveyor melihat saldo atau data keuangan pemohon.
- Kamera/GPS ikut terbuka di aplikasi anggota.
- Media (selfie, surat dokter, foto survei) disimpan di disk container (lihat Temuan di bawah).

## Arsitektur
- **Satu app, dua host.** `anggota/src/proxy.ts` melihat header host: bila diawali `kry.`, path `/x` di-rewrite ke `/kry/x`;
  di host lain path `/kry/*` dijawab 404. Pengembangan: `http://kry.localhost:3200` (uji: `kry.localhost:3201`).
- **Sesi sendiri.** Cookie host-only `kopkar_karyawan` (`kopkar_karyawan_uji` di server uji), token `buatToken('kry', ...)` dari
  `backend/src/anggota/token.ts` (rahasia sama, jenis berbeda sehingga tidak bisa dipakai sebagai sesi anggota). Gerbang `wajibKaryawan()`
  di setiap halaman dan server action karyawan (diperiksa ulang ke database: akun aktif, `karyawan.aktif`, password belum diganti).
- **Manifest dan service worker sendiri** untuk host `kry.` (nama, ikon, `start_url`, cakupan) supaya terpasang sebagai aplikasi terpisah.
- **Izin browser per host**: `next.config.ts` memberi `Permissions-Policy: camera=(self), geolocation=(self)` hanya bila host `kry.*`
  (`has: [{ type: 'host' }]`); host anggota tetap memblokir.
- Logika di `backend/src/karyawan/*` (akun, absensi, cuti, survei), dipakai PWA dan admin.
- Deploy: tanpa build atau container tambahan. Tambah DNS A `kry`, blok Nginx `server_name kry.kopkarmjsmattel.com` ke `127.0.0.1:3200`,
  sertifikat certbot; perbarui `docs/DEPLOY-VPS.md`. Tabel lewat `npm run anggota:pasang` (aman diulang).

## Data (tabel baru di `anggota-web.sql`)
| Tabel | Isi |
|---|---|
| `karyawan_akun` | `karyawan_id` (PK, FK cascade), `password_hash` (scrypt), `aktif`, `wajib_ganti_password`, `perangkat_hash`, `perangkat_nama`, `perangkat_pada`, `masuk_terakhir`. Username = `karyawan.kode` (K001). |
| `qr_karyawan` | `token`, `karyawan_id`, `berlaku_sampai` (awalan teks QR berbeda dari `KOPKAR1:`). |
| `absensi_lokasi` | `nama`, `lat`, `lng`, `radius_m`, `aktif` (bisa lebih dari satu kantor). |
| `absensi_karyawan` | `karyawan_id`, `tanggal`, `masuk`, `pulang`, sumber masing-masing (`selfie`/`qr`/`admin`), lat/lng/akurasi/jarak/lokasi untuk masuk dan pulang, `telat_menit`, `tanda text[]` (`perangkat_baru`), `ditinjau_oleh/pada`. UNIQUE (`karyawan_id`, `tanggal`). |
| `absensi_karyawan_foto` | `absensi_id`, `jenis` (`masuk`/`pulang`), `isi bytea`, `mime`, `dibuat_pada`. Dihapus setelah lama simpan. |
| `cuti_karyawan` | `karyawan_id`, `jenis` (ANN/MED/MAT/UNP), `dari`, `sampai`, `alasan`, `status` (`menunggu`/`disetujui`/`ditolak`/`batal`), `alasan_tolak`, `diputus_oleh/pada`. |
| `cuti_karyawan_lampiran` | surat dokter dan lampiran lain (bytea; wajib untuk MED). |
| `survei_jenis_berkas` | master yang diatur admin: `nama` (mis. Foto tampak depan, Foto akses jalan, Salinan PBB), `tipe` (`foto`/`dokumen`), `wajib_bawaan`, `urut`, `aktif`. |
| `survei_tugas` | `pengajuan_id`, `karyawan_id`, `ditugaskan_oleh`, `batas_waktu`, `catatan_admin`, `status` (`ditugaskan`/`dikerjakan`/`dikirim`/`diterima`/`dikembalikan`/`batal`), `taksiran_nilai numeric(20,4)`, `taksiran_dasar` (alasan/pembanding), isian kondisi, lat/lng kunjungan, waktu kirim, catatan tinjau. |
| `survei_tugas_berkas` | daftar berkas yang diminta untuk satu tugas (`tugas_id`, `jenis_berkas_id`, `wajib`): disalin dari master saat ditugaskan, admin boleh menambah/mengurangi. |
| `survei_berkas` | `tugas_id`, `jenis_berkas_id`, `isi bytea`, `mime`, `lat`, `lng`, `diambil_pada`, `uuid_klien` (UNIQUE, unggah ulang aman). |
| `karyawan_push` | langganan Web Push karyawan (kunci VAPID yang sama). |

Pengaturan di `pengaturan_web` (diatur di Kepegawaian → Pengaturan Gaji): jam masuk, jam pulang, toleransi telat (menit),
akurasi GPS maksimal (m), lama simpan selfie (hari, bawaan 3). Semua tabel media masuk daftar media `database/postgres/backup.mjs`.

## Alur
### Akun
Admin membuat akun di Data Karyawan (password sementara, `wajib_ganti_password`), bisa menonaktifkan, mereset password, dan melepas perangkat.
Login pertama di HP mendaftarkan perangkat itu (penanda acak di HP, hash di server).

### Absensi
1. Karyawan membuka Absen → GPS diminta → selfie diambil langsung dari kamera di halaman (`getUserMedia`, bukan pemilih file), dikompres di HP (±150 KB).
2. Server menghitung jarak ke lokasi aktif terdekat. **Ditolak** (tidak tercatat, pesan jelas di HP) bila jarak melebihi radius atau akurasi GPS lebih buruk
   dari batas pengaturan (lokasi tidak bisa dipastikan). Bila lolos: mencatat masuk (pertama hari itu) atau pulang (jeda 5 menit seperti `absenQr`),
   menghitung `telat_menit` terhadap jam masuk + toleransi (hanya dicatat dan ditampilkan), dan memberi tanda `perangkat_baru` bila HP bukan yang terdaftar.
3. QR karyawan (dari aplikasi karyawan) tetap bisa dipindai di admin (Scan Absen) sebagai cara cadangan; tercatat sumber `qr`.
4. Admin di Absensi Karyawan melihat jam, jarak, tanda, dan thumbnail selfie (selama belum terhapus), lalu menandai sudah ditinjau atau mengoreksi.
5. "Isi hari kosong" (`backend/src/gaji/periode.ts`) membaca `absensi_karyawan`, bukan lagi `absensi_staff` lewat `karyawan.anggota_id`.
   `absenQr` (absensi anggota Staff) tidak lagi menerima karyawan koperasi.
6. Pekerja harian di `anggota/src/instrumentation.ts` menghapus foto yang lebih tua dari lama simpan. Foto absensi bertanda yang belum ditinjau tidak dihapus;
   setelah ditinjau, lama simpan dihitung dari waktu tinjau.
7. Pemindahan data lama (sekali, aman diulang, lewat `anggota:pasang`): baris `absensi_staff` milik anggota yang tertaut ke `karyawan` disalin ke
   `absensi_karyawan` (sumber `qr`, `ON CONFLICT DO NOTHING`) lalu dihapus dari `absensi_staff` dalam satu transaksi. `-- --periksa` hanya melapor jumlahnya.

### Cuti dan izin
Karyawan mengajukan (jenis, tanggal, alasan, lampiran; MED wajib surat dokter) → admin menyetujui/menolak di menu baru Kepegawaian → Cuti Karyawan →
bila disetujui dan periode gaji masih draf, kode di `gaji_hadir` diisi untuk tanggal itu (periode final: ditolak dengan pesan). Karyawan mendapat push.

### Gaji dan lembur
Baca saja: slip dari `gaji_slip.hasil` untuk periode `final`, lembur dari `gaji_lembur`, kehadiran per periode.

### Survei lapangan
1. Admin membuka menu baru Penugasan Survei: daftar pengajuan dengan `jenis_kredit.pakai_agunan` di tahap verifikasi/appraisal beserta status survei.
2. Admin menugaskan ke karyawan (batas waktu, catatan, daftar berkas yang diminta: bawaan dari master Jenis Berkas Survei, bisa ditambah/dikurangi per tugas) → push ke HP karyawan.
3. Karyawan melihat tugasnya saja (nama pemohon, telepon, alamat agunan, catatan admin), mengisi formulir dan **taksiran harga agunan** beserta dasarnya,
   mengambil foto/dokumen sesuai daftar tugas. Kirim ditolak bila berkas wajib belum lengkap.
   Draf dan foto disimpan di HP (IndexedDB) bila sinyal lemah, diunggah satu per satu saat online (`uuid_klien` mencegah dobel), lalu Kirim.
4. Admin meninjau di Penugasan Survei / Tinjau Pengajuan: Terima (mengisi `pinjaman_agunan.nilai_pasar` dari taksiran, boleh disesuaikan admin saat menerima,
   serta `penilai`, `tgl_penilaian`; LTV dihitung ulang seperti alur yang ada) atau Kembalikan dengan catatan.

## Hak akses admin
Entri baru di `MENU`/`AKSES_HALAMAN`/`menu.ts`: Cuti Karyawan, Penugasan Survei (master Jenis Berkas Survei diatur di halaman yang sama). Akun karyawan memakai izin Data Karyawan; pengaturan absensi memakai izin Pengaturan Gaji;
tinjau absensi memakai izin Absensi Karyawan. Semua aksi admin memanggil `catatAksi`.

## Fase
1. Fondasi: host `kry.`, `karyawan_akun`, login/ganti password/keluar, manifest + service worker, akun dibuat dari Data Karyawan. **Selesai 14 Desember** (pendaftaran perangkat dipindah ke Fase 2 bersama absensi).
2. Absensi: lokasi/radius/jam/toleransi/lama simpan, absen selfie + GPS, QR karyawan, tinjau di admin, Isi hari kosong, pekerja hapus foto. **Selesai 14 Desember** (termasuk HP terdaftar).
3. Gaji dan lembur (baca saja). **Selesai 14 Desember** (slip hanya untuk periode final).
4. Cuti dan izin dengan persetujuan admin. **Selesai 14 Desember** (hanya hari kerja yang diisi). Push keputusan cuti menyusul 14 Desember.
5. Survei lapangan. **Selesai 14 Desember** tanpa draf luring (IndexedDB, menyusul). Push saat ditugaskan/dikembalikan menyusul 14 Desember (`backend/src/karyawan/push.ts`).
Setiap fase: uji backend (`npm test`), typecheck, coba di server uji, artikel panduan di `database/panduan`, entri WORKLOG.

## Temuan di luar modul ini
`pinjaman_dokumen` (dokumen agunan) ditulis ke disk di dalam container (`storage/dokumen-agunan`) tanpa volume Docker dan tidak ikut `backup.mjs`,
sehingga bisa hilang saat VPS diperbarui. Perlu diperiksa dan dibereskan terpisah, sebaiknya sebelum Fase 5.

## Pertanyaan terbuka
Tidak ada. Semua dijawab pengguna 14 Desember (keputusan 9-13).
