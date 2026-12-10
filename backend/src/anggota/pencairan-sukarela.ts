import type pg from 'pg';
import type { Db } from '../db.ts';
import { fromUnits, toUnits } from '../posting/money.ts';
import { ambilSimpanan } from '../posting/simpanan.ts';

// Pengajuan pencairan simpanan sukarela online (kode jenis simpanan '03').
// Alur: anggota mengajukan -> menunggu -> admin setujui (siap_cair) / tolak (ditolak) -> admin transfer manual -> cair (otomatis ambilSimpanan SMPK + jurnal).

export const KODE_SUKARELA = '03';
export type StatusPencairanSukarela = 'menunggu' | 'siap_cair' | 'cair' | 'ditolak';

export interface AturanPencairanSukarela {
    minPencairan: number;
    maksPencairan: number;
}

export interface RingkasSukarelaAnggota {
    saldo: number;
    sedangDiajukan: number;
    tersedia: number;
    bankNama: string;
    bankNoRek: string;
    bankAtasNama: string;
    aturan: AturanPencairanSukarela;
}

export interface PengajuanSukarelaItem {
    id: number;
    jumlah: number;
    keterangan: string | null;
    bank_nama: string | null;
    bank_no_rek: string | null;
    bank_atas_nama: string | null;
    status: StatusPencairanSukarela;
    alasan_tolak: string | null;
    no_bukti: string | null;
    tgl_cair: string | null;
    dibuat_pada: string;
    diproses_pada: string | null;
    dicairkan_pada: string | null;
}

export const formatRekening = (bankNama?: string | null, noRek?: string | null, atasNama?: string | null) => {
    const bagian = [bankNama?.trim(), noRek?.trim()].filter(Boolean).join(' ');
    const an = atasNama?.trim();
    return bagian ? (an ? `${bagian} a.n. ${an}` : bagian) : '-';
};

const rp = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;

/** Baca aturan minimal dan maksimal pencairan simpanan sukarela dari master jenis_simpanan (kode 03). 0 = tidak dibatasi. */
export async function aturanPencairanSukarela(db: pg.Pool | Db): Promise<AturanPencairanSukarela> {
    const r = await db.query<{ min_pencairan: string; maks_pencairan: string }>(
        `SELECT COALESCE(min_pencairan, 0)::text AS min_pencairan, COALESCE(maks_pencairan, 0)::text AS maks_pencairan
           FROM jenis_simpanan WHERE kode_simpanan = $1 LIMIT 1`, [KODE_SUKARELA]);
    return {
        minPencairan: Math.round(Number(r.rows[0]?.min_pencairan ?? 0)),
        maksPencairan: Math.round(Number(r.rows[0]?.maks_pencairan ?? 0)),
    };
}

/** Saldo sukarela, nominal yang sedang diajukan (menunggu/siap_cair), rekening terdaftar, dan aturan min/maks. */
export async function ringkasSukarelaAnggota(db: pg.Pool | Db, anggotaId: number): Promise<RingkasSukarelaAnggota> {
    const ag = await db.query<{ bank_nama: string | null; bank_no_rek: string | null; bank_atas_nama: string | null }>(
        'SELECT bank_nama, bank_no_rek, bank_atas_nama FROM anggota WHERE id = $1', [anggotaId]);
    const s = await db.query<{ saldo: string }>(
        `SELECT COALESCE(SUM(s.rp_setoran - s.rp_pengambilan), 0)::text AS saldo
           FROM simpanan s JOIN jenis_simpanan j ON j.id = s.jenis_simpanan_id
          WHERE s.anggota_id = $1 AND j.kode_simpanan = $2`, [anggotaId, KODE_SUKARELA]);
    const antre = await db.query<{ total: string }>(
        `SELECT COALESCE(SUM(jumlah), 0)::text AS total FROM pengajuan_pencairan_sukarela
          WHERE anggota_id = $1 AND status IN ('menunggu', 'siap_cair')`, [anggotaId]);
    const aturan = await aturanPencairanSukarela(db);
    const saldo = Math.floor(Number(s.rows[0]?.saldo ?? 0));
    const sedangDiajukan = Math.round(Number(antre.rows[0]?.total ?? 0));
    const tersedia = Math.max(saldo - sedangDiajukan, 0);
    return {
        saldo, sedangDiajukan, tersedia,
        bankNama: (ag.rows[0]?.bank_nama ?? '').trim(),
        bankNoRek: (ag.rows[0]?.bank_no_rek ?? '').trim(),
        bankAtasNama: (ag.rows[0]?.bank_atas_nama ?? '').trim(),
        aturan,
    };
}

/** Riwayat pengajuan pencairan sukarela milik anggota, terbaru di atas. */
export async function pengajuanSukarelaSaya(db: pg.Pool | Db, anggotaId: number, batas = 20): Promise<PengajuanSukarelaItem[]> {
    const r = await db.query<PengajuanSukarelaItem>(
        `SELECT id::int, jumlah::float8 AS jumlah, keterangan, bank_nama, bank_no_rek, bank_atas_nama,
                status, alasan_tolak, no_bukti, tgl_cair::text,
                dibuat_pada::text, diproses_pada::text, dicairkan_pada::text
           FROM pengajuan_pencairan_sukarela
          WHERE anggota_id = $1 ORDER BY id DESC LIMIT $2`, [anggotaId, batas]);
    return r.rows;
}

export type HasilAjukanSukarela = { ok: true; id: number } | { ok: false; error: string };

/**
 * Anggota mengajukan pencairan simpanan sukarela online. Jalankan di dalam transaksi (tx()).
 * Memeriksa keaktifan, rekening terdaftar, aturan min/maks di jenis_simpanan (03), dan saldo sukarela tersedia.
 */
export async function ajukanPencairanSukarela(
    db: Db, anggotaId: number, i: { jumlah: number; keterangan?: string },
): Promise<HasilAjukanSukarela> {
    const gagal = (error: string): HasilAjukanSukarela => ({ ok: false, error });

    // Kunci baris anggota agar dua pengajuan bersamaan tidak menembus saldo tersedia.
    const a = (await db.query<{ kode_agt: string; aktif: boolean; bank_nama: string | null; bank_no_rek: string | null; bank_atas_nama: string | null }>(
        'SELECT kode_agt, aktif, bank_nama, bank_no_rek, bank_atas_nama FROM anggota WHERE id = $1 FOR UPDATE', [anggotaId])).rows[0];
    if (!a || !a.aktif) return gagal('Data anggota tidak aktif. Hubungi pengurus koperasi.');

    const noRek = (a.bank_no_rek ?? '').trim();
    if (!noRek) return gagal('Nomor rekening bank belum terdaftar di data anggota. Hubungi pengurus koperasi.');

    if (!Number.isSafeInteger(i.jumlah) || i.jumlah <= 0) return gagal('Nominal pencairan harus diisi dengan angka bulat positif.');
    const keterangan = (i.keterangan ?? '').trim().replace(/\s+/g, ' ');
    if (keterangan.length > 200) return gagal('Keterangan paling banyak 200 karakter.');

    const aturan = await aturanPencairanSukarela(db);
    if (aturan.minPencairan > 0 && i.jumlah < aturan.minPencairan) {
        return gagal(`Minimal pencairan simpanan sukarela adalah ${rp(aturan.minPencairan)}.`);
    }
    if (aturan.maksPencairan > 0 && i.jumlah > aturan.maksPencairan) {
        return gagal(`Maksimal pencairan simpanan sukarela adalah ${rp(aturan.maksPencairan)}.`);
    }

    const s = (await db.query<{ saldo: string }>(
        `SELECT COALESCE(SUM(s.rp_setoran - s.rp_pengambilan), 0)::text AS saldo
           FROM simpanan s JOIN jenis_simpanan j ON j.id = s.jenis_simpanan_id
          WHERE s.anggota_id = $1 AND j.kode_simpanan = $2`, [anggotaId, KODE_SUKARELA])).rows[0];
    const antre = (await db.query<{ total: string }>(
        `SELECT COALESCE(SUM(jumlah), 0)::text AS total FROM pengajuan_pencairan_sukarela
          WHERE anggota_id = $1 AND status IN ('menunggu', 'siap_cair')`, [anggotaId])).rows[0];

    const saldoUnits = toUnits(s?.saldo ?? 0);
    const antreUnits = toUnits(antre?.total ?? 0);
    const tersediaUnits = saldoUnits > antreUnits ? saldoUnits - antreUnits : 0n;
    const jumlahUnits = toUnits(i.jumlah);
    if (jumlahUnits > tersediaUnits) {
        return gagal(`Saldo sukarela tersedia (${rp(Number(fromUnits(tersediaUnits)))}) tidak mencukupi.`);
    }

    const ins = await db.query<{ id: string }>(
        `INSERT INTO pengajuan_pencairan_sukarela (anggota_id, kode_agt, jumlah, keterangan, bank_nama, bank_no_rek, bank_atas_nama, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'menunggu') RETURNING id`,
        [anggotaId, a.kode_agt, fromUnits(jumlahUnits), keterangan || null,
         (a.bank_nama ?? '').trim() || null, noRek, (a.bank_atas_nama ?? '').trim() || null]);
    return { ok: true, id: Number(ins.rows[0].id) };
}

export interface HasilKeputusanSukarela {
    id: number;
    anggotaId: number;
    kodeAgt: string;
    nama: string;
    jumlah: number;
    rekening: string;
    status: 'siap_cair' | 'ditolak';
    alasanTolak: string | null;
}

/**
 * Admin menyetujui (menunggu -> siap_cair) atau menolak (menunggu / siap_cair -> ditolak) pengajuan pencairan sukarela.
 */
export async function putuskanPencairanSukarela(
    db: Db, id: number, i: { setuju: boolean; alasanTolak?: string; opr: string },
): Promise<HasilKeputusanSukarela> {
    const r = (await db.query<{
        id: string; anggota_id: string; kode_agt: string; nama: string; jumlah: string;
        status: StatusPencairanSukarela; bank_nama: string | null; bank_no_rek: string | null; bank_atas_nama: string | null;
    }>(
        `SELECT p.id, p.anggota_id, p.kode_agt, a.nama, p.jumlah::text, p.status,
                COALESCE(NULLIF(p.bank_nama, ''), a.bank_nama) AS bank_nama,
                COALESCE(NULLIF(p.bank_no_rek, ''), a.bank_no_rek) AS bank_no_rek,
                COALESCE(NULLIF(p.bank_atas_nama, ''), a.bank_atas_nama) AS bank_atas_nama
           FROM pengajuan_pencairan_sukarela p JOIN anggota a ON a.id = p.anggota_id
          WHERE p.id = $1 FOR UPDATE OF p`, [id])).rows[0];
    if (!r) throw new Error('Pengajuan pencairan tidak ditemukan');
    if (i.setuju && r.status !== 'menunggu') throw new Error('Hanya pengajuan berstatus Menunggu yang bisa disetujui');
    if (!i.setuju && r.status !== 'menunggu' && r.status !== 'siap_cair') {
        throw new Error('Pengajuan yang sudah cair atau ditolak tidak bisa diubah lagi');
    }

    const alasan = i.setuju ? null : ((i.alasanTolak ?? '').trim().slice(0, 255) || null);
    const statusBaru = i.setuju ? 'siap_cair' : 'ditolak';
    await db.query(
        `UPDATE pengajuan_pencairan_sukarela
            SET status = $2, alasan_tolak = $3, diproses_oleh = $4, diproses_pada = now()
          WHERE id = $1`, [id, statusBaru, alasan, i.opr.slice(0, 50)]);

    return {
        id: Number(r.id),
        anggotaId: Number(r.anggota_id),
        kodeAgt: r.kode_agt,
        nama: r.nama,
        jumlah: Number(r.jumlah),
        rekening: formatRekening(r.bank_nama, r.bank_no_rek, r.bank_atas_nama),
        status: statusBaru,
        alasanTolak: alasan,
    };
}

export interface HasilCairSukarela {
    id: number;
    anggotaId: number;
    kodeAgt: string;
    nama: string;
    jumlah: number;
    rekening: string;
    tanggal: string;
    noBukti: string;
    saldoSetelah: string;
}

/**
 * Admin menandai pengajuan siap_cair menjadi cair setelah transfer manual: otomatis memposting Pengambilan Simpanan Sukarela (SMPK) + Jurnal Umum.
 */
export async function cairkanPencairanSukarela(
    db: Db, id: number, i: { tanggal: string; kasPerkiraanId: number | string; opr: string; deskripsi?: string | null },
): Promise<HasilCairSukarela> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.tanggal)) throw new Error('Tanggal pencairan tidak valid');
    const r = (await db.query<{
        id: string; anggota_id: string; kode_agt: string; nama: string; jumlah: string; status: StatusPencairanSukarela;
        keterangan: string | null; bank_nama: string | null; bank_no_rek: string | null; bank_atas_nama: string | null;
    }>(
        `SELECT p.id, p.anggota_id, p.kode_agt, a.nama, p.jumlah::text, p.status, p.keterangan,
                COALESCE(NULLIF(p.bank_nama, ''), a.bank_nama) AS bank_nama,
                COALESCE(NULLIF(p.bank_no_rek, ''), a.bank_no_rek) AS bank_no_rek,
                COALESCE(NULLIF(p.bank_atas_nama, ''), a.bank_atas_nama) AS bank_atas_nama
           FROM pengajuan_pencairan_sukarela p JOIN anggota a ON a.id = p.anggota_id
          WHERE p.id = $1 FOR UPDATE OF p`, [id])).rows[0];
    if (!r) throw new Error('Pengajuan pencairan tidak ditemukan');
    if (r.status !== 'siap_cair') throw new Error('Hanya pengajuan berstatus Siap Dicairkan yang bisa dicairkan');

    const ket = (i.deskripsi ?? '').trim() || (r.keterangan ? `Pencairan online: ${r.keterangan}` : 'Pencairan simpanan sukarela online');
    const hasil = await ambilSimpanan(db, {
        kodeAgt: r.kode_agt,
        jenisSimpanan: KODE_SUKARELA,
        tanggal: i.tanggal,
        jumlah: r.jumlah,
        kasPerkiraanId: i.kasPerkiraanId,
        opr: i.opr,
        deskripsi: ket.slice(0, 200),
        sumberProses: 'sistem_online',
    });

    await db.query(
        `UPDATE pengajuan_pencairan_sukarela
            SET status = 'cair', dicairkan_oleh = $2, dicairkan_pada = now(), tgl_cair = $3,
                kas_perkiraan_id = $4, simpanan_id = $5, no_bukti = $6
          WHERE id = $1`,
        [id, i.opr.slice(0, 50), i.tanggal, i.kasPerkiraanId, hasil.id, hasil.noBukti]);

    return {
        id: Number(r.id),
        anggotaId: Number(r.anggota_id),
        kodeAgt: r.kode_agt,
        nama: r.nama,
        jumlah: Number(r.jumlah),
        rekening: formatRekening(r.bank_nama, r.bank_no_rek, r.bank_atas_nama),
        tanggal: i.tanggal,
        noBukti: hasil.noBukti,
        saldoSetelah: hasil.saldoSetelah,
    };
}
