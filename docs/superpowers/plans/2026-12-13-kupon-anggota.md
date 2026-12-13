# Modul Kupon Anggota — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin membuat program kupon, menyaring anggota yang mengambil pinjaman dalam suatu periode, membagi mereka ke sesi penukaran berwarna, menerbitkan kupon (notifikasi + PWA), dan petugas menukarnya dengan pindai QR/kode tanpa bisa dobel.

**Architecture:** Tiga tabel web baru (`kupon_program`, `kupon_sesi`, `kupon`) di `anggota-web.sql`. Seluruh aturan di `backend/src/kupon.ts` (dipakai admin dan PWA). Admin lewat server actions `frontend/src/app/actions/kupon.ts` + halaman `frontend/src/app/dashboard/kupon/**`; PWA lewat `anggota/src/app/(app)/kupon`. Notifikasi memakai `kirimNotifikasi` yang sudah ada. Tidak menyentuh `backend/src/posting/*`.

**Tech Stack:** Next.js 16 (baca `node_modules/next/dist/docs/` sebelum menulis kode Next), PostgreSQL via `pg` tanpa ORM, `node:test` + `tsx`, `qrcode-generator`, `jsqr` (komponen `PindaiQr`).

**Spec:** `docs/superpowers/specs/2026-12-13-kupon-anggota-design.md`

## Global Constraints
- Bahasa UI, komentar, pesan galat, dan commit: Indonesia.
- **Jangan commit kecuali pengguna meminta** (aturan proyek). Langkah "commit" di tugas diganti titik periksa: `git status` bersih dari berkas yang tidak terkait.
- **Jangan menjalankan skrip yang mengubah database asli `kopkar_mjs_2000` tanpa izin pengguna.** Pasang tabel dan jalankan uji terhadap database uji: `PG_URL=postgres://postgres:@127.0.0.1:5432/kopkar_mjs_2000_uji`.
- Tidak ada perubahan di `backend/src/posting/*`, tidak ada jurnal.
- 1 anggota = 1 kupon per program (`UNIQUE(program_id, anggota_id)`).
- Tanggal cair = `pinjaman_tunai.tgl_pinjaman` / `kpr.tgl_pinjaman`, periode inklusif. Pinjaman dibatalkan = `SUM(kredit_pokok - debit_pokok)` rinciannya ≤ 0 (pola `backend/src/pinjaman-sisa.ts`); `pinjaman_tunai.status` tidak dipakai.
- Syarat sumber pinjaman: grup `jenis_kredit.group_pinjaman` `'KOPERASI'`, `'BANK / PIHAK LAIN'`, dan `'KPR'` (tabel `kpr`). Plafon minimal per pinjaman memakai `rp_pinjaman_pokok`.
- Kode kupon: `KPN-` + 6 karakter dari `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, unik (ulangi bila bentrok).
- Status program `draf|terbit|selesai|batal`; status kupon `draf|dikeluarkan|aktif|ditukar|batal`; kedaluwarsa dihitung saat baca (`tgl_kedaluwarsa < current_date`).
- Setiap halaman admin memanggil `wajibIzin(...)`; setiap action memanggil `operatorAktif([MENU.x])` dan `catatAksi`. Jangan mencatat isi form.
- PWA: setiap query memakai `anggotaId` dari sesi (`anggota/src/lib/anggota.ts`), tidak pernah dari parameter.
- Mode uji: tulis lewat `tx()`; notifikasi hanya dikirim bila bukan mode uji (pola `jalankan` di `frontend/src/app/actions/pengumuman.ts`).

## Review Focus
- Dua petugas menekan "Serahkan" untuk kupon sama hampir bersamaan → hanya satu berhasil, yang lain melihat "sudah ditukar oleh X pukul Y". (Task 4: uji tukar ganda.)
- Anggota punya 2 pinjaman (tunai + KPR) dalam periode → tetap 1 kupon. (Task 2.)
- Pinjaman dalam periode yang pencairannya dibatalkan → tidak lolos. (Task 2.)
- Total kuota < jumlah lolos → sisanya `sesi_id NULL`, terbit ditolak dengan pesan jelas. (Task 2 & 3.)
- Anggota PWA membuka `/kupon/<id>` milik anggota lain → 404. (Task 7: query wajib `anggota_id = sesi`.)

---

### Task 1: Tabel kupon

**Files:**
- Modify: `database/postgres/anggota-web.sql` (tambah di akhir)
- Test: `backend/test/kupon.test.ts` (baru)

**Interfaces:**
- Produces: tabel
  - `kupon_program(id bigint identity PK, nama varchar(100) NOT NULL, hadiah varchar(500) NOT NULL, gambar_id bigint REFERENCES pengumuman_gambar(id) ON DELETE SET NULL, tgl_dari date NOT NULL, tgl_sampai date NOT NULL, tgl_kedaluwarsa date NOT NULL, syarat jsonb NOT NULL DEFAULT '{}', aturan_urut varchar(10) NOT NULL DEFAULT 'nama' CHECK IN ('nama','kode','tgl_cair'), status varchar(10) NOT NULL DEFAULT 'draf' CHECK IN (...), alasan_batal varchar(255), dibuat_oleh varchar(50), dibuat_pada timestamptz DEFAULT now(), diubah_pada timestamptz DEFAULT now(), diterbitkan_oleh varchar(50), diterbitkan_pada timestamptz, CHECK (tgl_dari <= tgl_sampai))`
  - `kupon_sesi(id, program_id bigint NOT NULL REFERENCES kupon_program(id) ON DELETE CASCADE, nama varchar(50) NOT NULL, tanggal date NOT NULL, jam_mulai time NOT NULL, jam_selesai time NOT NULL, lokasi varchar(100) NOT NULL, warna varchar(20) NOT NULL, kuota integer NOT NULL CHECK (kuota > 0), urut integer NOT NULL DEFAULT 0)`
  - `kupon(id, program_id bigint NOT NULL REFERENCES kupon_program(id) ON DELETE CASCADE, sesi_id bigint REFERENCES kupon_sesi(id) ON DELETE SET NULL, anggota_id bigint NOT NULL REFERENCES anggota(id) ON DELETE CASCADE, kode varchar(12) UNIQUE, status varchar(12) NOT NULL DEFAULT 'draf' CHECK IN (...), manual boolean NOT NULL DEFAULT false, alasan varchar(255), ditukar_pada timestamptz, ditukar_oleh varchar(50), diambil_oleh varchar(100), di_luar_sesi boolean NOT NULL DEFAULT false, peringatan_diabaikan varchar(100), dibuat_pada timestamptz DEFAULT now(), UNIQUE(program_id, anggota_id))` + indeks `(anggota_id)`, `(sesi_id)`.
  - FK ditulis inline supaya `anggota:pasang` ikut memasang ulang (cara ia membaca daftar FK dari berkas; cek bentuk yang ia kenali sebelum menulis).

- [ ] **Step 1: Uji gagal** — `test('tabel kupon terpasang')`: `SELECT to_regclass('kupon_program'), to_regclass('kupon_sesi'), to_regclass('kupon')` ketiganya tidak null. Ikuti pola `pool`/`inTx` dari `backend/test/anggota-pengajuan.test.ts`.
- [ ] **Step 2:** `cd backend && PG_URL=…_uji npx tsx --test test/kupon.test.ts` → FAIL.
- [ ] **Step 3:** Tulis DDL (`CREATE TABLE IF NOT EXISTS`), jalankan `PG_URL=…_uji npm run anggota:pasang`, lalu `-- --periksa` → semua FK terpasang.
- [ ] **Step 4:** Uji → PASS; jalankan `anggota:pasang` sekali lagi → tanpa tindakan (idempoten).

### Task 2: Program, sesi, saring dan bagi (draf)

**Files:**
- Create: `backend/src/kupon.ts`
- Test: `backend/test/kupon.test.ts`

**Interfaces:**
- Produces (semua `db: Db` dari `backend/src/db.ts`, dijalankan di dalam transaksi pemanggil):
  - `type SumberPinjaman = 'KOPERASI' | 'BANK / PIHAK LAIN' | 'KPR'`
  - `interface Syarat { sumber: SumberPinjaman[]; plafonMin: number | null; statusStaff: string[] | null }` (sumber kosong = semua)
  - `type AturanUrut = 'nama' | 'kode' | 'tgl_cair'`
  - `interface IsianProgram { id?: number; nama: string; hadiah: string; gambarId?: number | null; tglDari: string; tglSampai: string; tglKedaluwarsa: string; syarat: Syarat; aturanUrut: AturanUrut }`
  - `interface IsianSesi { id?: number; nama: string; tanggal: string; jamMulai: string; jamSelesai: string; lokasi: string; warna: string; kuota: number; urut: number }`
  - `class KuponSalah extends Error {}` — semua penolakan aturan.
  - `simpanProgram(db, i: IsianProgram, oleh: string): Promise<number>` — hanya status `draf` yang bisa diubah.
  - `hapusProgram(db, id: number): Promise<void>` — hanya `draf`.
  - `simpanSesi(db, programId: number, i: IsianSesi): Promise<number>`, `hapusSesi(db, sesiId: number): Promise<void>` — hapus ditolak bila ada kupon `aktif/ditukar` di sesi itu.
  - `saringDanBagi(db, programId: number): Promise<{ lolos: number; tanpaSesi: number }>` — hanya `draf`; menghapus baris `draf/dikeluarkan` (bukan `manual`), memasukkan anggota lolos, lalu mengisi sesi berurutan (`urut`, lalu id) sampai kuota.
  - `const WARNA_SESI: readonly { kunci: string; nama: string; hex: string }[]` — 8 warna kontras teks putih.

Penyaringan (satu SQL): anggota `aktif AND tgl_keluar IS NULL`, `status_staff` sesuai syarat; ada pinjaman tunai (join `jenis_kredit` untuk grup) atau KPR dengan `tgl_pinjaman BETWEEN tgl_dari AND tgl_sampai`, tidak dibatalkan, `rp_pinjaman_pokok >= plafonMin`; urut sesuai aturan (`tgl_cair` = MIN tanggal cair dalam periode, lalu nama).

- [ ] **Step 1: Uji gagal** (semua dalam `inTx`, data dari database uji, ekspektasi dihitung dengan SQL bantu, bukan angka tetap):
  - `saring: hanya pinjaman cair dalam periode, inklusif tgl_dari dan tgl_sampai` — buat program periode satu hari yang punya pinjaman; `lolos` = jumlah anggota distinct dari SQL bantu.
  - `saring: 2 pinjaman dalam periode tetap 1 kupon` — `SELECT count(*) FROM kupon WHERE program_id=$1 GROUP BY anggota_id HAVING count(*)>1` kosong.
  - `saring: pinjaman yang pencairannya dibatalkan tidak lolos` — batalkan satu pencairan lewat `batalBukti` (jenis `pencairan`) di dalam tx, saring ulang, anggotanya hilang (bila ia tidak punya pinjaman lain di periode).
  - `saring: syarat sumber KPR saja dan plafon minimal`.
  - `bagi: kuota 2+3 untuk 7 lolos → 2, 3, tanpaSesi 2`, urutan `nama` sesuai `ORDER BY nama`.
  - `program terbit tidak bisa diubah atau disaring ulang` (set status via SQL) → `KuponSalah`.
- [ ] **Step 2:** jalankan → FAIL.
- [ ] **Step 3:** Implementasi di `backend/src/kupon.ts` (impor antar file backend memakai ekstensi `.ts`).
- [ ] **Step 4:** jalankan → PASS.

### Task 3: Geser, keluarkan, tambah manual, terbit, selesai, batal

**Files:**
- Modify: `backend/src/kupon.ts`
- Test: `backend/test/kupon.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `geserKupon(db, kuponIds: number[], sesiId: number): Promise<{ melebihiKuota: boolean; dipindah: number[] }>` — kupon `draf/aktif` saja; `ditukar` ditolak; sesi harus satu program.
  - `keluarkanKupon(db, kuponId: number, alasan: string): Promise<void>` — `draf`→`dikeluarkan`, `aktif`→`batal`; alasan wajib.
  - `tambahManual(db, programId: number, anggotaId: number, sesiId: number, alasan: string): Promise<number>` — anggota harus `aktif`, alasan wajib, `manual=true`; status `draf` bila program draf, `aktif` + kode bila terbit. Duplikat → `KuponSalah('Anggota sudah punya kupon di program ini')`.
  - `terbitkan(db, programId: number, oleh: string): Promise<number[]>` — mengembalikan id kupon yang baru aktif. Tolak bila tidak ada sesi, ada `draf` tanpa sesi, atau tidak ada kupon.
  - `selesaikanProgram(db, programId: number): Promise<void>` (`terbit`→`selesai`).
  - `batalkanProgram(db, programId: number, alasan: string): Promise<number[]>` — `terbit`→`batal`, kupon `aktif`→`batal`, mengembalikan id kupon yang dibatalkan (untuk notifikasi).
  - `buatKode(): string`.

- [ ] **Step 1: Uji gagal:** `terbit: semua draf jadi aktif berkode unik format /^KPN-[A-HJ-NP-Z2-9]{6}$/`; `terbit ditolak bila ada anggota tanpa sesi`; `geser kupon ditukar ditolak`; `geser melebihi kuota → melebihiKuota true`; `tambah manual: anggota tidak lolos boleh dengan alasan, tanpa alasan ditolak, duplikat ditolak`; `batalkan program: kupon aktif jadi batal, ditukar tetap ditukar`; `hapusProgram terbit ditolak`.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.

### Task 4: Cari, tukar, batal tukar, laporan, pengingat, kupon saya

**Files:**
- Modify: `backend/src/kupon.ts`
- Test: `backend/test/kupon.test.ts`

**Interfaces:**
- Produces:
  - `interface InfoKupon { id: number; kode: string; status: string; kedaluwarsa: boolean; programId: number; program: string; hadiah: string; programStatus: string; sesiId: number | null; sesi: string | null; tanggal: string | null; jamMulai: string | null; jamSelesai: string | null; lokasi: string | null; warna: string | null; anggotaId: number; kodeAgt: string; nama: string; anggotaAktif: boolean; ditukarPada: string | null; ditukarOleh: string | null; diambilOleh: string | null }`
  - `cariKupon(db, q: string): Promise<InfoKupon[]>` — cocok kode persis (huruf besar), `kode_agt` persis, atau nama `ILIKE`; hanya program `terbit/selesai`; maks 20.
  - `type Peringatan = 'di_luar_sesi' | 'anggota_keluar'`
  - `type HasilTukar = { ok: true; kupon: InfoKupon } | { ok: false; alasan: 'sudah_ditukar' | 'kedaluwarsa' | 'tidak_berlaku'; kupon: InfoKupon } | { ok: false; alasan: 'perlu_konfirmasi'; peringatan: Peringatan[]; kupon: InfoKupon }`
  - `tukarKupon(db, kuponId: number, o: { oleh: string; diambilOleh?: string; abaikan?: Peringatan[]; hariIni?: string }): Promise<HasilTukar>` — di luar sesi = `hariIni` ≠ `sesi.tanggal`. Peringatan yang belum ada di `abaikan` → `perlu_konfirmasi`. Update atomik `WHERE id=$1 AND status='aktif'`; 0 baris → baca ulang dan kembalikan `sudah_ditukar`. Simpan `di_luar_sesi`, `peringatan_diabaikan` (gabungan teks).
  - `batalTukar(db, kuponId: number, alasan: string): Promise<void>` — `ditukar`→`aktif`, kosongkan kolom tukar, alasan disimpan ke `alasan`.
  - `rekapProgram(db, programId: number): Promise<{ sesi: { sesiId: number | null; nama: string; warna: string | null; kuota: number; jumlah: number; ditukar: number; diLuarSesi: number }[] }>`
  - `daftarKuponProgram(db, programId: number, f: { sesiId?: number | null; status?: string }): Promise<InfoKupon[]>`
  - `targetPengingat(db, sesiId: number): Promise<{ kuponId: number; anggotaId: number }[]>` — kupon `aktif`, tidak kedaluwarsa.
  - `kuponSaya(db, anggotaId: number): Promise<InfoKupon[]>` dan `kuponSayaSatu(db, anggotaId: number, kuponId: number): Promise<InfoKupon | null>` — hanya program `terbit/selesai/batal`, tanpa `draf/dikeluarkan`.

- [ ] **Step 1: Uji gagal:** `tukar: berhasil sekali, tukar kedua → sudah_ditukar dengan ditukarOleh`; `tukar bersamaan: dua koneksi pool, Promise.all, tepat satu ok` (pakai dua `withTx` sungguhan pada data yang dibuat lalu dihapus di `finally`, karena uji ini butuh commit); `tukar beda tanggal → perlu_konfirmasi ['di_luar_sesi'], dengan abaikan → ok dan di_luar_sesi true`; `anggota keluar → perlu_konfirmasi ['anggota_keluar']`; `kedaluwarsa ditolak`; `batalTukar mengembalikan aktif`; `kuponSayaSatu anggota lain → null`; `rekapProgram menjumlah per sesi`.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS; lalu seluruh `PG_URL=…_uji npm test -w backend` tidak menambah kegagalan dibanding sebelum perubahan (catat daftar kegagalan bawaan dulu).

### Task 5: Izin, menu, dan server actions admin

**Files:**
- Modify: `frontend/src/config/akses.ts`, `frontend/src/config/menu.ts`
- Create: `frontend/src/app/actions/kupon.ts`

**Interfaces:**
- Consumes: Task 2–4.
- Produces:
  - `MENU.programKupon = "Program Kupon (web)"`, `MENU.tukarKupon = "Tukar Kupon (web)"`; `AKSES_HALAMAN["/dashboard/kupon"] = [MENU.programKupon]`, `["/dashboard/kupon/tukar"] = [MENU.tukarKupon]`; `AKSI_IZIN[MENU.programKupon] = SEMUA`, `AKSI_IZIN[MENU.tukarKupon] = UBAH` (ubah = batal tukar). Periksa cara `AKSES_HALAMAN` mencocokkan sub-path (`/dashboard/kupon/[id]`) dan pastikan `/dashboard/kupon/tukar` tidak tertangkap izin program.
  - Menu sidebar grup "Komunikasi": "Program Kupon" (`/dashboard/kupon`, ikon `confirmation_number`), "Tukar Kupon" (`/dashboard/kupon/tukar`, ikon `qr_code_scanner`).
  - Actions (`"use server"`, semua kembali `Hasil` dari `./transaksi`, pola `jalankan` pengumuman): `simpanProgramAction(_, f)`, `hapusProgramAction(id)`, `simpanSesiAction(_, f)`, `hapusSesiAction(id)`, `saringAction(programId)`, `geserAction(kuponIds, sesiId)`, `keluarkanAction(kuponId, alasan)`, `tambahManualAction(programId, kodeAgt, sesiId, alasan)`, `terbitkanAction(programId)`, `selesaikanAction(programId)`, `batalkanProgramAction(programId, alasan)`, `kirimPengingatAction(sesiId)`, `cariKuponAction(q): Promise<InfoKupon[]>`, `tukarAction(kuponId, diambilOleh, abaikan): Promise<HasilTukar | { ok: false; error: string }>`, `batalTukarAction(kuponId, alasan)`.
  - Notifikasi setelah commit dan bukan mode uji, lewat `kirimNotifikasi(pool, anggotaId, { judul, isi, url: '/kupon/<id>' })`: terbit (per kupon), geser setelah terbit, tambah manual setelah terbit, batal program, pengingat. Judul ≤ 50 karakter (kolom `log_notifikasi.title`). Contoh isi terbit: `Selamat! Anda mendapat kupon "<program>". Tukar di <lokasi>, <tanggal> <jam>. Kode: <kode>`.

- [ ] **Step 1:** Tambah izin + menu. **Step 2:** Tulis actions. **Step 3:** `npm run typecheck -w frontend` → keluar 0. **Step 4:** Periksa di Kelola Hak Akses (dev server uji 3101) kedua baris izin muncul.

### Task 6: Halaman admin Program Kupon dan Tukar Kupon

**Files:**
- Create: `frontend/src/app/dashboard/kupon/page.tsx` (daftar program + tombol Program Baru), `frontend/src/app/dashboard/kupon/[id]/page.tsx` (tab Pengaturan, Sesi, Anggota, Laporan), `frontend/src/app/dashboard/kupon/tukar/page.tsx`, komponen klien di `frontend/src/components/kupon/` (`FormProgram.tsx`, `DaftarSesi.tsx`, `DaftarAnggotaKupon.tsx` dengan centang + geser + keluarkan + tambah manual, `LayarTukar.tsx`, `KartuKupon.tsx` dipakai juga untuk pratinjau).
- Consumes: Task 5 actions; `PindaiQr` (`frontend/src/components/transaksi/PindaiQr.tsx`); gaya cetak/ekspor laporan yang sudah ada.

- [ ] **Step 1:** Halaman daftar & detail (`wajibIzin("/dashboard/kupon")`), tombol sesuai status program (draf: Saring & Bagi, Terbitkan; terbit: Selesai, Batalkan, Kirim Pengingat per sesi). Terbitkan memakai dialog konfirmasi berisi jumlah per sesi. Form program menerima gambar opsional lewat `simpanGambar`/`gambar_id` (pola `pengumuman.ts`); gambar tampil di tiket PWA.
- [ ] **Step 2:** Layar Tukar (`wajibIzin("/dashboard/kupon/tukar")`): pindai/ketik → kartu besar berwarna sesi, nama, kode anggota, status; tombol Serahkan; peringatan kuning untuk `perlu_konfirmasi` dengan tombol "Tetap serahkan"; merah untuk sudah ditukar (tampilkan kapan/oleh siapa).
- [ ] **Step 3:** Tab Laporan: rekap per sesi + daftar, Cetak dan Ekspor mengikuti pola laporan lain.
- [ ] **Step 4:** Typecheck 0. Uji alur di server uji (`npm run dev:uji`, 3101): buat program periode November 2026, 2 sesi, saring, geser 1 anggota, terbitkan, tukar via kode, tukar ulang ditolak, laporan sesuai. Ambil tangkapan layar.

### Task 7: PWA "Kupon Saya"

**Files:**
- Create: `anggota/src/app/(app)/kupon/page.tsx`, `anggota/src/app/(app)/kupon/[id]/page.tsx`, `anggota/src/components/KartuKuponAnggota.tsx`
- Modify: `anggota/src/app/(app)/beranda/page.tsx` (kartu ringkas kupon aktif terdekat, tautan ke `/kupon`), menu Akun/Beranda tempat tautan "Kupon Saya" (jangan menambah tab bawah `Navigasi.tsx`, sudah 5).
- Consumes: `kuponSaya`, `kuponSayaSatu` (Task 4) dengan `anggotaId` dari sesi.

- [ ] **Step 1:** Halaman daftar (aktif dulu, lalu riwayat) dan detail tiket: warna sesi, program, hadiah, sesi/tanggal/jam/lokasi, QR (`qrcode-generator`, isi = kode), kode besar, status.
- [ ] **Step 2:** `/kupon/<id>` anggota lain → `notFound()`.
- [ ] **Step 3:** `npm run typecheck -w anggota` → 0. Buka di `npm run dev:anggota:uji` (3201) dengan akun uji yang mendapat kupon dari Task 6; pastikan notifikasi muncul di menu Notifikasi dan tautannya membuka tiket. Tangkapan layar ukuran mobile.

### Task 8: Panduan dan log kerja

**Files:**
- Create: `database/panduan/09-sistem/NN-program-kupon.md` (atau kategori Komunikasi bila ada; cek isi folder dan nomor berikutnya), artikel anggota di `database/panduan/11-panduan-anggota/NN-kupon-saya.md`.
- Modify: `docs/WORKLOG.md` (entri baru di atas: yang dibuat, hasil uji, sisa: pasang tabel di database asli dan VPS lewat `anggota:pasang` yang sudah ada di `update-vps.sh`).

- [ ] **Step 1:** Tulis artikel mengikuti format artikel lain (frontmatter/slug sama polanya).
- [ ] **Step 2:** `PG_URL=…_uji npm run panduan:pasang` → artikel baru ditambahkan.
- [ ] **Step 3:** Pemeriksaan akhir: `npm run typecheck -w frontend`, `npm run typecheck -w anggota`, `cd backend && npx tsc --noEmit`, uji `kupon.test.ts` lolos, uji backend penuh tidak menambah kegagalan.
