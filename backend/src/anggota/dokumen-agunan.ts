import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type pg from 'pg';
import type { Db } from '../db.ts';

export const JENIS_DOKUMEN = ['ktp', 'kk_nikah', 'slip_gaji', 'rab_usaha', 'sertifikat', 'foto_agunan', 'apht'] as const;
export type JenisDokumen = (typeof JENIS_DOKUMEN)[number];

export const DOKUMEN_WAJIB_ANGGOTA: JenisDokumen[] = ['ktp', 'slip_gaji', 'sertifikat', 'foto_agunan'];
export const MAKS_UKURAN_DOKUMEN = 5 * 1024 * 1024; // 5 MB

export class DokumenSalah extends Error {}

export function dokumenDir(): string {
    return process.env.DOKUMEN_AGUNAN_DIR || path.resolve(import.meta.dirname, '..', '..', '..', 'storage', 'dokumen-agunan');
}

/** Deteksi format file dari magic bytes; null bila bukan PDF/JPG/PNG/WEBP. */
export function deteksiFormatDokumen(b: Uint8Array): { ext: string; mime: string } | null {
    const awal = (...x: number[]) => x.every((v, i) => b[i] === v);
    if (awal(0x25, 0x50, 0x44, 0x46, 0x2d)) return { ext: 'pdf', mime: 'application/pdf' }; // %PDF-
    if (awal(0xff, 0xd8, 0xff)) return { ext: 'jpg', mime: 'image/jpeg' };
    if (awal(0x89, 0x50, 0x4e, 0x47)) return { ext: 'png', mime: 'image/png' };
    if (b.length >= 12 && awal(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
        return { ext: 'webp', mime: 'image/webp' };
    }
    return null;
}

export function validasiDokumen(jenis: JenisDokumen, namaAsli: string, isi: Uint8Array) {
    if (!JENIS_DOKUMEN.includes(jenis)) throw new DokumenSalah('Jenis dokumen tidak dikenal.');
    if (isi.length === 0) throw new DokumenSalah(`File ${namaAsli || jenis} kosong.`);
    if (isi.length > MAKS_UKURAN_DOKUMEN) throw new DokumenSalah(`File ${namaAsli || jenis} melebihi batas maksimal 5 MB.`);
    const fmt = deteksiFormatDokumen(isi);
    if (!fmt) throw new DokumenSalah(`File ${namaAsli || jenis} harus berformat PDF, JPG, PNG, atau WEBP.`);
    return fmt;
}

export async function simpanDokumenAgunan(
    db: Db,
    pengajuanId: number,
    jenis: JenisDokumen,
    namaAsli: string,
    isi: Uint8Array,
    tulisKeDisk = true,
) {
    const fmt = validasiDokumen(jenis, namaAsli, isi);
    const namaAman = (path.basename(namaAsli || `${jenis}.${fmt.ext}`).replace(/[^\w.\- ()]/g, '_') || `${jenis}.${fmt.ext}`).slice(0, 150);
    const relDir = String(pengajuanId);
    const namaSimpan = `${jenis}-${crypto.randomBytes(8).toString('hex')}.${fmt.ext}`;
    const relPath = path.posix.join(relDir, namaSimpan);

    if (tulisKeDisk) {
        const dirTujuan = path.join(dokumenDir(), relDir);
        await fs.mkdir(dirTujuan, { recursive: true });
        await fs.writeFile(path.join(dokumenDir(), relPath), isi);
        await db.query(
            `INSERT INTO pinjaman_dokumen (pengajuan_id, jenis_dokumen, nama_file, path_disk, ukuran_byte)
             VALUES ($1, $2, $3, $4, $5)`,
            [pengajuanId, jenis, namaAman, relPath, isi.length],
        );
    }

    return { jenis, namaFile: namaAman, pathDisk: relPath, ukuranByte: isi.length, mime: fmt.mime };
}

export interface DokumenPinjaman {
    id: string;
    pengajuan_id: string;
    jenis_dokumen: JenisDokumen;
    nama_file: string;
    path_disk: string;
    ukuran_byte: string;
    diunggah_pada: string;
}

export async function daftarDokumenPengajuan(db: pg.Pool | Db, pengajuanId: number) {
    const r = await db.query<DokumenPinjaman>(
        `SELECT id::text, pengajuan_id::text, jenis_dokumen, nama_file, path_disk, ukuran_byte::text, diunggah_pada::text
           FROM pinjaman_dokumen
          WHERE pengajuan_id = $1
          ORDER BY id`,
        [pengajuanId],
    );
    return r.rows;
}

export async function bacaDokumenAgunan(pathDisk: string): Promise<{ buffer: Buffer; mime: string }> {
    const base = path.resolve(dokumenDir());
    const full = path.resolve(base, pathDisk);
    if (!full.startsWith(base + path.sep)) throw new DokumenSalah('Path dokumen tidak sah.');
    const buffer = await fs.readFile(full);
    const fmt = deteksiFormatDokumen(buffer);
    return { buffer, mime: fmt?.mime ?? 'application/octet-stream' };
}
