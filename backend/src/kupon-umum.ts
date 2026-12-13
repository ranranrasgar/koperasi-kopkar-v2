// Konstanta kupon (sumber pinjaman, aturan urut, peringatan, palet warna sesi), tanpa dependensi Node supaya bisa dipakai komponen klien (admin dan PWA).

/** Warna kupon per sesi; semuanya cukup gelap untuk teks putih. */
export const WARNA_SESI: readonly { kunci: string; nama: string; hex: string }[] = [
    { kunci: 'hijau', nama: 'Hijau', hex: '#15803d' },
    { kunci: 'biru', nama: 'Biru', hex: '#1d4ed8' },
    { kunci: 'merah', nama: 'Merah', hex: '#b91c1c' },
    { kunci: 'ungu', nama: 'Ungu', hex: '#7e22ce' },
    { kunci: 'oranye', nama: 'Oranye', hex: '#c2410c' },
    { kunci: 'teal', nama: 'Teal', hex: '#0f766e' },
    { kunci: 'merah-muda', nama: 'Merah Muda', hex: '#be185d' },
    { kunci: 'cokelat', nama: 'Cokelat', hex: '#78350f' },
];
export const hexWarna = (kunci: string | null | undefined) => WARNA_SESI.find((w) => w.kunci === kunci)?.hex ?? '#475569';

export type SumberPinjaman = 'KOPERASI' | 'BANK / PIHAK LAIN' | 'KPR';
export const SUMBER_PINJAMAN: readonly SumberPinjaman[] = ['KOPERASI', 'BANK / PIHAK LAIN', 'KPR'];
export type AturanUrut = 'nama' | 'kode' | 'tgl_cair';
export const ATURAN_URUT: Record<AturanUrut, string> = { nama: 'Nama anggota', kode: 'Kode anggota', tgl_cair: 'Tanggal cair pinjaman' };
export type Peringatan = 'di_luar_sesi' | 'anggota_keluar';
export const LABEL_PERINGATAN: Record<Peringatan, string> = {
    di_luar_sesi: 'Bukan jadwal sesi kupon ini', anggota_keluar: 'Anggota sudah keluar / tidak aktif',
};
export const LABEL_STATUS_KUPON: Record<string, string> = {
    draf: 'Draf', dikeluarkan: 'Dikeluarkan', aktif: 'Aktif', ditukar: 'Ditukar', batal: 'Dibatalkan',
};
export const LABEL_STATUS_PROGRAM: Record<string, string> = { draf: 'Draf', terbit: 'Terbit', selesai: 'Selesai', batal: 'Dibatalkan' };
