/**
 * Penanda asal proses transaksi (Manual vs Posting Sistem vs Data Lama Desktop).
 * Dipakai bersama oleh mesin posting backend, query daftar transaksi, Badge UI, dan filter laporan.
 */
export const SUMBER_PROSES = [
    'manual',
    'sistem_potongan',
    'sistem_shu',
    'sistem_batal',
    'sistem_online',
    'desktop',
] as const;

export type SumberProses = (typeof SUMBER_PROSES)[number];

export const BADGE_SUMBER_PROSES: Record<string, { label: string; color: 'blue' | 'green' | 'indigo' | 'orange' | 'gray' }> = {
    manual: { label: 'M', color: 'blue' },
    sistem_potongan: { label: 'S', color: 'green' },
    sistem_shu: { label: 'S', color: 'indigo' },
    sistem_batal: { label: 'S', color: 'orange' },
    sistem_online: { label: 'S', color: 'green' },
    desktop: { label: 'M', color: 'gray' },
};

export const FILTER_SUMBER_PROSES: { label: string; value: string }[] = [
    { label: 'Manual', value: 'manual' },
    { label: 'Posting Sistem (Semua)', value: 'sistem' },
    { label: 'Sistem · Potongan Gaji', value: 'sistem_potongan' },
    { label: 'Sistem · Batal / Audit', value: 'sistem_batal' },
    { label: 'Sistem · SHU / Tutup Buku', value: 'sistem_shu' },
    { label: 'Sistem · Online / Kantin', value: 'sistem_online' },
    { label: 'Data Lama (Desktop)', value: 'desktop' },
];

/** Susun syarat WHERE SQL untuk menyaring kolom `sumber_proses` (`sistem` = semua `sistem_%`). */
export function sqlSyaratSumberProses(kolom: string, pilih: string, p: (v: unknown) => string): string | null {
    const v = pilih.trim();
    if (!v) return null;
    if (v === 'sistem') return `${kolom} LIKE 'sistem_%'`;
    if ((SUMBER_PROSES as readonly string[]).includes(v)) return `${kolom} = ${p(v)}`;
    return null;
}

export function labelSumberProses(kode: string | null | undefined): string {
    return (kode && BADGE_SUMBER_PROSES[kode]?.label) || 'Manual';
}

export function apakahSistemProses(kode: string | null | undefined): boolean {
    return Boolean(kode && kode.startsWith('sistem_'));
}
