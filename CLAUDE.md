# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Koperasi Kopkar MJS 2000, v2: npm workspaces monorepo di atas PostgreSQL (hasil migrasi dari MySQL desktop `kopkar_mjs_2000`). Bahasa UI, komentar, dan pesan commit: Indonesia.

## Alur kerja agent (wajib)
- **Sebelum mulai, baca `docs/WORKLOG.md`** (status terakhir, hal yang belum selesai, jebakan). **Di akhir setiap sesi kerja, tambahkan entri baru di atas daftar log** (tanggal, yang dikerjakan, hasil verifikasi, yang tersisa). Agent berikutnya bergantung pada log itu.
- `frontend/` memakai Next.js 16 dengan breaking changes dari versi yang dikenal; baca panduan di `node_modules/next/dist/docs/` sebelum menulis kode Next.js dan perhatikan deprecation (contoh: `PageProps<"/path">`, `proxy.ts` menggantikan middleware, `connection()` dari `next/server`).
- Commit hanya bila diminta pengguna.

## Perintah
- Deploy produksi: Docker (`Dockerfile` satu image untuk admin + anggota + skrip database, `docker-compose.yml` db/admin/anggota, Nginx + HTTPS di host). Langkah lengkap: `docs/DEPLOY-VPS.md`. Bila menambah env, workspace, atau proses baru, perbarui ketiganya.
- Uji backend + mobile-api: `PG_URL=postgres://postgres:@127.0.0.1:5432/kopkar_mjs_2000 npm test` (root). Satu workspace: `npm test -w backend`. Satu file: `cd backend && PG_URL=... npx tsx --test test/simpanan.test.ts`.
- Typecheck frontend: `npm run typecheck -w frontend`. Tidak ada lint script dan tidak ada uji frontend.
- Web: `npm run dev` (root) atau `npm run dev -w frontend` (port 3100; `PG_URL`, `SESSION_SECRET`, `KOPKAR_UJI_ROLLBACK` dari `frontend/.env.local`, gitignored). Jangan menjalankan dua dev server utama: port 3100 sering sudah dipakai.
- Mode uji: setiap simpan dijalankan lalu langsung di-rollback (`tx()` di `lib/db.ts`), cocok untuk cek validasi satu transaksi. Kelola akses, operator, ganti password, dan saklar mode tidak ikut rollback. Diatur dari **Sistem & Pengaturan → Mode Uji / Live** (`pengaturan_web.mode_uji`, dibaca setiap transaksi; izin menu `Mode Aplikasi (web)`: superadmin + grup admin). Tabel dipasang `npm run pengaturan:pasang`. `KOPKAR_UJI_ROLLBACK=1/0` di env **mengunci** mode dan mengalahkan saklar (server uji memakai `0`); jangan isi di `.env.local` server utama. `modeUji()` sekarang async.
- Backup/restore seluruh database (data + media; semua media disimpan di database): `npm run backup -- --ke <folder>` dan `npm run restore -- <folder> [--periksa | --timpa --yakin <db>]`. Juga dari admin: menu Sistem & Pengaturan → Backup & Restore (`lib/cadangan.ts` menjalankan skrip yang sama; izin `MENU.backupRestore`). Rincian dan langkah pindah ke VPS di `database/postgres/README.md` bagian Backup dan restore.
- Database uji untuk menguji alur antar halaman (data benar-benar tersimpan): `npm run uji:reset` menyalin `kopkar_mjs_2000` ke `kopkar_mjs_2000_uji` (pg_dump/pg_restore, ±30 detik, sumber hanya dibaca), lalu `npm run dev:uji` menjalankan server kedua di port 3101 ke database uji (tanpa rollback, folder build `.next-uji`, `tsconfig.uji.json`, cookie `kopkar_sesi_uji`, banner ungu dan judul "[UJI]"). Bisa berjalan bersamaan dengan server utama; `uji:reset` boleh dijalankan saat server uji hidup.
- Pusat Panduan: `npm run panduan:pasang` membuat tabel `panduan_kategori`/`panduan` (`database/postgres/panduan.sql`, khusus web, tidak lewat `mapping.mjs`) dan menambahkan isi awal dari `database/panduan/NN-kategori/NN-artikel.md` yang belum ada dan memperbarui artikel yang belum disunting admin (`diubah_oleh = 'isi awal'`; cocok lewat slug; artikel yang sudah disunting admin tidak ditimpa). `-- --timpa` mengembalikan semua ke isi bawaan. Saat mengubah aturan transaksi atau halaman, perbarui juga artikel panduan terkait di `database/panduan`.
- API mobile (aplikasi Android): `PG_URL=... ANGGOTA_SESSION_SECRET=... npm start -w mobile-api` (port 8099, `/v1/Api.php?apicall=...`, `/v1/login.php`, `/v1/dashboard.php`, `/images/...`). Produksi: layanan compose `mobile`, `https://api.kopkarmjsmattel.com`. Sumber aplikasi Android: `android/` (dari `G:RhansoftAndroidKopkarMJS2000_Rhansoft_upgrade`), alamat server di `util/Api.java`.
- PWA anggota: `npm run dev:anggota` (port 3200; `PG_URL`, `ANGGOTA_SESSION_SECRET` dari `anggota/.env.local`) atau `npm run dev:anggota:uji` (port 3201, database uji). Typecheck: `npm run typecheck -w anggota`. PRD: `docs/prd-pwa-anggota.md`. Tabel khusus web anggota: `npm run anggota:pasang` (`database/postgres/anggota-web.sql`, aman diulang; juga memasang ulang FK ke `app_user`/`anggota`/`opr` yang hilang setelah migrasi ulang, membereskan baris yatim dulu; `-- --periksa` hanya melapor). Email: antrean `email_antrean` + pekerja di `instrumentation.ts` (`backend/src/email/`); SMTP lewat env `SMTP_HOST/PORT/SECURE/USER/PASS/FROM` (tanpa itu email hanya dicatat di log; **server uji tidak pernah mengirim email nyata**), `ANGGOTA_URL`/`ADMIN_URL` untuk tautan, `EMAIL_NOTIF_ADMIN` (alamat pengurus, koma) untuk email pengajuan baru; pendaftaran memverifikasi email dengan kode 6 angka (`backend/src/anggota/verifikasi-email.ts`). Panduan SMTP (Gmail/sandi aplikasi, batas harian, uji): `docs/smtp-email.md`; uji pengaturan: `npm run email:uji -- alamat@penerima.com`. Web Push: `backend/src/anggota/push.ts`, kunci `VAPID_*` harus sama di `anggota/.env.local` dan `frontend/.env.local`; pesan dari admin lewat menu Kirim Notifikasi.
- Migrasi MySQL ke PostgreSQL: lihat `database/postgres/README.md` (jangan `--reset` pada database yang dipakai). Setelah setiap migrasi wajib `npm run sequences:pasang` (sequence nomor bukti dinaikkan ke nomor terbesar di data, tidak pernah diturunkan). Indeks baru: tambahkan ke `EXTRA_INDEXES` di `mapping.mjs` dan `schema.sql`, lalu `npm run indeks:pasang` untuk database yang sudah ada.
- Nomor transaksi: selalu dari sequence (`nextval`), jangan `max()+1`. Bila terpaksa `max()+1` (mis. kode anggota BBTT-NNNN), lakukan di bawah `pg_advisory_xact_lock` dalam transaksi yang sama. Baris yang diubah bersamaan dikunci `SELECT ... FOR UPDATE` (anggota pada simpanan/pengajuan, pinjaman pada angsuran).
- Password operator: `npm run set-password -w frontend -- <nama>` (`--acak`, `--daftar`, `--buat-superadmin`). Mengubah database; jalankan hanya atas permintaan pengguna.

## Arsitektur
- `backend/src/posting/*`: satu-satunya tempat transaksi uang ditulis (simpanan, pinjaman tunai, KPR, angsuran, jurnal umum). Setiap posting satu transaksi lewat `withTx` (`backend/src/db.ts`) dan membuat jurnal ganda sendiri (`journal.ts`). Uang dihitung dengan `bigint` unit (`money.ts`), tidak pernah float. Impor antar file backend memakai ekstensi `.ts`.
- `frontend` memanggil mesin posting lewat server actions (`src/app/actions/transaksi.ts`); `actions/master.ts` dan `actions/pengajuan.ts` menulis data master/pengajuan dengan SQL langsung. Halaman membaca lewat `src/lib/queries/*` yang memakai `query()` dari `src/lib/db.ts` (numeric dan bigint menjadi `number` di sini; di backend tetap teks).
- Halaman bersifat server component per route di `src/app/dashboard/**` (tidak ada catch-all). Daftar generik memakai `ModuleConfig` di `src/config/modules.ts`; menu di `src/config/menu.ts`.
- **Hak akses**: setiap halaman wajib memanggil `wajibIzin("/dashboard/...")` (`src/lib/operator.ts`) karena layout tidak dijalankan ulang pada navigasi; server action memanggil `operatorAktif([MENU.x])`. Peta halaman ke nama menu desktop ada di `src/config/akses.ts` (`MENU`, `AKSES_HALAMAN`) dan harus sama persis dengan teks di tabel `opr_hak_akses`. Halaman baru = entri di `MENU`/`AKSES_HALAMAN` + `menu.ts`; satu izin hanya untuk satu menu sidebar karena matriks Kelola Hak Akses dibuat dari `allGroups` (izin lebih dari satu = sub-baris, beri nama di `LABEL_IZIN`). Grup `superadmin` lolos semua izin.
- Login operator (tabel `opr`, hash scrypt) dengan cookie sesi bertanda tangan 12 jam (`lib/sesi.ts`); `proxy.ts` mengarahkan yang belum login ke `/login`.
- `mobile-api`: pengganti penuh API PHP lama untuk aplikasi Android, kontrak JSON lama (`database/contract/mobile-api-shapes.json`, uji kontrak membandingkan bentuk JSON). **Aturan tidak boleh beda dari PWA**: login, lupa/ganti password, email, foto, dan pengajuan memanggil fungsi backend yang sama dengan `anggota/src/app/actions` (`backend/src/anggota/akun.ts`, `pengajuan.ts`, `foto.ts`, `token.ts`, `backend/src/mode-uji.ts`, `batas.ts`); ubah aturannya di backend, bukan di mobile-api. Semua data wajib `Authorization: Bearer <api_token>` (token `api` bertanda tangan `ANGGOTA_SESSION_SECRET`, 30 hari, batal saat password diganti); kdAnggota/noPinjaman dari aplikasi hanya dicocokkan dengan pemegang token (401/403). Pendaftaran akun hanya lewat PWA. Query baca di `backend/src/anggota/queries.ts` (menerima id). Parser numeric `pg` global: `mobile-api/src/db.ts` sengaja mengimpor `backend/src/db.ts` dulu supaya angka tetap number di JSON.
- `anggota/`: PWA anggota (Next.js, sesi `app_user` sendiri, tema sendiri). Aturan akun di `backend/src/anggota/akun.ts`. Setiap query data memakai `anggotaId` dari sesi (`lib/anggota.ts`), tidak pernah dari parameter. Relasi selalu lewat PK/FK id.
- Aktivitas Pengguna: `backend/src/aktivitas.ts` (tabel `pengguna_aktif`, `log_aktivitas`, dipasang `npm run pengaturan:pasang`). Sinyal online `POST /api/sinyal` dari `SinyalAktif` di admin dan PWA; Android lewat `pemakai()` di mobile-api. Aksi simpan admin dicatat di pembungkus server action lewat `catatAksi` (`lib/aktivitas.ts`); pembungkus baru wajib memanggilnya. Jangan mencatat password, isi pesan, atau isi form.
- `KOPKAR_UJI_ROLLBACK=1`: posting dijalankan lalu di-rollback (mode uji di web); kolom `opr` diisi nama operator yang login.

## Database
- Tabel memakai nama lama huruf kecil; tiap tabel punya `id bigint` dan FK `<induk>_id`, kunci bisnis lama (`kode_agt`, `no_pinjaman`) tetap `UNIQUE`. Uang `numeric(20,4)`, enum Y/N menjadi boolean, MySQL `user` menjadi `app_user`.
- Tidak ada ORM. SQL PostgreSQL: `$1`, `ILIKE`, `int / int` memotong (cast ke `numeric`), alias SELECT tidak bisa difilter.
- 16 tabel tidak dimigrasi (`SKIP_TABLES` di `database/postgres/mapping.mjs`: `absen`, `bukubesar`, `neraca_saldo`, ...); laporan diganti query langsung ke `jurnal_umum`. Absensi memakai tabel web `absensi_staff` (`anggota-web.sql`, `backend/src/absensi.ts`), khusus `status_staff` Staff.
- Perubahan skema: ubah `mapping.mjs`, jalankan `generate-schema.mjs`, lalu `migrate.mjs`. Jangan edit `schema.sql` manual.
- Password anggota di `app_user`: sebagian besar masih MD5 tanpa salt dari aplikasi lama; diganti bcrypt `$2y$` saat anggota login di PWA. Hanya PWA (akun milik anggota sendiri) yang boleh menulisnya, jangan dari form admin; satu-satunya pengecualian adalah password sementara dari User Mobile (`passwordSementaraAkun`, ikon kunci), yang menandai `app_user.wajib_ganti_password` sehingga PWA memaksa anggota menggantinya (`wajibMasuk` mengarahkan ke `/ganti-password`). `opr.password_hash` format `scrypt$salt$hash`.


## 🧭 Pedoman Perilaku Koding (Karpathy Guidelines)

> Sumber: https://github.com/multica-ai/andrej-karpathy-skills (turunan dari pengamatan Andrej Karpathy tentang kesalahan umum LLM saat menulis kode). **Ditambahkan, bukan menggantikan aturan di atas** - bila bentrok, aturan proyek di atas (batas 500 baris, catatan HANDOFF, sinkron antar proyek) yang berlaku. Bias pedoman ini ke arah hati-hati; untuk tugas sepele pakai penilaian sendiri.

### 1. Pikir dulu sebelum menulis kode
- Sebutkan asumsi secara eksplisit; bila ragu, tanya.
- Bila ada beberapa tafsir, sampaikan semuanya - jangan memilih diam-diam.
- Bila ada cara yang lebih sederhana, katakan; bantah bila perlu.
- Bila ada yang tidak jelas, berhenti dan sebutkan apa yang membingungkan.

### 2. Sederhana dulu
- Kode paling sedikit yang menyelesaikan masalah; tidak ada yang spekulatif.
- Tanpa fitur di luar permintaan, tanpa abstraksi untuk kode sekali pakai, tanpa "fleksibilitas" yang tidak diminta, tanpa penanganan galat untuk skenario mustahil.
- Bila 200 baris bisa jadi 50, tulis ulang.

### 3. Perubahan bedah (surgical)
- Sentuh hanya yang perlu; jangan "memperbaiki" kode, komentar, atau format di sekitarnya, dan jangan merefaktor yang tidak rusak.
- Ikuti gaya yang ada, walau Anda akan menulisnya lain.
- Kode mati yang sudah ada dan tidak terkait: sebutkan, jangan hapus. Impor/variabel/fungsi yang menjadi yatim karena perubahan SENDIRI: hapus.
- Ujinya: setiap baris yang berubah harus bisa ditelusuri ke permintaan pengguna.

### 4. Eksekusi berbasis tujuan
- Ubah tugas menjadi tujuan yang bisa diverifikasi (mis. "perbaiki bug" -> tulis uji yang mereproduksinya, lalu buat lulus; "refaktor X" -> uji lulus sebelum dan sesudah).
- Untuk tugas bertahap, tulis rencana singkat dengan cara verifikasi tiap langkah.

## Peraturan
- Setiap mulai kerja kamu panggil saya "Kakang Prabu"
- Gunakan Bahasa Sunda