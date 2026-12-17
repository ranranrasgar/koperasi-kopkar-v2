import type { Db } from '../db.ts';
import { cekAkunDetail, cekBuktiTerbuka, postJournal, type JournalLine } from './journal.ts';
import type { SumberProses } from './sumber-proses.ts';

/** Nilai kolom status jurnal_umum untuk jurnal penyesuaian (dipakai neraca lajur untuk memisahkan kolom penyesuaian). */
export const STATUS_PENYESUAIAN = 'Penyesuaian';

export interface JurnalUmumInput {
    tanggal: string; // YYYY-MM-DD
    deskripsi: string;
    opr: string;
    lines: JournalLine[]; // deskripsi per baris boleh diisi, seperti jurnal memorial desktop
    /** Jurnal penyesuaian: nomor JP/yymmdd/n dan status 'Penyesuaian' pada tiap barisnya. Hanya berlaku untuk jurnal baru. */
    penyesuaian?: boolean;
    /** No. Reff (kolom no_bukti_transaksi). Kosong = sama dengan nomor bukti. */
    noReff?: string;
}

const yymmdd = (d: string) => d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10);

/**
 * Jurnal umum (memorial) yang diinput kasir. Nomor JU/yymmdd/n diambil dari seq_jurnal_umum_no; sequence
 * dimulai di atas nomor JU tertinggi dari desktop sehingga tidak pernah sama dengan nomor lama
 * (postJournal menghapus baris dengan nomor yang sama sebelum mengisi ulang).
 * Jurnal penyesuaian memakai tabel yang sama dengan nomor JP/yymmdd/n (seq_jurnal_penyesuaian_no) dan status 'Penyesuaian'.
 */
/** Nomor urut berikutnya untuk pratinjau di form, tanpa memakai sequence. Nomor final diberikan saat simpan, jadi bisa berbeda bila ada jurnal lain lebih dulu. */
export async function nomorJurnalBerikut(db: Pick<Db, 'query'>, penyesuaian: boolean): Promise<number> {
    const r = await db.query<{ n: string }>(`SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END n FROM ${penyesuaian ? 'seq_jurnal_penyesuaian_no' : 'seq_jurnal_umum_no'}`);
    return Number(r.rows[0].n);
}

const cekReff = (r?: string) => {
    const v = r?.trim();
    if (v && v.length > 100) throw new Error('No. Reff maksimal 100 karakter');
    return v || undefined;
};

export async function postJurnalUmum(db: Db, i: JurnalUmumInput): Promise<{ nomorBukti: string; baris: number }> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.tanggal)) throw new Error('Tanggal jurnal tidak valid');
    if (!i.deskripsi.trim()) throw new Error('Keterangan jurnal wajib diisi');
    await cekAkunDetail(db, i.lines.map((l) => l.kodePerkiraan));
    const awalan = i.penyesuaian ? 'JP' : 'JU';
    const n = Number((await db.query(`SELECT nextval('${i.penyesuaian ? 'seq_jurnal_penyesuaian_no' : 'seq_jurnal_umum_no'}') v`)).rows[0].v);
    const nomorBukti = `${awalan}/${yymmdd(i.tanggal)}/${n}`;
    const ada = await db.query('SELECT 1 FROM jurnal_umum WHERE nomor_bukti = $1 LIMIT 1', [nomorBukti]);
    if (ada.rows[0]) throw new Error(`Nomor jurnal ${nomorBukti} sudah dipakai`);
    const baris = await postJournal(db, {
        nomorBukti, tanggal: i.tanggal, deskripsi: i.deskripsi.trim(), opr: i.opr,
        sumberTipe: i.penyesuaian ? 'penyesuaian' : 'jurnal', sumberId: null, tahunPrefix: awalan, lines: i.lines,
        noBuktiTransaksi: cekReff(i.noReff), status: i.penyesuaian ? STATUS_PENYESUAIAN : '',
    });
    return { nomorBukti, baris };
}

export interface BarisBukti { kodePerkiraan: string; namaPerkiraan: string; deskripsi: string; debit: string; kredit: string }
export interface BuktiJurnal {
    nomorBukti: string; noReff: string; tanggal: string; deskripsi: string; opr: string; baris: BarisBukti[];
    /** Bukti bertanda jurnal penyesuaian (semua barisnya berstatus 'Penyesuaian'). */
    penyesuaian: boolean;
    /** Alasan bukti tidak boleh diubah/dihapus lewat web, atau null bila boleh. */
    terkunci: string | null;
    /** Nilai transaksi asal (simpanan / pinjaman / angsuran) untuk peringatan jika total jurnal diubah berbeda. */
    nilaiAsal?: string | null;
}

/**
 * Semua jenis bukti boleh diubah dari web (mis. mengganti akun kas/bank jurnal pencairan atau angsuran). Bila akun kas/bank tunggal
 * (1.1.01.10 s.d. 1.1.01.60) berubah pada jurnal transaksi simpanan/pinjaman/KPR, kolom kas_perkiraan_id di kartu asalnya ikut diselaraskan.
 * Periode tutup buku dijaga cekBuktiTerbuka. Hapus dibatasi lagi oleh alasanTolakHapus.
 * Pengecualian: jurnal tutup buku (TBT/). Bukti itu bertanggal di awal tahun yang baru dibuka dan postJournal tidak memeriksa periodenya,
 * jadi cekBuktiTerbuka tidak melindunginya; ubah atau batalkan lewat menu Tutup Buku & SHU.
 */
export function alasanTerkunci(nomorBukti: string): string | null {
    if (nomorBukti.startsWith('TBT/')) return 'Jurnal tutup buku tidak bisa diubah atau dihapus di sini; batalkan lewat menu Tutup Buku & SHU.';
    return null;
}

/**
 * Bukti yang sudah dibatalkan lewat Batal Transaksi, atau pembaliknya: kedua jurnal saling meniadakan. Bila salah satunya diubah atau dihapus,
 * pembatalan tidak lagi nol dan saldo akun bergeser (kejadian 18 November: ANGS dihapus, pembalik BTLA tertinggal). Jadi keduanya dikunci.
 */
async function alasanBatal(db: Pick<Db, 'query'>, nomorBukti: string): Promise<string | null> {
    const k = (await db.query<{ no_bukti: string; no_bukti_pembalik: string }>(
        "SELECT no_bukti, no_bukti_pembalik FROM transaksi_koreksi WHERE aksi = 'batal' AND $1 IN (no_bukti, no_bukti_pembalik) LIMIT 1", [nomorBukti])).rows[0];
    return k ? `Bukti ini bagian dari pembatalan ${k.no_bukti} (pembalik ${k.no_bukti_pembalik}). Jurnal asal dan pembaliknya saling meniadakan, jadi tidak bisa diubah atau dihapus satuan (Superadmin dapat membersihkan pasangannya sekaligus di Sistem -> Audit Data bagian Riwayat koreksi).` : null;
}

/** Bukti manual: Jurnal Umum, Jurnal Penyesuaian, Bank Book. */
const MANUAL = /^(JU|JP|BB)\//;

/**
 * Alasan bukti tidak boleh dihapus dari Jurnal Umum/Jurnal Bermasalah, atau null. Bukti manual boleh. Jurnal dari transaksi hanya boleh dihapus
 * bila transaksi asalnya sudah tidak ada (jurnal yatim); selama transaksinya ada, hapus jurnalnya membuat buku pembantu dan Buku Besar berbeda,
 * jadi pakai Batal Transaksi (membuat pembalik) atau ubah jurnalnya.
 */
export async function alasanTolakHapus(db: Pick<Db, 'query'>, nomorBukti: string): Promise<string | null> {
    if (MANUAL.test(nomorBukti)) return null;
    const ada = (await db.query<{ ada: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM simpanan WHERE no_bukti = $1)
             OR EXISTS (SELECT 1 FROM pinjaman_tunai_rincian WHERE no_bukti = $1)
             OR EXISTS (SELECT 1 FROM pinjaman_tunai WHERE no_pinjaman = $1)
             OR EXISTS (SELECT 1 FROM kpr_rincian WHERE no_bukti = $1)
             OR EXISTS (SELECT 1 FROM kpr WHERE no_pinjaman = $1)
             OR EXISTS (SELECT 1 FROM kantin_penjualan WHERE no_bukti = $1)
             OR EXISTS (SELECT 1 FROM kantin_stok_mutasi WHERE no_bukti = $1)
             OR EXISTS (SELECT 1 FROM tenant_penyelesaian WHERE no_bukti = $1)
             OR EXISTS (SELECT 1 FROM jurnal_umum j JOIN kantin_sesi_kasir k ON k.id::text = j.sumber_id::text
                         WHERE j.nomor_bukti = $1 AND j.sumber_tipe = 'kantin_sesi') AS ada`, [nomorBukti])).rows[0].ada;
    return ada ? `Bukti ${nomorBukti} dibuat oleh transaksi yang masih ada. Batalkan transaksinya lewat Batal Transaksi (jurnal pembalik dibuat otomatis) atau ubah jurnalnya; jangan dihapus dari Jurnal Umum.` : null;
}

/** Baca satu bukti lengkap (untuk voucher dan form ubah); null bila tidak ada. */
export async function bacaJurnalUmum(db: Pick<Db, 'query'>, nomorBukti: string): Promise<BuktiJurnal | null> {
    const r = await db.query<{ kode_perkiraan: string; nama_perkiraan: string | null; deskripsi: string | null; d: string; k: string;
        tanggal: string; opr: string | null; status: string | null; no_bukti_transaksi: string; keterangan_bukti: string | null }>(
        `SELECT j.kode_perkiraan, p.nama_perkiraan, j.deskripsi, j.debit_jurnalumum d, j.kredit_jurnalumum k, j.tanggal_jurnalumum::text tanggal, j.opr, j.status,
                j.no_bukti_transaksi, j.keterangan_bukti
           FROM jurnal_umum j LEFT JOIN perkiraan p ON p.kode_perkiraan = j.kode_perkiraan
          WHERE j.nomor_bukti = $1 ORDER BY CASE WHEN j.debit_jurnalumum > 0 THEN 0 ELSE 1 END, j.urutan`, [nomorBukti]);
    if (!r.rows.length) return null;
    let nilaiAsal: string | null = null;
    if (!MANUAL.test(nomorBukti) && !nomorBukti.startsWith('SHU/') && !nomorBukti.startsWith('KTN-') && !nomorBukti.startsWith('TBT/')) {
        const asal = (await db.query<{ nilai: string | null }>(
            `SELECT (rp_setoran + rp_pengambilan)::text AS nilai FROM simpanan WHERE no_bukti = $1
             UNION ALL SELECT (debit_pokok + debit_bunga + rp_adm + rp_provisi)::text FROM pinjaman_tunai_rincian WHERE no_bukti = $1 AND angsuran_ke > 0
             UNION ALL SELECT rp_pinjaman_pokok::text FROM pinjaman_tunai WHERE no_pinjaman = $1
             UNION ALL SELECT debit_pokok::text FROM kpr_rincian WHERE no_bukti = $1 AND angsuran_ke > 0
             LIMIT 1`,
            [nomorBukti],
        )).rows[0];
        nilaiAsal = asal?.nilai ?? null;
    }
    const baris = r.rows.map((x) => ({ kodePerkiraan: x.kode_perkiraan, namaPerkiraan: x.nama_perkiraan ?? '', deskripsi: x.deskripsi ?? '', debit: x.d, kredit: x.k }));
    return {
        nomorBukti, noReff: r.rows[0].no_bukti_transaksi || nomorBukti, tanggal: r.rows[0].tanggal, opr: r.rows[0].opr ?? '', baris,
        penyesuaian: r.rows.every((x) => x.status === STATUS_PENYESUAIAN),
        // Jurnal lama tanpa keterangan_bukti: keterangan baris yang paling sering (baris tanpa keterangan sendiri memakainya).
        deskripsi: r.rows[0].keterangan_bukti ?? [...baris.reduce((m, x) => m.set(x.deskripsi, (m.get(x.deskripsi) ?? 0) + 1), new Map<string, number>())]
            .sort((a, b) => b[1] - a[1])[0][0],
        terkunci: alasanTerkunci(nomorBukti) ?? await alasanBatal(db, nomorBukti),
        nilaiAsal,
    };
}

const SUMBER_KAS_TABEL: Record<string, { tabel: string; kolom: string }> = {
    pinjaman_tunai_rincian: { tabel: 'pinjaman_tunai_rincian', kolom: 'no_bukti' },
    pinjaman_tunai: { tabel: 'pinjaman_tunai', kolom: 'no_pinjaman' },
    simpanan: { tabel: 'simpanan', kolom: 'no_bukti' },
    kpr_rincian: { tabel: 'kpr_rincian', kolom: 'no_bukti' },
};

/** Selaraskan kas_perkiraan_id kartu asal bila jurnal memiliki tepat satu akun kas/bank (1.1.01.10..1.1.01.60). */
async function sinkronKasSumber(db: Db, nomorBukti: string, sumberTipe: string | null, lines: JournalLine[]) {
    const target = sumberTipe ? SUMBER_KAS_TABEL[sumberTipe] : undefined;
    if (!target) return;
    const kasCodes = [...new Set(lines.map((l) => l.kodePerkiraan).filter((k) => k >= '1.1.01.10' && k <= '1.1.01.60'))];
    if (kasCodes.length !== 1) return;
    const perk = (await db.query<{ id: string }>('SELECT id FROM perkiraan WHERE kode_perkiraan = $1', [kasCodes[0]])).rows[0];
    if (!perk) return;
    await db.query(`UPDATE ${target.tabel} SET kas_perkiraan_id = $2 WHERE ${target.kolom} = $1`, [nomorBukti, perk.id]);
}

/**
 * Ubah bukti jurnal jenis apa pun: isi diganti; nomor, tanggal, penanda penyesuaian, serta asal transaksi
 * (sumber_tipe, sumber_id, awalan tahun) tetap seperti semula.
 */
export async function ubahJurnalUmum(db: Db, nomorBukti: string, i: JurnalUmumInput): Promise<{ nomorBukti: string; baris: number }> {
    const b = await bacaJurnalUmum(db, nomorBukti);
    if (!b) throw new Error(`Bukti ${nomorBukti} tidak ditemukan`);
    const asal = (await db.query<{ sumber_tipe: string | null; sumber_id: string | null; tahun: string | null; sumber_proses: SumberProses | null }>(
        'SELECT sumber_tipe, sumber_id, tahun, sumber_proses FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan LIMIT 1', [nomorBukti])).rows[0];
    if (b.terkunci) throw new Error(`Bukti ${nomorBukti}: ${b.terkunci}`);
    if (b.tanggal !== i.tanggal) throw new Error('Tanggal jurnal tidak bisa diubah; hapus lalu buat jurnal baru di tanggal lain');
    if (!i.deskripsi.trim()) throw new Error('Keterangan jurnal wajib diisi');
    await cekAkunDetail(db, i.lines.map((l) => l.kodePerkiraan), b.baris.map((x) => x.kodePerkiraan));
    const awalan = (asal.tahun ?? '').slice(0, -6); // tahun = awalan + yymmdd
    const baris = await postJournal(db, { nomorBukti, tanggal: i.tanggal, deskripsi: i.deskripsi.trim(), opr: i.opr,
        sumberTipe: asal.sumber_tipe, sumberId: asal.sumber_id, tahunPrefix: awalan, lines: i.lines,
        noBuktiTransaksi: cekReff(i.noReff), status: b.penyesuaian ? STATUS_PENYESUAIAN : '',
        sumberProses: asal.sumber_proses ?? 'manual' });
    await sinkronKasSumber(db, nomorBukti, asal.sumber_tipe, i.lines);
    return { nomorBukti, baris };
}

/**
 * Tandai jurnal umum JU/ sebagai penyesuaian (atau kembalikan ke jurnal umum biasa): mengubah status semua barisnya, nomor tidak berubah.
 * Untuk jurnal lama (mis. penyusutan bulanan dari desktop) yang ternyata jurnal penyesuaian. Jurnal JP/ selalu penyesuaian.
 */
export async function tandaiPenyesuaian(db: Db, nomorBukti: string, penyesuaian: boolean) {
    if (!/^JU\//.test(nomorBukti)) throw new Error(`${nomorBukti}: hanya jurnal umum JU/ yang bisa ditandai penyesuaian (JP/ sudah penyesuaian)`);
    const b = await bacaJurnalUmum(db, nomorBukti);
    if (!b) throw new Error(`Bukti ${nomorBukti} tidak ditemukan`);
    await db.query(`UPDATE jurnal_umum SET status = $2 WHERE nomor_bukti = $1 AND status IN ('', $3)`, [nomorBukti, penyesuaian ? STATUS_PENYESUAIAN : '', STATUS_PENYESUAIAN]);
}

/**
 * Hapus satu baris bukti JU/, JP/, atau BB/, mis. baris kosong tanpa akun. Bukti harus seimbang setelah baris dihapus,
 * jadi yang bisa dihapus hanya baris bernilai nol atau baris yang memang membuat bukti itu tidak seimbang.
 */
export async function hapusBarisJurnal(db: Db, urutan: number) {
    const r = (await db.query<{ nomor_bukti: string; bernilai: boolean }>(
        'SELECT nomor_bukti, (debit_jurnalumum <> 0 OR kredit_jurnalumum <> 0) AS bernilai FROM jurnal_umum WHERE urutan = $1', [urutan])).rows[0];
    if (!r) throw new Error('Baris jurnal tidak ditemukan');
    const b = await bacaJurnalUmum(db, r.nomor_bukti);
    if (!b) throw new Error(`Bukti ${r.nomor_bukti} tidak ditemukan`);
    if (b.terkunci) throw new Error(`Bukti ${r.nomor_bukti}: ${b.terkunci}`);
    await cekBuktiTerbuka(db, r.nomor_bukti);
    if (r.bernilai) {
        const tolak = await alasanTolakHapus(db, r.nomor_bukti);
        if (tolak) throw new Error(tolak);
        const s = (await db.query<{ selisih: string }>(
            'SELECT COALESCE(SUM(debit_jurnalumum - kredit_jurnalumum), 0) AS selisih FROM jurnal_umum WHERE nomor_bukti = $1 AND urutan <> $2', [r.nomor_bukti, urutan])).rows[0];
        if (Math.abs(Number(s.selisih)) >= 0.01) throw new Error(`Menghapus baris ini membuat bukti ${r.nomor_bukti} tidak seimbang`);
    }
    await db.query('DELETE FROM jurnal_umum WHERE urutan = $1', [urutan]);
    return r.nomor_bukti;
}

/**
 * Hapus semua baris kosong (debit dan kredit nol) ke akun yang tidak ada di COA pada bukti JU/, JP/, dan BB/ dalam rentang tanggal.
 * Baris berisi tidak disentuh. Bukti yang terkunci, mis. sudah direkonsiliasi, dilewati.
 */
export async function hapusSemuaBarisKosong(db: Db, dari: string, sampai: string) {
    const baris = (await db.query<{ urutan: string; nomor_bukti: string }>(
        `SELECT j.urutan, j.nomor_bukti FROM jurnal_umum j LEFT JOIN perkiraan p ON p.kode_perkiraan = j.kode_perkiraan
          WHERE p.id IS NULL AND j.debit_jurnalumum = 0 AND j.kredit_jurnalumum = 0 AND j.tanggal_jurnalumum BETWEEN $1 AND $2
            AND (j.nomor_bukti LIKE 'JU/%' OR j.nomor_bukti LIKE 'JP/%' OR j.nomor_bukti LIKE 'BB/%')`, [dari, sampai])).rows;
    let dihapus = 0, dilewati = 0;
    for (const no of new Set(baris.map((b) => b.nomor_bukti))) {
        const urutan = baris.filter((b) => b.nomor_bukti === no).map((b) => b.urutan);
        if ((await bacaJurnalUmum(db, no))?.terkunci) { dilewati += urutan.length; continue; }
        await cekBuktiTerbuka(db, no);
        dihapus += (await db.query('DELETE FROM jurnal_umum WHERE urutan = ANY($1::bigint[])', [urutan])).rowCount ?? 0;
    }
    return { dihapus, dilewati };
}

/** Hapus bukti JU/, JP/, atau BB/, atau jurnal transaksi yang transaksinya sudah tidak ada (lihat alasanTolakHapus). */
export async function hapusJurnalUmum(db: Db, nomorBukti: string) {
    const b = await bacaJurnalUmum(db, nomorBukti);
    if (!b) throw new Error(`Bukti ${nomorBukti} tidak ditemukan`);
    if (b.terkunci) throw new Error(`Bukti ${nomorBukti}: ${b.terkunci}`);
    const tolak = await alasanTolakHapus(db, nomorBukti);
    if (tolak) throw new Error(tolak);
    await cekBuktiTerbuka(db, nomorBukti);
    await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [nomorBukti]);
}
