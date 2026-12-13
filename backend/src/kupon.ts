// Modul Kupon Anggota (docs/superpowers/specs/2026-12-13-kupon-anggota-design.md). Tabel kupon_program, kupon_sesi, kupon
// (anggota-web.sql). Dipakai admin (frontend/src/app/actions/kupon.ts) dan PWA anggota. Semua fungsi dijalankan di dalam
// transaksi pemanggil. Tidak menyentuh mesin posting: kupon tidak berjurnal.

import { randomInt } from 'node:crypto';

import { ATURAN_URUT, SUMBER_PINJAMAN, WARNA_SESI, type AturanUrut, type Peringatan, type SumberPinjaman } from './kupon-umum.ts';
export * from './kupon-umum.ts';

interface Db { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

/** sumber kosong = semua sumber; plafonMin null = tanpa batas; statusStaff null = semua status. */
export interface Syarat { sumber: SumberPinjaman[]; plafonMin: number | null; statusStaff: string[] | null }

export interface IsianProgram {
    id?: number; nama: string; hadiah: string; gambarId?: number | null;
    tglDari: string; tglSampai: string; tglKedaluwarsa: string; syarat: Syarat; aturanUrut: AturanUrut;
}
export interface IsianSesi {
    id?: number; nama: string; tanggal: string; jamMulai: string; jamSelesai: string; lokasi: string; warna: string; kuota: number; urut: number;
}


/** Penolakan aturan; pesannya aman ditampilkan ke operator. */
export class KuponSalah extends Error {}

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const JAM = /^\d{2}:\d{2}(:\d{2})?$/;
const teks = (v: string, nama: string, maks: number) => {
    const t = (v ?? '').trim();
    if (!t) throw new KuponSalah(`${nama} wajib diisi`);
    if (t.length > maks) throw new KuponSalah(`${nama} maksimal ${maks} karakter`);
    return t;
};
const tanggal = (v: string, nama: string) => {
    if (!TANGGAL.test(v ?? '')) throw new KuponSalah(`${nama} tidak valid`);
    return v;
};

async function statusProgram(db: Db, id: number, kunci = false): Promise<string> {
    const r = await db.query(`SELECT status FROM kupon_program WHERE id = $1${kunci ? ' FOR UPDATE' : ''}`, [id]);
    if (!r.rows[0]) throw new KuponSalah('Program kupon tidak ada');
    return r.rows[0].status;
}
async function wajibDraf(db: Db, id: number) {
    if (await statusProgram(db, id, true) !== 'draf') throw new KuponSalah('Program sudah diterbitkan; hanya program draf yang bisa diubah');
}

function periksaSyarat(s: Syarat): Syarat {
    const sumber = [...new Set(s.sumber ?? [])];
    if (sumber.some((x) => !SUMBER_PINJAMAN.includes(x))) throw new KuponSalah('Sumber pinjaman tidak dikenal');
    const plafonMin = s.plafonMin == null || s.plafonMin === 0 ? null : Number(s.plafonMin);
    if (plafonMin !== null && (!Number.isFinite(plafonMin) || plafonMin < 0)) throw new KuponSalah('Plafon minimal tidak valid');
    const staff = s.statusStaff ? [...new Set(s.statusStaff.map((x) => x.trim()).filter(Boolean))] : null;
    return { sumber, plafonMin, statusStaff: staff && staff.length ? staff : null };
}

/** Tambah (tanpa id) atau ubah program draf. Mengembalikan id. */
export async function simpanProgram(db: Db, i: IsianProgram, oleh: string): Promise<number> {
    const nama = teks(i.nama, 'Nama program', 100), hadiah = teks(i.hadiah, 'Hadiah', 500);
    const dari = tanggal(i.tglDari, 'Tanggal awal periode'), sampai = tanggal(i.tglSampai, 'Tanggal akhir periode');
    const kedaluwarsa = tanggal(i.tglKedaluwarsa, 'Tanggal kedaluwarsa');
    if (dari > sampai) throw new KuponSalah('Tanggal awal periode harus sebelum tanggal akhir');
    if (kedaluwarsa < sampai) throw new KuponSalah('Tanggal kedaluwarsa tidak boleh sebelum akhir periode pinjaman');
    if (!(i.aturanUrut in ATURAN_URUT)) throw new KuponSalah('Aturan urutan tidak dikenal');
    const syarat = JSON.stringify(periksaSyarat(i.syarat));
    if (i.id) {
        await wajibDraf(db, i.id);
        await db.query(
            `UPDATE kupon_program SET nama = $2, hadiah = $3, gambar_id = $4, tgl_dari = $5, tgl_sampai = $6, tgl_kedaluwarsa = $7,
                syarat = $8, aturan_urut = $9, diubah_pada = now() WHERE id = $1`,
            [i.id, nama, hadiah, i.gambarId ?? null, dari, sampai, kedaluwarsa, syarat, i.aturanUrut]);
        return i.id;
    }
    const r = await db.query(
        `INSERT INTO kupon_program (nama, hadiah, gambar_id, tgl_dari, tgl_sampai, tgl_kedaluwarsa, syarat, aturan_urut, dibuat_oleh)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [nama, hadiah, i.gambarId ?? null, dari, sampai, kedaluwarsa, syarat, i.aturanUrut, oleh]);
    return Number(r.rows[0].id);
}

/** Hapus program draf atau yang dibatalkan; sesi dan kupon ikut terhapus (CASCADE). Program terbit/selesai disimpan sebagai riwayat. */
export async function hapusProgram(db: Db, id: number): Promise<void> {
    const st = await statusProgram(db, id, true);
    if (st === 'terbit') throw new KuponSalah('Program sedang berjalan; batalkan dulu sebelum dihapus');
    if (st === 'selesai') throw new KuponSalah('Program sudah selesai; riwayat penukarannya disimpan dan tidak bisa dihapus');
    await db.query('DELETE FROM kupon_program WHERE id = $1', [id]);
}

/** Tambah atau ubah sesi. Program yang sudah selesai/batal tidak bisa diubah. */
export async function simpanSesi(db: Db, programId: number, i: IsianSesi): Promise<number> {
    const st = await statusProgram(db, programId, true);
    if (st !== 'draf' && st !== 'terbit') throw new KuponSalah('Program sudah selesai atau dibatalkan');
    const nama = teks(i.nama, 'Nama sesi', 50), lokasi = teks(i.lokasi, 'Lokasi', 100);
    const tgl = tanggal(i.tanggal, 'Tanggal sesi');
    if (!JAM.test(i.jamMulai ?? '') || !JAM.test(i.jamSelesai ?? '')) throw new KuponSalah('Jam sesi tidak valid');
    if (i.jamMulai >= i.jamSelesai) throw new KuponSalah('Jam mulai harus sebelum jam selesai');
    if (!WARNA_SESI.some((w) => w.kunci === i.warna)) throw new KuponSalah('Pilih warna kupon');
    if (!Number.isInteger(i.kuota) || i.kuota <= 0) throw new KuponSalah('Kuota harus bilangan bulat lebih dari 0');
    const urut = Number.isInteger(i.urut) ? i.urut : 0;
    if (i.id) {
        const r = await db.query(
            `UPDATE kupon_sesi SET nama = $3, tanggal = $4, jam_mulai = $5, jam_selesai = $6, lokasi = $7, warna = $8, kuota = $9, urut = $10
              WHERE id = $1 AND program_id = $2`, [i.id, programId, nama, tgl, i.jamMulai, i.jamSelesai, lokasi, i.warna, i.kuota, urut]);
        if (!r.rowCount) throw new KuponSalah('Sesi tidak ada');
        return i.id;
    }
    const r = await db.query(
        `INSERT INTO kupon_sesi (program_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, warna, kuota, urut)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`, [programId, nama, tgl, i.jamMulai, i.jamSelesai, lokasi, i.warna, i.kuota, urut]);
    return Number(r.rows[0].id);
}

/** Hapus sesi; ditolak bila sudah ada kupon terbit di sesi itu. Kupon draf di dalamnya menjadi tanpa sesi. */
export async function hapusSesi(db: Db, sesiId: number): Promise<void> {
    const s = (await db.query('SELECT program_id FROM kupon_sesi WHERE id = $1', [sesiId])).rows[0];
    if (!s) throw new KuponSalah('Sesi tidak ada');
    await wajibBisaDiatur(db, Number(s.program_id));
    const terpakai = await db.query(`SELECT 1 FROM kupon WHERE sesi_id = $1 AND status IN ('aktif', 'ditukar') LIMIT 1`, [sesiId]);
    if (terpakai.rowCount) throw new KuponSalah('Sesi sudah punya kupon terbit; geser kuponnya dulu');
    await db.query('DELETE FROM kupon_sesi WHERE id = $1', [sesiId]);
}

/**
 * Anggota yang lolos syarat program, terurut menurut aturan. Pinjaman lolos bila tanggal cairnya dalam periode (inklusif), sumbernya
 * cocok, pokoknya >= plafon minimal (per pinjaman), dan pencairannya tidak dibatalkan (buku pinjaman bersaldo kredit pokok <= 0).
 */
async function anggotaLolos(db: Db, p: { tgl_dari: string; tgl_sampai: string; syarat: Syarat; aturan_urut: AturanUrut }): Promise<number[]> {
    const s = periksaSyarat(p.syarat);
    const sumber = s.sumber.length ? s.sumber : null;
    const urut = { nama: 'a.nama, a.id', kode: 'a.kode_agt, a.id', tgl_cair: 'x.t, a.nama, a.id' }[p.aturan_urut];
    const r = await db.query(
        `WITH pin AS (
            SELECT p.anggota_id, p.tgl_pinjaman AS t FROM pinjaman_tunai p LEFT JOIN jenis_kredit j ON j.id = p.jenis_kredit_id
             WHERE p.tgl_pinjaman BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR j.group_pinjaman = ANY($3))
               AND ($4::numeric IS NULL OR p.rp_pinjaman_pokok >= $4)
               AND NOT EXISTS (SELECT 1 FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = p.id HAVING SUM(r.kredit_pokok) <= 0)
            UNION ALL
            SELECT k.anggota_id, k.tgl_pinjaman FROM kpr k
             WHERE k.tgl_pinjaman BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR 'KPR' = ANY($3))
               AND ($4::numeric IS NULL OR k.rp_pinjaman_pokok >= $4)
               AND NOT EXISTS (SELECT 1 FROM kpr_rincian r WHERE r.kpr_id = k.id HAVING SUM(r.kredit_pokok) <= 0)
        ), x AS (SELECT anggota_id, MIN(t) AS t FROM pin GROUP BY 1)
        SELECT a.id FROM x JOIN anggota a ON a.id = x.anggota_id
         WHERE a.aktif AND a.tgl_keluar IS NULL AND ($5::text[] IS NULL OR trim(a.status_staff) = ANY($5))
         ORDER BY ${urut}`,
        [p.tgl_dari, p.tgl_sampai, sumber, s.plafonMin, s.statusStaff]);
    return r.rows.map((x) => Number(x.id));
}

/** Sisa kuota tiap sesi program (urut sesi), dikurangi kupon yang sudah menempatinya. */
async function sisaKuota(db: Db, programId: number) {
    const r = await db.query(
        `SELECT s.id, s.kuota - (SELECT count(*) FROM kupon k WHERE k.sesi_id = s.id AND k.status IN ('draf', 'aktif', 'ditukar'))::int AS sisa
           FROM kupon_sesi s WHERE s.program_id = $1 ORDER BY s.urut, s.id`, [programId]);
    return r.rows.map((x) => ({ id: Number(x.id), sisa: Number(x.sisa) }));
}

/**
 * Saring ulang dan bagi ke sesi (hanya program draf). Kupon draf/dikeluarkan hasil saringan sebelumnya dibuang (geseran manual hilang);
 * kupon tambahan manual tetap. Anggota lolos mengisi sesi berurutan sampai kuota penuh; sisanya tanpa sesi.
 */
export async function saringDanBagi(db: Db, programId: number): Promise<{ lolos: number; tanpaSesi: number }> {
    await wajibDraf(db, programId);
    const p = (await db.query('SELECT tgl_dari, tgl_sampai, syarat, aturan_urut FROM kupon_program WHERE id = $1', [programId])).rows[0];
    await db.query(`DELETE FROM kupon WHERE program_id = $1 AND NOT manual`, [programId]);
    const sudah = new Set((await db.query('SELECT anggota_id FROM kupon WHERE program_id = $1', [programId])).rows.map((x) => Number(x.anggota_id)));
    const lolos = (await anggotaLolos(db, p)).filter((id) => !sudah.has(id));
    const sesi = await sisaKuota(db, programId);
    const sesiUntuk: (number | null)[] = [];
    let i = 0;
    for (const _ of lolos) {
        while (i < sesi.length && sesi[i].sisa <= 0) i++;
        if (i < sesi.length) { sesiUntuk.push(sesi[i].id); sesi[i].sisa--; } else sesiUntuk.push(null);
    }
    if (lolos.length) {
        await db.query(
            `INSERT INTO kupon (program_id, anggota_id, sesi_id) SELECT $1, a, s FROM unnest($2::bigint[], $3::bigint[]) AS u(a, s)`,
            [programId, lolos, sesiUntuk]);
    }
    const r = (await db.query(
        `SELECT count(*)::int AS n, count(*) FILTER (WHERE sesi_id IS NULL)::int AS tanpa FROM kupon WHERE program_id = $1 AND status = 'draf'`,
        [programId])).rows[0];
    return { lolos: Number(r.n), tanpaSesi: Number(r.tanpa) };
}

// ---------- Geser, keluarkan, tambah manual, terbit, selesai, batal ----------

const HURUF_KODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Kode kupon KPN-XXXXXX tanpa huruf yang mirip (0/O, 1/I/L). */
export function buatKode(): string {
    let s = 'KPN-';
    for (let i = 0; i < 6; i++) s += HURUF_KODE[randomInt(HURUF_KODE.length)];
    return s;
}
/** Kode baru sejumlah n yang belum dipakai kupon mana pun. */
async function kodeBaru(db: Db, n: number): Promise<string[]> {
    const pakai = new Set((await db.query('SELECT kode FROM kupon WHERE kode IS NOT NULL')).rows.map((x) => x.kode as string));
    const hasil: string[] = [];
    while (hasil.length < n) {
        const k = buatKode();
        if (!pakai.has(k)) { pakai.add(k); hasil.push(k); }
    }
    return hasil;
}
const alasanWajib = (v: string) => teks(v, 'Alasan', 255);

async function wajibBisaDiatur(db: Db, programId: number): Promise<string> {
    const st = await statusProgram(db, programId, true);
    if (st !== 'draf' && st !== 'terbit') throw new KuponSalah('Program sudah selesai atau dibatalkan');
    return st;
}
async function sesiMilik(db: Db, programId: number, sesiId: number) {
    const s = (await db.query('SELECT kuota FROM kupon_sesi WHERE id = $1 AND program_id = $2', [sesiId, programId])).rows[0];
    if (!s) throw new KuponSalah('Sesi tidak ada di program ini');
    return Number(s.kuota);
}

/** Pindahkan kupon draf/aktif ke sesi lain di program yang sama. Boleh melebihi kuota (ditandai). */
export async function geserKupon(db: Db, kuponIds: number[], sesiId: number): Promise<{ melebihiKuota: boolean; dipindah: number[] }> {
    if (!kuponIds.length) throw new KuponSalah('Pilih kupon yang akan digeser');
    const k = (await db.query('SELECT id, program_id, status FROM kupon WHERE id = ANY($1::bigint[]) FOR UPDATE', [kuponIds])).rows;
    if (k.length !== new Set(kuponIds).size) throw new KuponSalah('Sebagian kupon tidak ada');
    const programId = Number(k[0].program_id);
    if (k.some((x) => Number(x.program_id) !== programId)) throw new KuponSalah('Kupon harus dari program yang sama');
    await wajibBisaDiatur(db, programId);
    const kuota = await sesiMilik(db, programId, sesiId);
    if (k.some((x) => x.status === 'ditukar')) throw new KuponSalah('Ada kupon yang sudah ditukar; kupon itu tidak bisa digeser');
    if (k.some((x) => x.status !== 'draf' && x.status !== 'aktif')) throw new KuponSalah('Kupon yang dikeluarkan atau batal tidak bisa digeser');
    const r = await db.query('UPDATE kupon SET sesi_id = $2 WHERE id = ANY($1::bigint[]) AND sesi_id IS DISTINCT FROM $2 RETURNING id', [kuponIds, sesiId]);
    const isi = Number((await db.query(`SELECT count(*) AS n FROM kupon WHERE sesi_id = $1 AND status IN ('draf', 'aktif', 'ditukar')`, [sesiId])).rows[0].n);
    return { melebihiKuota: isi > kuota, dipindah: r.rows.map((x) => Number(x.id)) };
}

/** Keluarkan anggota dari program: draf menjadi dikeluarkan, aktif menjadi batal. Alasan wajib. */
export async function keluarkanKupon(db: Db, kuponId: number, alasan: string): Promise<void> {
    const a = alasanWajib(alasan);
    const k = (await db.query('SELECT program_id, status FROM kupon WHERE id = $1 FOR UPDATE', [kuponId])).rows[0];
    if (!k) throw new KuponSalah('Kupon tidak ada');
    await wajibBisaDiatur(db, Number(k.program_id));
    const baru = k.status === 'draf' ? 'dikeluarkan' : k.status === 'aktif' ? 'batal' : null;
    if (!baru) throw new KuponSalah(k.status === 'ditukar' ? 'Kupon sudah ditukar' : 'Kupon sudah dikeluarkan atau batal');
    await db.query('UPDATE kupon SET status = $2, alasan = $3 WHERE id = $1', [kuponId, baru, a]);
}

/** Tambah anggota aktif mana pun ke program dengan alasan (keputusan pengguna: tidak harus lolos syarat). */
export async function tambahManual(db: Db, programId: number, anggotaId: number, sesiId: number, alasan: string): Promise<number> {
    const a = alasanWajib(alasan);
    const st = await wajibBisaDiatur(db, programId);
    await sesiMilik(db, programId, sesiId);
    const ang = (await db.query('SELECT aktif, tgl_keluar FROM anggota WHERE id = $1', [anggotaId])).rows[0];
    if (!ang) throw new KuponSalah('Anggota tidak ada');
    if (!ang.aktif || ang.tgl_keluar) throw new KuponSalah('Anggota sudah tidak aktif');
    if ((await db.query('SELECT 1 FROM kupon WHERE program_id = $1 AND anggota_id = $2', [programId, anggotaId])).rowCount)
        throw new KuponSalah('Anggota sudah punya kupon di program ini');
    const kode = st === 'terbit' ? (await kodeBaru(db, 1))[0] : null;
    const r = await db.query(
        `INSERT INTO kupon (program_id, anggota_id, sesi_id, status, kode, manual, alasan) VALUES ($1, $2, $3, $4, $5, true, $6) RETURNING id`,
        [programId, anggotaId, sesiId, st === 'terbit' ? 'aktif' : 'draf', kode, a]);
    return Number(r.rows[0].id);
}

/** Terbitkan program draf: semua kupon draf menjadi aktif berkode. Mengembalikan id kupon yang terbit (untuk notifikasi). */
export async function terbitkan(db: Db, programId: number, oleh: string): Promise<number[]> {
    await wajibDraf(db, programId);
    if (!(await db.query('SELECT 1 FROM kupon_sesi WHERE program_id = $1', [programId])).rowCount) throw new KuponSalah('Buat minimal satu sesi penukaran');
    const r = (await db.query(
        `SELECT count(*)::int AS n, count(*) FILTER (WHERE sesi_id IS NULL)::int AS tanpa FROM kupon WHERE program_id = $1 AND status = 'draf'`,
        [programId])).rows[0];
    if (!Number(r.n)) throw new KuponSalah('Belum ada anggota yang mendapat kupon; jalankan Saring & Bagi dulu');
    if (Number(r.tanpa)) throw new KuponSalah(`${r.tanpa} anggota belum mendapat sesi; tambah kuota/sesi atau geser dulu`);
    const ids = (await db.query(`SELECT id FROM kupon WHERE program_id = $1 AND status = 'draf' ORDER BY id`, [programId])).rows.map((x) => Number(x.id));
    await db.query(
        `UPDATE kupon k SET status = 'aktif', kode = u.kode FROM unnest($1::bigint[], $2::text[]) AS u(id, kode) WHERE k.id = u.id`,
        [ids, await kodeBaru(db, ids.length)]);
    await db.query(`UPDATE kupon_program SET status = 'terbit', diterbitkan_oleh = $2, diterbitkan_pada = now(), diubah_pada = now() WHERE id = $1`, [programId, oleh]);
    return ids;
}

/** Tutup program terbit: penukaran dan geser berhenti. */
export async function selesaikanProgram(db: Db, programId: number): Promise<void> {
    if (await statusProgram(db, programId, true) !== 'terbit') throw new KuponSalah('Hanya program yang sedang terbit yang bisa diselesaikan');
    await db.query(`UPDATE kupon_program SET status = 'selesai', diubah_pada = now() WHERE id = $1`, [programId]);
}

/** Batalkan program terbit: kupon aktif menjadi batal (yang sudah ditukar tetap). Mengembalikan id kupon yang dibatalkan. */
export async function batalkanProgram(db: Db, programId: number, alasan: string): Promise<number[]> {
    const a = alasanWajib(alasan);
    if (await statusProgram(db, programId, true) !== 'terbit') throw new KuponSalah('Hanya program yang sedang terbit yang bisa dibatalkan; program draf cukup dihapus');
    const r = await db.query(`UPDATE kupon SET status = 'batal', alasan = $2 WHERE program_id = $1 AND status = 'aktif' RETURNING id`, [programId, a]);
    await db.query(`UPDATE kupon_program SET status = 'batal', alasan_batal = $2, diubah_pada = now() WHERE id = $1`, [programId, a]);
    return r.rows.map((x) => Number(x.id));
}

// ---------- Cari, tukar, batal tukar, laporan, pengingat, kupon saya ----------

export interface InfoKupon {
    id: number; kode: string | null; status: string; kedaluwarsa: boolean; alasan: string | null; manual: boolean;
    programId: number; program: string; hadiah: string; programStatus: string; gambarId: number | null; gambarToken: string | null; tglKedaluwarsa: string;
    sesiId: number | null; sesi: string | null; tanggal: string | null; jamMulai: string | null; jamSelesai: string | null;
    lokasi: string | null; warna: string | null;
    anggotaId: number; kodeAgt: string; nama: string; anggotaAktif: boolean;
    ditukarPada: string | null; ditukarOleh: string | null; diambilOleh: string | null; diLuarSesi: boolean;
}

/** Baris kupon lengkap; $1 = tanggal acuan kedaluwarsa (NULL = hari ini). Parameter filter mulai $2. */
const SELECT_KUPON = `
    SELECT k.id, k.kode, k.status, p.tgl_kedaluwarsa < COALESCE($1::date, current_date) AS kedaluwarsa, k.alasan, k.manual,
           p.id AS program_id, p.nama AS program, p.hadiah, p.status AS program_status, p.gambar_id, g.token AS gambar_token, p.tgl_kedaluwarsa,
           s.id AS sesi_id, s.nama AS sesi, s.tanggal, to_char(s.jam_mulai, 'HH24:MI') AS jam_mulai, to_char(s.jam_selesai, 'HH24:MI') AS jam_selesai,
           s.lokasi, s.warna, a.id AS anggota_id, a.kode_agt, a.nama, (a.aktif AND a.tgl_keluar IS NULL) AS anggota_aktif,
           to_char(k.ditukar_pada AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS ditukar_pada, k.ditukar_oleh, k.diambil_oleh, k.di_luar_sesi
      FROM kupon k JOIN kupon_program p ON p.id = k.program_id JOIN anggota a ON a.id = k.anggota_id
      LEFT JOIN kupon_sesi s ON s.id = k.sesi_id
      LEFT JOIN pengumuman_gambar g ON g.id = p.gambar_id`;

const tglTeks = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v));
function keInfo(x: any): InfoKupon {
    return {
        id: Number(x.id), kode: x.kode, status: x.status, kedaluwarsa: !!x.kedaluwarsa, alasan: x.alasan, manual: !!x.manual,
        programId: Number(x.program_id), program: x.program, hadiah: x.hadiah, programStatus: x.program_status,
        gambarId: x.gambar_id == null ? null : Number(x.gambar_id), gambarToken: x.gambar_token ?? null, tglKedaluwarsa: tglTeks(x.tgl_kedaluwarsa)!,
        sesiId: x.sesi_id == null ? null : Number(x.sesi_id), sesi: x.sesi, tanggal: tglTeks(x.tanggal), jamMulai: x.jam_mulai, jamSelesai: x.jam_selesai,
        lokasi: x.lokasi, warna: x.warna, anggotaId: Number(x.anggota_id), kodeAgt: x.kode_agt, nama: x.nama, anggotaAktif: !!x.anggota_aktif,
        ditukarPada: x.ditukar_pada, ditukarOleh: x.ditukar_oleh, diambilOleh: x.diambil_oleh, diLuarSesi: !!x.di_luar_sesi,
    };
}
async function satuKupon(db: Db, kuponId: number, hari: string | null = null): Promise<InfoKupon | null> {
    const r = await db.query(`${SELECT_KUPON} WHERE k.id = $2`, [hari, kuponId]);
    return r.rows[0] ? keInfo(r.rows[0]) : null;
}

/** Cari kupon terbit untuk penukaran: kode kupon atau kode anggota (persis), atau nama (minimal 3 huruf). */
export async function cariKupon(db: Db, q: string): Promise<InfoKupon[]> {
    const t = (q ?? '').trim();
    if (!t) return [];
    const r = await db.query(
        `${SELECT_KUPON} WHERE p.status IN ('terbit', 'selesai') AND k.status IN ('aktif', 'ditukar', 'batal')
            AND (upper(k.kode) = upper($2) OR a.kode_agt = $2 OR (length($2) >= 3 AND a.nama ILIKE '%' || $2 || '%'))
          ORDER BY (k.status = 'aktif') DESC, p.id DESC, a.nama LIMIT 20`, [null, t]);
    return r.rows.map(keInfo);
}

export type HasilTukar =
    | { ok: true; kupon: InfoKupon }
    | { ok: false; alasan: 'sudah_ditukar' | 'kedaluwarsa' | 'tidak_berlaku'; kupon: InfoKupon }
    | { ok: false; alasan: 'perlu_konfirmasi'; peringatan: Peringatan[]; kupon: InfoKupon };

/**
 * Serahkan hadiah untuk satu kupon. Peringatan (bukan jadwal sesinya, anggota sudah keluar) harus dikonfirmasi petugas lewat `abaikan`.
 * Perubahan status atomik (WHERE status = 'aktif'): bila dua petugas menekan bersamaan, hanya satu yang berhasil.
 */
export async function tukarKupon(db: Db, kuponId: number,
    o: { oleh: string; diambilOleh?: string; abaikan?: Peringatan[]; hariIni?: string }): Promise<HasilTukar> {
    const hari = o.hariIni ?? tglTeks((await db.query('SELECT current_date AS d')).rows[0].d)!;
    const k = await satuKupon(db, kuponId, hari);
    if (!k) throw new KuponSalah('Kupon tidak ada');
    if (k.status === 'ditukar') return { ok: false, alasan: 'sudah_ditukar', kupon: k };
    if (k.status !== 'aktif' || k.programStatus !== 'terbit') return { ok: false, alasan: 'tidak_berlaku', kupon: k };
    if (k.kedaluwarsa) return { ok: false, alasan: 'kedaluwarsa', kupon: k };
    const peringatan: Peringatan[] = [];
    if (k.tanggal !== hari) peringatan.push('di_luar_sesi');
    if (!k.anggotaAktif) peringatan.push('anggota_keluar');
    const belum = peringatan.filter((p) => !(o.abaikan ?? []).includes(p));
    if (belum.length) return { ok: false, alasan: 'perlu_konfirmasi', peringatan: belum, kupon: k };
    const diambil = (o.diambilOleh ?? '').trim().slice(0, 100) || null;
    const r = await db.query(
        `UPDATE kupon SET status = 'ditukar', ditukar_pada = now(), ditukar_oleh = $2, diambil_oleh = $3, di_luar_sesi = $4, peringatan_diabaikan = $5
          WHERE id = $1 AND status = 'aktif'`,
        [kuponId, o.oleh, diambil, peringatan.includes('di_luar_sesi'), peringatan.length ? peringatan.join(',') : null]);
    const baru = (await satuKupon(db, kuponId, hari))!;
    if (!r.rowCount) return baru.status === 'ditukar' ? { ok: false, alasan: 'sudah_ditukar', kupon: baru } : { ok: false, alasan: 'tidak_berlaku', kupon: baru };
    return { ok: true, kupon: baru };
}

/** Batalkan penukaran (salah tekan): kupon kembali aktif. Alasan wajib. */
export async function batalTukar(db: Db, kuponId: number, alasan: string): Promise<void> {
    const a = alasanWajib(alasan);
    const k = (await db.query('SELECT program_id, status FROM kupon WHERE id = $1 FOR UPDATE', [kuponId])).rows[0];
    if (!k) throw new KuponSalah('Kupon tidak ada');
    if (await statusProgram(db, Number(k.program_id)) !== 'terbit') throw new KuponSalah('Program sudah selesai atau dibatalkan');
    if (k.status !== 'ditukar') throw new KuponSalah('Kupon belum ditukar');
    await db.query(
        `UPDATE kupon SET status = 'aktif', ditukar_pada = NULL, ditukar_oleh = NULL, diambil_oleh = NULL, di_luar_sesi = false,
            peringatan_diabaikan = NULL, alasan = $2 WHERE id = $1`, [kuponId, `Batal tukar: ${a}`.slice(0, 255)]);
}

export interface RekapSesi { sesiId: number | null; nama: string; warna: string | null; tanggal: string | null; kuota: number; jumlah: number; ditukar: number; diLuarSesi: number }
/** Rekap per sesi (termasuk sesi kosong dan baris "tanpa sesi" bila ada). Jumlah = kupon draf/aktif/ditukar. */
export async function rekapProgram(db: Db, programId: number): Promise<{ sesi: RekapSesi[] }> {
    const r = await db.query(
        `SELECT s.id AS sesi_id, COALESCE(s.nama, 'Tanpa sesi') AS nama, s.warna, s.tanggal, COALESCE(s.kuota, 0) AS kuota,
                count(k.id) FILTER (WHERE k.status IN ('draf', 'aktif', 'ditukar'))::int AS jumlah,
                count(k.id) FILTER (WHERE k.status = 'ditukar')::int AS ditukar,
                count(k.id) FILTER (WHERE k.status = 'ditukar' AND k.di_luar_sesi)::int AS di_luar
           FROM kupon_sesi s FULL JOIN (SELECT * FROM kupon WHERE program_id = $1) k ON k.sesi_id = s.id
          WHERE s.program_id = $1 OR (s.id IS NULL AND k.status IN ('draf', 'aktif'))
          GROUP BY s.id, s.nama, s.warna, s.tanggal, s.kuota, s.urut ORDER BY s.urut NULLS LAST, s.id`, [programId]);
    return {
        sesi: r.rows.map((x) => ({
            sesiId: x.sesi_id == null ? null : Number(x.sesi_id), nama: x.nama, warna: x.warna, tanggal: tglTeks(x.tanggal), kuota: Number(x.kuota),
            jumlah: Number(x.jumlah), ditukar: Number(x.ditukar), diLuarSesi: Number(x.di_luar),
        })),
    };
}

/** Semua kupon satu program untuk admin (semua status), terurut sesi lalu nama. */
export async function daftarKuponProgram(db: Db, programId: number, f: { sesiId?: number | null; status?: string } = {}): Promise<InfoKupon[]> {
    const r = await db.query(
        `${SELECT_KUPON} WHERE k.program_id = $2
            AND ($3::bigint IS NULL OR k.sesi_id = $3) AND ($4::boolean IS NOT TRUE OR k.sesi_id IS NULL)
            AND ($5::text IS NULL OR k.status = $5)
          ORDER BY s.urut NULLS LAST, s.id, a.nama, a.id`,
        [null, programId, f.sesiId ?? null, f.sesiId === null, f.status ?? null]);
    return r.rows.map(keInfo);
}

/** Kupon aktif (belum ditukar, belum kedaluwarsa) di satu sesi program terbit, untuk pengingat. */
export async function targetPengingat(db: Db, sesiId: number): Promise<{ kuponId: number; anggotaId: number }[]> {
    const r = await db.query(
        `SELECT k.id, k.anggota_id FROM kupon k JOIN kupon_program p ON p.id = k.program_id
          WHERE k.sesi_id = $1 AND k.status = 'aktif' AND p.status = 'terbit' AND p.tgl_kedaluwarsa >= current_date`, [sesiId]);
    return r.rows.map((x) => ({ kuponId: Number(x.id), anggotaId: Number(x.anggota_id) }));
}

const KUPON_ANGGOTA = `k.anggota_id = $2 AND p.status IN ('terbit', 'selesai', 'batal') AND k.status IN ('aktif', 'ditukar', 'batal')`;
/** Kupon milik anggota untuk PWA (anggotaId wajib dari sesi): aktif dulu, lalu terbaru. */
export async function kuponSaya(db: Db, anggotaId: number): Promise<InfoKupon[]> {
    const r = await db.query(
        `${SELECT_KUPON} WHERE ${KUPON_ANGGOTA}
          ORDER BY (k.status = 'aktif' AND p.status = 'terbit' AND p.tgl_kedaluwarsa >= current_date) DESC, s.tanggal DESC NULLS LAST, k.id DESC`,
        [null, anggotaId]);
    return r.rows.map(keInfo);
}
/** Satu kupon milik anggota; null bila bukan miliknya. */
export async function kuponSayaSatu(db: Db, anggotaId: number, kuponId: number): Promise<InfoKupon | null> {
    const r = await db.query(`${SELECT_KUPON} WHERE ${KUPON_ANGGOTA} AND k.id = $3`, [null, anggotaId, kuponId]);
    return r.rows[0] ? keInfo(r.rows[0]) : null;
}
