---
judul: Pengajuan pencairan simpanan sukarela online
ringkasan: Mengatur batas minimal/maksimal, memproses pengajuan (Setujui/Tolak), transfer manual, konfirmasi cair (otomatis SMPK & jurnal), dan mengubah teks notifikasi.
menu: /dashboard/savings/requests
---
Menu: **Simpanan → Pengajuan Sukarela**. Membutuhkan izin menu *Pengajuan Pencairan Sukarela (web)* (otomatis diberikan kepada grup yang berizin *Pengambilan Simpanan*).

> **Inti singkat:** Selama pengajuan berstatus **Menunggu** atau **Siap Dicairkan**, saldo simpanan anggota, kas/bank, dan neraca **belum berubah**. Saldo baru berkurang dan jurnal baru tercatat saat admin menekan tombol **Cairkan** setelah transfer selesai.

## Pengaturan sebelum dipakai

1. **Batas minimal & maksimal pencairan:** buka **Data Master → Jenis Simpanan**, ubah baris **03 Simpanan Sukarela**, lalu isi **Minimal Pencairan Online** dan **Maksimal Pencairan Online** (isi `0` bila tidak dibatasi).
2. **Teks notifikasi push & email:** buka **Sistem → Pengaturan Perusahaan**, scroll ke bagian **Teks notifikasi dan email**. Di sana ada tiga kelompok yang bisa diubah:
   - **Pencairan sukarela disetujui**
   - **Pencairan sukarela ditolak**
   - **Pencairan sukarela sudah cair**

   Peubah yang boleh dipakai: `{nama}`, `{jumlah}`, `{rekening}`, `{alasan}`, `{tanggal}`, `{no_bukti}`. Bila dikosongkan, sistem memakai teks bawaan.

## Alur kerja pengurus

### 1. Meninjau pengajuan masuk (tab Menunggu)

Setiap pengajuan dari aplikasi anggota otomatis memunculkan pemberitahuan di lonceng navbar admin dan masuk ke tab **Menunggu**. Periksa nama anggota, rekening tujuan (diambil otomatis dari data anggota), nominal, serta saldo sukarela saat ini.

- **Setujui:** status berubah menjadi **Siap Dicairkan**, dan anggota menerima notifikasi bahwa pengajuannya sedang diproses.
- **Tolak:** tulis alasan penolakan (opsional), status berubah menjadi **Ditolak**, anggota menerima notifikasi beserta alasannya, dan saldo tersedia anggota langsung kembali penuh.

### 2. Transfer manual & konfirmasi cair (tab Siap Dicairkan)

1. Buka tab **Siap Dicairkan**. Gunakan ikon **Salin** di samping nomor rekening untuk menyalin rekening tujuan saat melakukan transfer manual di internet/mobile banking.
2. Setelah transfer benar-benar berhasil dilakukan, tekan **Cairkan** pada baris pengajuan tersebut.
3. Pilih **Tanggal Pencairan / Transfer**, **Akun Bank / Kas Sumber Transfer**, dan periksa keterangan bukti, lalu tekan **Konfirmasi Sudah Cair & Kirim Notif**.
4. Sistem secara otomatis:
   - Memposting transaksi **Pengambilan Simpanan Sukarela** (nomor bukti `SMPK-YYMM-...`) dan mengurangi saldo anggota.
   - Membuat **Jurnal Umum** seimbang: Debit akun Simpanan Sukarela (`2.1.00.20`), Kredit akun Bank/Kas yang dipilih.
   - Mengubah status pengajuan menjadi **Sudah Cair** dan mengirim notifikasi push & email ke anggota lengkap dengan tanggal dan nomor buktinya.

Bila pengajuan di tab **Siap Dicairkan** batal ditransfer, tekan tombol silang (**X**) untuk membatalkan persetujuan (status menjadi **Ditolak** dan anggota dikabari).

## Dampak ke saldo dan keuangan

| Status pengajuan | Saldo simpanan & Buku Besar | Saldo tersedia di aplikasi anggota |
| --- | --- | --- |
| **Menunggu** | Belum berubah | Ditahan sementara sebesar nominal pengajuan |
| **Siap Dicairkan** | Belum berubah | Masih ditahan sementara agar tidak diajukan ganda |
| **Ditolak** | Tidak berubah | Kembali penuh seperti semula |
| **Sudah Cair** | Saldo berkurang (`SMPK`), jurnal kas/bank tercatat | Mengikuti saldo baru setelah pencairan |

Selama **Mode Uji**, seluruh keputusan dan pencairan hanya disimulasikan lalu dibatalkan otomatis tanpa mengirim notifikasi ke anggota.
