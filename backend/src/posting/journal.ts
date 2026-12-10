import type { Db } from '../db.ts';
import { fromUnits, toUnits } from './money.ts';
import type { SumberProses } from './sumber-proses.ts';

export interface JournalLine {
    kodePerkiraan: string;
    debit?: string | number;
    kredit?: string | number;
    /** Keterangan baris; bawaan: deskripsi jurnal. */
    deskripsi?: string;
    /** Tanggal baris bila berbeda dari tanggal jurnal (jurnal tutup buku: penutupan 31-12 dan saldo awal 01-01 dalam satu bukti). */
    tanggal?: string;
}

export interface JournalInput {
    nomorBukti: string;
    tanggal: string; // YYYY-MM-DD
    deskripsi: string;
    opr: string;
    sumberTipe: string | null;
    sumberId: number | string | null;
    /** Awalan kolom tahun, mis. 'JU' untuk jurnal umum desktop (JU261009). */
    tahunPrefix?: string;
    /** Kolom no_bukti_transaksi; bawaan nomorBukti. Desktop mengisi nomor pinjaman untuk jurnal angsuran. */
    noBuktiTransaksi?: string;
    lines: JournalLine[];
    /** Nomor urut baris jurnal (kolom urut); bawaan: nextval seq_jurnal_urut. Diisi bila nomor bukti memuat urut itu (SHU/yymmdd/urut). */
    urut?: number;
    /**
     * Izinkan jurnal tak seimbang. Hanya untuk jurnal tutup buku: saldo awal tahun baru memindahkan saldo apa adanya, termasuk
     * selisih dari jurnal lama yang tidak seimbang di data (desktop juga memindahkannya). Selisihnya dikembalikan oleh pemanggil.
     */
    izinTakSeimbang?: boolean;
    /** Tambahkan baris ke nomor bukti yang sudah ada (bawaan: hapus dulu seluruh baris bernomor sama, seperti desktop). */
    tambah?: boolean;
    /** Kolom status baris jurnal; bawaan kosong. 'Penyesuaian' menandai jurnal penyesuaian (neraca lajur); 'Reconcile' dipakai Bank Book desktop. */
    status?: string;
    /** Penanda asal proses transaksi ('manual', 'sistem_potongan', 'sistem_shu', 'sistem_batal', 'sistem_online'). Bawaan: 'manual'. */
    sumberProses?: SumberProses;
}

/** Tolak tanggal di tahun yang sudah ditutup: saldonya sudah dipindah oleh jurnal tutup buku (TBT), jadi perubahan di sana membuat neraca berselisih. */
export async function cekPeriodeTerbuka(db: Pick<Db, 'query'>, tanggal: string) {
    const o = (await db.query<{ t: string | null }>(
        `SELECT MAX(tanggal_jurnalumum)::text t FROM jurnal_umum WHERE nomor_bukti LIKE 'TBT/%' AND tanggal_jurnalumum = date_trunc('year', tanggal_jurnalumum)::date`)).rows[0].t;
    if (o && tanggal < o) throw new Error(`Periode sampai ${o.slice(0, 4)}-01-01 sudah ditutup; tanggal ${tanggal} tidak bisa diubah`);
}

/** Pemeriksaan yang sama untuk bukti yang akan dihapus. */
/**
 * Jurnal manual hanya boleh ke akun detail (tanpa anak di COA). Hanya dipanggil dari form jurnal dan Bank Book, bukan mesin posting transaksi.
 * `tetap`: akun yang sudah ada di bukti saat diubah, supaya jurnal lama yang terlanjur memakai akun induk tetap bisa disimpan.
 */
export async function cekAkunDetail(db: Pick<Db, 'query'>, kode: string[], tetap: string[] = []) {
    const r = await db.query<{ kode_perkiraan: string; nama_perkiraan: string }>(
        `SELECT p.kode_perkiraan, p.nama_perkiraan FROM perkiraan p
          WHERE p.kode_perkiraan = ANY($1) AND NOT p.kode_perkiraan = ANY($2) AND EXISTS (SELECT 1 FROM perkiraan x WHERE x.parent_id = p.id AND x.id <> p.id)
          ORDER BY p.kode_perkiraan LIMIT 1`, [kode, tetap]);
    const a = r.rows[0];
    if (a) throw new Error(`Akun ${a.kode_perkiraan} ${a.nama_perkiraan} adalah akun induk; pilih akun detail di bawahnya`);
}

export async function cekBuktiTerbuka(db: Pick<Db, 'query'>, nomorBukti: string) {
    const t = (await db.query<{ t: string | null }>('SELECT MIN(tanggal_jurnalumum)::text t FROM jurnal_umum WHERE nomor_bukti = $1', [nomorBukti])).rows[0].t;
    if (t) await cekPeriodeTerbuka(db, t);
}

const yymmdd = (d: string) => d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10);

/**
 * Posting ke jurnal_umum. Meniru PostKeJurnalUmum desktop (baris bernilai nol dilewati,
 * hapus lalu isi ulang per nomor_bukti) dan menambah pemeriksaan yang tidak ada di desktop:
 * total debit harus sama dengan total kredit.
 */
export async function postJournal(db: Db, j: JournalInput): Promise<number> {
    const lines = j.lines.filter((l) => toUnits(l.debit ?? 0) !== 0n || toUnits(l.kredit ?? 0) !== 0n);
    const d = lines.reduce((s, l) => s + toUnits(l.debit ?? 0), 0n);
    const k = lines.reduce((s, l) => s + toUnits(l.kredit ?? 0), 0n);
    if (lines.length === 0) throw new Error(`Jurnal ${j.nomorBukti} kosong`);
    if (d !== k && !j.izinTakSeimbang) throw new Error(`Jurnal ${j.nomorBukti} tidak seimbang: debit ${fromUnits(d)} kredit ${fromUnits(k)}`);

    // Jurnal tutup buku memang bertanggal di akhir tahun yang ditutup. Jurnal yang digantikan (bukti sama) ikut diperiksa.
    if (!j.nomorBukti.startsWith('TBT/')) {
        await cekPeriodeTerbuka(db, lines.map((l) => l.tanggal ?? j.tanggal).sort()[0]);
        if (!j.tambah) await cekBuktiTerbuka(db, j.nomorBukti);
    }

    const kodes = [...new Set(lines.map((l) => l.kodePerkiraan))];
    const acc = await db.query<{ id: string; kode_perkiraan: string }>(
        'SELECT id, kode_perkiraan FROM perkiraan WHERE kode_perkiraan = ANY($1)', [kodes]);
    const idOf = new Map(acc.rows.map((r) => [r.kode_perkiraan, r.id]));
    for (const c of kodes) if (!idOf.has(c)) throw new Error(`Akun ${c} tidak ada di perkiraan`);

    if (!j.tambah) await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [j.nomorBukti]);
    const urut = j.urut ?? Number((await db.query("SELECT nextval('seq_jurnal_urut') v")).rows[0].v);
    for (const l of lines) {
        const urutan = Number((await db.query("SELECT nextval('seq_jurnal_urutan') v")).rows[0].v);
        await db.query(
            `INSERT INTO jurnal_umum (urutan, tanggal_jurnalumum, nomor_bukti, no_bukti_transaksi, tahun, kode_perkiraan,
                urut, debit_jurnalumum, kredit_jurnalumum, deskripsi, opr, sumber_tipe, sumber_id, perkiraan_id, tgl_transaksi, status, keterangan_bukti, sumber_proses)
             VALUES ($1,$2,$3,$14,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$2,$15,$16,$17)`,
            [urutan, l.tanggal ?? j.tanggal, j.nomorBukti, (j.tahunPrefix ?? '') + yymmdd(l.tanggal ?? j.tanggal), l.kodePerkiraan, urut,
             fromUnits(toUnits(l.debit ?? 0)), fromUnits(toUnits(l.kredit ?? 0)), l.deskripsi || j.deskripsi, j.opr,
             j.sumberTipe, j.sumberId, idOf.get(l.kodePerkiraan), j.noBuktiTransaksi ?? j.nomorBukti, j.status ?? '', j.deskripsi, j.sumberProses ?? 'manual']);
    }
    return lines.length;
}
