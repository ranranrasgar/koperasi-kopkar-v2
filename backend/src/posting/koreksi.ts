import type { Db } from '../db.ts';
import { postJournal, type JournalLine } from './journal.ts';
import { fromUnits, round2, toUnits } from './money.ts';
import { barisJurnalAngsuran } from './pinjaman.ts';

// Koreksi transaksi yang sudah diposting. Tidak ada baris yang dihapus: pembatalan membuat pembalik bertanggal hari pembatalan, sehingga
// saldo dan Buku Besar periode lama tetap utuh, dan setiap koreksi tercatat di transaksi_koreksi.
//
// Awalan bukti pembalik berbeda per sumber karena tiap sumber punya sequence sendiri, sedangkan postJournal mengganti jurnal bernomor sama:
// BTL simpanan, BTLA angsuran, BTLC pencairan, BTLKA angsuran KPR, BTLKC pencairan KPR.

export interface BatalInput {
    noBukti: string;
    tanggal: string; // YYYY-MM-DD, tanggal pembalik
    alasan: string;
    opr: string;
    operatorId?: number;
}

export interface BatalHasil { jenis: JenisKoreksi; noBukti: string }
export type JenisKoreksi = 'simpanan' | 'angsuran' | 'pencairan' | 'kpr_angsuran' | 'kpr_pencairan';

export const MIN_ALASAN = 10;
const SISA_LUNAS = 100;

const yymm = (t: string) => t.slice(2, 4) + t.slice(5, 7);
const nomor = (awalan: string, t: string, urut: number) => `${awalan}-${yymm(t)}-${urut}`;

export function bersihkanAlasan(a: string) {
    const alasan = a.trim().replace(/\s+/g, ' ');
    if (alasan.length < MIN_ALASAN) throw new Error(`Alasan wajib diisi, minimal ${MIN_ALASAN} karakter`);
    if (alasan.length > 255) throw new Error('Alasan maksimal 255 karakter');
    return alasan;
}

export async function cekBelumDikoreksi(db: Pick<Db, 'query'>, jenis: JenisKoreksi, no: string) {
    const ada = (await db.query<{ no_bukti: string }>(
        "SELECT no_bukti FROM transaksi_koreksi WHERE jenis = $1 AND aksi = 'batal' AND (no_bukti = $2 OR no_bukti_pembalik = $2)", [jenis, no])).rows[0];
    if (ada) throw new Error(ada.no_bukti === no ? `Bukti ${no} sudah dibatalkan` : `Bukti ${no} adalah pembalik dari ${ada.no_bukti}; tidak bisa dibatalkan`);
}

/** Balik jurnal asal baris per baris, jadi akun kasnya sama dengan transaksi asal. Bukti tanpa jurnal tidak dibalik. Mengembalikan baris jurnal asal. */
async function balikJurnal(db: Db, asal: string, pembalik: string, tanggal: string, deskripsi: string, opr: string, sumberTipe: string, sumberId: string) {
    const jurnal = (await db.query<{ kode_perkiraan: string; debit_jurnalumum: string; kredit_jurnalumum: string }>(
        'SELECT kode_perkiraan, debit_jurnalumum, kredit_jurnalumum FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [asal])).rows;
    if (jurnal.length > 0) await postJournal(db, {
        nomorBukti: pembalik, tanggal, deskripsi: deskripsi.slice(0, 200), opr, sumberTipe, sumberId, sumberProses: 'sistem_batal',
        lines: jurnal.map((j) => ({ kodePerkiraan: j.kode_perkiraan, debit: j.kredit_jurnalumum, kredit: j.debit_jurnalumum })),
    });
    return jurnal;
}

const catat = (db: Db, jenis: JenisKoreksi, sumberId: string, i: BatalInput, alasan: string, pembalik: string, lama: object, baru: object) => db.query(
    `INSERT INTO transaksi_koreksi (jenis, sumber_id, no_bukti, aksi, alasan, no_bukti_pembalik, opr, operator_id, data_lama, data_baru)
     VALUES ($1, $2, $3, 'batal', $4, $5, $6, $7, $8, $9)`,
    [jenis, sumberId, i.noBukti, alasan, pembalik, i.opr, i.operatorId ?? null, JSON.stringify(lama), JSON.stringify(baru)]);

/** Batalkan satu transaksi simpanan: setoran dibalik menjadi pengambilan dan sebaliknya. Jalankan di dalam transaksi. */
export async function batalSimpanan(db: Db, i: BatalInput): Promise<BatalHasil & { saldoSetelah: string }> {
    const alasan = bersihkanAlasan(i.alasan);
    // Kunci baris anggota supaya saldonya tidak berubah bersamaan, sama dengan setoran dan pengambilan.
    const s = (await db.query(
        `SELECT s.*, a.nama, a.nik FROM simpanan s JOIN anggota a ON a.id = s.anggota_id WHERE s.no_bukti = $1 FOR UPDATE OF s, a`, [i.noBukti])).rows[0];
    if (!s) throw new Error(`Bukti ${i.noBukti} tidak ditemukan`);
    if (i.noBukti.startsWith('SHU/')) throw new Error('Bukti SHU tidak bisa dibatalkan di sini; koreksi lewat menu SHU atau jurnal');
    await cekBelumDikoreksi(db, 'simpanan', i.noBukti);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT p.periode FROM potongan_gaji_anggota g JOIN potongan_gaji p ON p.id = g.potongan_gaji_id
          WHERE $1 IN (g.bukti_pokok, g.bukti_wajib, g.bukti_sukarela) LIMIT 1`, [i.noBukti])).rows[0];
    if (potongan) throw new Error(`Bukti ${i.noBukti} berasal dari Potongan Gaji periode ${potongan.periode}, jadi tidak bisa dibatalkan satu per satu`);

    const setor = toUnits(s.rp_setoran), ambil = toUnits(s.rp_pengambilan);
    if (setor === ambil) throw new Error(`Bukti ${i.noBukti} tidak bernilai`);
    const saldoNow = toUnits((await db.query<{ s: string }>(
        'SELECT COALESCE(SUM(rp_setoran - rp_pengambilan), 0) s FROM simpanan WHERE anggota_id = $1 AND jenis_simpanan_id = $2',
        [s.anggota_id, s.jenis_simpanan_id])).rows[0].s);
    const saldoBaru = saldoNow - setor + ambil;
    if (saldoBaru < 0n) throw new Error(`Saldo tersisa ${fromUnits(saldoNow)} tidak cukup untuk membatalkan setoran ${fromUnits(setor)}`);

    const urut = Number((await db.query("SELECT nextval('seq_simpanan_urut') v")).rows[0].v);
    const noBukti = nomor('BTL', i.tanggal, urut);
    const ket = `Batal ${i.noBukti}: ${alasan}`.slice(0, 100);
    const ins = await db.query<{ id: string }>(
        `INSERT INTO simpanan (urut, no_bukti, jenis_simpanan, kode_agt, tgl_transaksi, jam_transaksi, deskripsi, persen_laba,
            rp_setoran, rp_pengambilan, rp_saldo, opr, anggota_id, jenis_simpanan_id, kas_perkiraan_id, sumber_proses)
         VALUES ($1,$2,$3,$4,$5,LOCALTIME(0),$6,$7,$8,$9,$10,$11,$12,$13,$14,'sistem_batal') RETURNING id`,
        [urut, noBukti, s.jenis_simpanan, s.kode_agt, i.tanggal, ket, s.persen_laba, fromUnits(ambil), fromUnits(setor), fromUnits(saldoBaru),
         i.opr, s.anggota_id, s.jenis_simpanan_id, s.kas_perkiraan_id]);
    const jurnal = await balikJurnal(db, i.noBukti, noBukti, i.tanggal, `${ket} a/n: ${s.nama}/${s.nik}`, i.opr, 'simpanan', ins.rows[0].id);
    await catat(db, 'simpanan', s.id, i, alasan, noBukti,
        { tgl_transaksi: s.tgl_transaksi, kode_agt: s.kode_agt, jenis_simpanan: s.jenis_simpanan, rp_setoran: s.rp_setoran, rp_pengambilan: s.rp_pengambilan, deskripsi: s.deskripsi, opr: s.opr, jurnal },
        { no_bukti: noBukti, tanggal: i.tanggal, berjurnal: jurnal.length > 0, saldo_setelah: fromUnits(saldoBaru) });
    return { jenis: 'simpanan', noBukti, saldoSetelah: fromUnits(saldoBaru) };
}

/**
 * Batalkan angsuran pinjaman tunai, hanya angsuran terakhir, supaya urutan cicilan tetap utuh. Baris asal dan pembaliknya bernilai minus sama-sama
 * diberi angsuran_ke 0: keduanya tetap terlihat di buku pinjaman dan saling menghapus, tetapi tidak lagi dihitung sebagai angsuran ke sekian di layar
 * mana pun. Jadwal tagih dan penghitung cicilan kembali, jadi angsuran itu bisa dibayar lagi. Jalankan di dalam transaksi.
 */
async function batalAngsuran(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const r = (await db.query(`SELECT r.*, p.jml_cicilan, p.lama_angsuran, p.tgl_akhir_bayar, p.no_pinjaman AS nomor_pinjaman, a.nama, a.nik
        FROM pinjaman_tunai_rincian r JOIN pinjaman_tunai p ON p.id = r.pinjaman_tunai_id JOIN anggota a ON a.id = p.anggota_id
        WHERE r.no_bukti = $1 FOR UPDATE OF r, p`, [i.noBukti])).rows;
    if (r.length !== 1) throw new Error(`Bukti ${i.noBukti} tercatat di ${r.length} baris; koreksi lewat jurnal`);
    const b = r[0];
    await cekBelumDikoreksi(db, 'angsuran', i.noBukti);
    const ke: number = b.angsuran_ke;
    if (ke <= 0) throw new Error(`Bukti ${i.noBukti} bukan angsuran`);
    if (ke !== b.jml_cicilan) throw new Error(`Hanya angsuran terakhir yang bisa dibatalkan: pinjaman ${b.nomor_pinjaman} sudah sampai angsuran ke-${b.jml_cicilan}, bukti ini ke-${ke}`);
    await cekTidakDitutup(db, b.pinjaman_tunai_id);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id WHERE x.no_bukti = $1 LIMIT 1`, [i.noBukti])).rows[0];
    if (potongan) throw new Error(`Bukti ${i.noBukti} berasal dari Potongan Gaji periode ${potongan.periode}, jadi tidak bisa dibatalkan satu per satu`);

    const sisa = (await db.query<{ p: string; b: string }>(
        `SELECT COALESCE(SUM(kredit_pokok - debit_pokok),0) p, COALESCE(SUM(kredit_bunga - debit_bunga),0) b FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1`,
        [b.pinjaman_tunai_id])).rows[0];
    const urut = Number((await db.query("SELECT nextval('seq_pinjaman_rincian_urut') v")).rows[0].v);
    const noBukti = nomor('BTLA', i.tanggal, urut);
    const ket = `Batal ${i.noBukti}: ${alasan}`.slice(0, 100);
    await db.query(
        `INSERT INTO pinjaman_tunai_rincian (no_bukti, urut, no_pinjaman, deskripsi, debit_pokok, saldo_pokok, debit_bunga, saldo_bunga,
            rp_adm, rp_provisi, angsuran_ke, tanggal_angsuran, kas_perkiraan_id, pinjaman_tunai_id, sumber_proses)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$13,'sistem_batal')`,
        [noBukti, urut, b.nomor_pinjaman, ket, fromUnits(-toUnits(b.debit_pokok)), fromUnits(toUnits(sisa.p) + toUnits(b.debit_pokok)),
         fromUnits(-toUnits(b.debit_bunga)), fromUnits(toUnits(sisa.b) + toUnits(b.debit_bunga)),
         fromUnits(-toUnits(b.rp_adm)), fromUnits(-toUnits(b.rp_provisi)), i.tanggal, b.kas_perkiraan_id, b.pinjaman_tunai_id]);
    await db.query("UPDATE pinjaman_tunai_rincian SET angsuran_ke = 0, deskripsi = $2 WHERE id = $1", [b.id, `DIBATALKAN: ${b.deskripsi}`.slice(0, 100)]);
    await db.query(
        `UPDATE pinjaman_tunai_rincian_tagih SET no_bukti = '', tgl_bayar = NULL, bayar_pokok = 0, bayar_bunga = 0 WHERE pinjaman_tunai_id = $1 AND angsuran_ke = $2`,
        [b.pinjaman_tunai_id, ke]);
    await db.query(
        `UPDATE pinjaman_tunai SET jml_cicilan = $2, sisa_cicilan = lama_angsuran - $2,
            tgl_akhir_bayar = (SELECT MAX(x.tanggal_angsuran) FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = $1 AND x.angsuran_ke > 0) WHERE id = $1`,
        [b.pinjaman_tunai_id, ke - 1]);
    const jurnal = await balikJurnal(db, i.noBukti, noBukti, i.tanggal, `${ket} a/n: ${b.nama}/${b.nik}`, i.opr, 'pinjaman_tunai_rincian', b.pinjaman_tunai_id);
    await catat(db, 'angsuran', b.id, i, alasan, noBukti,
        { no_pinjaman: b.nomor_pinjaman, angsuran_ke: ke, tanggal: b.tanggal_angsuran, debit_pokok: b.debit_pokok, debit_bunga: b.debit_bunga, rp_adm: b.rp_adm, rp_provisi: b.rp_provisi, deskripsi: b.deskripsi, tgl_akhir_bayar: b.tgl_akhir_bayar, jurnal },
        { no_bukti: noBukti, tanggal: i.tanggal, berjurnal: jurnal.length > 0, jml_cicilan: ke - 1 });
    return { jenis: 'angsuran', noBukti };
}

export async function cekTidakDitutup(db: Pick<Db, 'query'>, pinjamanId: string) {
    const t = (await db.query('SELECT 1 FROM pinjaman_penutupan WHERE pinjaman_tunai_id = $1 AND dibatalkan_pada IS NULL', [pinjamanId])).rowCount;
    if (t) throw new Error('Pinjaman ini sedang ditutup tanpa jurnal; batalkan penutupannya dulu');
}

/**
 * Batalkan pencairan pinjaman tunai yang belum punya angsuran. Baris pinjaman tetap ada: pembalik di buku pinjaman membuat sisanya nol, dan penghitung
 * cicilan penuh membuat semua layar (Kredit Macet, Generate Potongan, aplikasi anggota) menganggapnya selesai, sama dengan penutupan pinjaman. Jalankan di dalam transaksi.
 */
async function batalPencairan(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const p = (await db.query(`SELECT p.*, a.nama, a.nik FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id WHERE p.no_pinjaman = $1 FOR UPDATE OF p`, [i.noBukti])).rows[0];
    await cekBelumDikoreksi(db, 'pencairan', i.noBukti);
    const angsuran = (await db.query(`SELECT 1 FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND angsuran_ke > 0 LIMIT 1`, [p.id])).rowCount;
    if (p.jml_cicilan > 0 || angsuran) throw new Error(`Pinjaman ${i.noBukti} sudah punya angsuran; batalkan semua angsurannya dulu`);
    await cekTidakDitutup(db, p.id);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id
          WHERE x.pinjaman_id = $1 AND x.jenis <> 'kpr' AND g.status <> 'diposting' LIMIT 1`, [p.id])).rows[0];
    if (potongan) throw new Error(`Pinjaman ${i.noBukti} ada di Potongan Gaji periode ${potongan.periode} yang belum selesai; generate ulang atau selesaikan periode itu dulu`);
    const titipan = (await db.query(`SELECT 1 FROM pinjaman_tunai_titipan WHERE pinjaman_tunai_id = $1 AND status <> 'POSTING' LIMIT 1`, [p.id])).rowCount;
    if (titipan) throw new Error(`Pinjaman ${i.noBukti} masih punya titipan angsuran; selesaikan titipannya dulu`);

    const sisa = (await db.query<{ p: string; b: string }>(
        `SELECT COALESCE(SUM(kredit_pokok),0) p, COALESCE(SUM(kredit_bunga),0) b FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1`, [p.id])).rows[0];
    const urut = Number((await db.query("SELECT nextval('seq_pinjaman_rincian_urut') v")).rows[0].v);
    const noBukti = nomor('BTLC', i.tanggal, urut);
    const ket = `Batal ${i.noBukti}: ${alasan}`.slice(0, 100);
    await db.query(
        `INSERT INTO pinjaman_tunai_rincian (no_bukti, urut, no_pinjaman, deskripsi, kredit_pokok, saldo_pokok, kredit_bunga, saldo_bunga,
            angsuran_ke, tanggal_angsuran, pinjaman_tunai_id, sumber_proses)
         VALUES ($1,$2,$3,$4,$5,0,$6,0,0,$7,$8,'sistem_batal')`,
        [noBukti, urut, i.noBukti, ket, fromUnits(-toUnits(sisa.p)), fromUnits(-toUnits(sisa.b)), i.tanggal, p.id]);
    await db.query('UPDATE pinjaman_tunai SET jml_cicilan = lama_angsuran, sisa_cicilan = 0 WHERE id = $1', [p.id]);
    const jurnal = await balikJurnal(db, i.noBukti, noBukti, i.tanggal, `${ket} a/n: ${p.nama}/${p.nik}`, i.opr, 'pinjaman_tunai', p.id);
    await catat(db, 'pencairan', p.id, i, alasan, noBukti,
        { tgl_pinjaman: p.tgl_pinjaman, kode_agt: p.kode_agt, kode_kredit: p.kode_kredit, rp_pinjaman_pokok: p.rp_pinjaman_pokok, lama_angsuran: p.lama_angsuran, jurnal },
        { no_bukti: noBukti, tanggal: i.tanggal, berjurnal: jurnal.length > 0 });
    return { jenis: 'pencairan', noBukti };
}

/** Batalkan angsuran KPR terakhir, dengan pola yang sama dengan batalAngsuran. Jalankan di dalam transaksi. */
async function batalAngsuranKpr(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const r = (await db.query(`SELECT r.*, k.jml_cicilan, k.tgl_akhir_bayar, k.no_pinjaman AS nomor_kpr, a.nama
        FROM kpr_rincian r JOIN kpr k ON k.id = r.kpr_id JOIN anggota a ON a.id = k.anggota_id WHERE r.no_bukti = $1 FOR UPDATE OF r, k`, [i.noBukti])).rows;
    if (r.length !== 1) throw new Error(`Bukti ${i.noBukti} tercatat di ${r.length} baris; koreksi lewat jurnal`);
    const b = r[0];
    await cekBelumDikoreksi(db, 'kpr_angsuran', i.noBukti);
    const ke: number = b.angsuran_ke;
    if (ke <= 0) throw new Error(`Bukti ${i.noBukti} bukan angsuran`);
    if (ke !== b.jml_cicilan) throw new Error(`Hanya angsuran terakhir yang bisa dibatalkan: KPR ${b.nomor_kpr} sudah sampai angsuran ke-${b.jml_cicilan}, bukti ini ke-${ke}`);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id WHERE x.no_bukti = $1 LIMIT 1`, [i.noBukti])).rows[0];
    if (potongan) throw new Error(`Bukti ${i.noBukti} berasal dari Potongan Gaji periode ${potongan.periode}, jadi tidak bisa dibatalkan satu per satu`);

    const sisa = (await db.query<{ s: string }>('SELECT COALESCE(SUM(kredit_pokok - debit_pokok), 0) s FROM kpr_rincian WHERE kpr_id = $1', [b.kpr_id])).rows[0].s;
    const urut = Number((await db.query("SELECT nextval('seq_kpr_rincian_urut') v")).rows[0].v);
    const noBukti = nomor('BTLKA', i.tanggal, urut);
    const ket = `Batal ${i.noBukti}: ${alasan}`.slice(0, 100);
    await db.query(
        `INSERT INTO kpr_rincian (no_bukti, urut, no_pinjaman, deskripsi, debit_pokok, saldo_pokok, angsuran_ke, tanggal_angsuran, kas_perkiraan_id, kpr_id, sumber_proses)
         VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,$9,'sistem_batal')`,
        [noBukti, urut, b.nomor_kpr, ket, fromUnits(-toUnits(b.debit_pokok)), fromUnits(toUnits(sisa) + toUnits(b.debit_pokok)), i.tanggal, b.kas_perkiraan_id, b.kpr_id]);
    await db.query("UPDATE kpr_rincian SET angsuran_ke = 0, deskripsi = $2 WHERE id = $1", [b.id, `DIBATALKAN: ${b.deskripsi}`.slice(0, 100)]);
    await db.query(
        `UPDATE kpr SET jml_cicilan = $2, tgl_akhir_bayar = (SELECT MAX(x.tanggal_angsuran) FROM kpr_rincian x WHERE x.kpr_id = $1 AND x.angsuran_ke > 0) WHERE id = $1`,
        [b.kpr_id, ke - 1]);
    const jurnal = await balikJurnal(db, i.noBukti, noBukti, i.tanggal, `${ket} a/n: ${b.nama}`, i.opr, 'kpr_rincian', b.kpr_id);
    await catat(db, 'kpr_angsuran', b.id, i, alasan, noBukti,
        { no_pinjaman: b.nomor_kpr, angsuran_ke: ke, tanggal: b.tanggal_angsuran, debit_pokok: b.debit_pokok, deskripsi: b.deskripsi, tgl_akhir_bayar: b.tgl_akhir_bayar, jurnal },
        { no_bukti: noBukti, tanggal: i.tanggal, berjurnal: jurnal.length > 0, jml_cicilan: ke - 1 });
    return { jenis: 'kpr_angsuran', noBukti };
}

/** Batalkan pencairan KPR yang belum punya angsuran. Pencairan KPR tidak berjurnal, jadi hanya buku KPR yang dibalik. Jalankan di dalam transaksi. */
async function batalPencairanKpr(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const k = (await db.query('SELECT * FROM kpr WHERE no_pinjaman = $1 FOR UPDATE', [i.noBukti])).rows[0];
    await cekBelumDikoreksi(db, 'kpr_pencairan', i.noBukti);
    const angsuran = (await db.query('SELECT 1 FROM kpr_rincian WHERE kpr_id = $1 AND angsuran_ke > 0 LIMIT 1', [k.id])).rowCount;
    if (k.jml_cicilan > 0 || angsuran) throw new Error(`KPR ${i.noBukti} sudah punya angsuran; batalkan semua angsurannya dulu`);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id
          WHERE x.pinjaman_id = $1 AND x.jenis = 'kpr' AND g.status <> 'diposting' LIMIT 1`, [k.id])).rows[0];
    if (potongan) throw new Error(`KPR ${i.noBukti} ada di Potongan Gaji periode ${potongan.periode} yang belum selesai; generate ulang atau selesaikan periode itu dulu`);

    const sisa = (await db.query<{ s: string }>('SELECT COALESCE(SUM(kredit_pokok), 0) s FROM kpr_rincian WHERE kpr_id = $1', [k.id])).rows[0].s;
    const urut = Number((await db.query("SELECT nextval('seq_kpr_rincian_urut') v")).rows[0].v);
    const noBukti = nomor('BTLKC', i.tanggal, urut);
    await db.query(
        `INSERT INTO kpr_rincian (no_bukti, urut, no_pinjaman, deskripsi, kredit_pokok, saldo_pokok, angsuran_ke, tanggal_angsuran, kpr_id, sumber_proses)
         VALUES ($1,$2,$3,$4,$5,0,0,$6,$7,'sistem_batal')`,
        [noBukti, urut, i.noBukti, `Batal ${i.noBukti}: ${alasan}`.slice(0, 100), fromUnits(-toUnits(sisa)), i.tanggal, k.id]);
    await catat(db, 'kpr_pencairan', k.id, i, alasan, noBukti,
        { tgl_pinjaman: k.tgl_pinjaman, kode_agt: k.kode_agt, kode_kredit: k.kode_kredit, rp_pinjaman_pokok: k.rp_pinjaman_pokok, lama_angsuran: k.lama_angsuran },
        { no_bukti: noBukti, tanggal: i.tanggal });
    return { jenis: 'kpr_pencairan', noBukti };
}

/** Sumber satu nomor bukti. Nomor yang dipakai lebih dari satu sumber ditolak, supaya koreksi tidak mengenai transaksi yang salah. */
export async function sumberBukti(db: Pick<Db, 'query'>, no: string): Promise<JenisKoreksi> {
    const ada = (await db.query<{ jenis: JenisKoreksi }>(
        `SELECT 'simpanan' jenis FROM simpanan WHERE no_bukti = $1
         UNION ALL SELECT 'angsuran' FROM pinjaman_tunai_rincian WHERE no_bukti = $1 AND no_bukti <> no_pinjaman
         UNION ALL SELECT 'pencairan' FROM pinjaman_tunai WHERE no_pinjaman = $1
         UNION ALL SELECT 'kpr_angsuran' FROM kpr_rincian WHERE no_bukti = $1
         UNION ALL SELECT 'kpr_pencairan' FROM kpr WHERE no_pinjaman = $1`, [no])).rows;
    const jenis = [...new Set(ada.map((x) => x.jenis))];
    if (jenis.length === 0) throw new Error(`Bukti ${no} tidak ditemukan`);
    if (jenis.length > 1) throw new Error(`Nomor ${no} dipakai di lebih dari satu sumber (${jenis.join(', ')}); koreksi lewat jurnal`);
    return jenis[0];
}

/** Batalkan satu bukti: sumbernya dicari dari nomor bukti, lalu diproses dengan aturan sumber itu. */
export async function batalBukti(db: Db, i: BatalInput): Promise<BatalHasil> {
    const proses = { simpanan: batalSimpanan, angsuran: batalAngsuran, pencairan: batalPencairan, kpr_angsuran: batalAngsuranKpr, kpr_pencairan: batalPencairanKpr };
    return proses[await sumberBukti(db, i.noBukti)](db, i);
}

/**
 * Batalkan satu pinjaman tunai seluruhnya (mis. salah input, atau anggota membatalkan dan mengembalikan uangnya): semua angsuran dibatalkan dari yang
 * terakhir, lalu pencairannya, masing-masing dengan batalAngsuran/batalPencairan dan alasan yang sama. Satu transaksi: bila satu langkah ditolak
 * (mis. angsuran dari Potongan Gaji), tidak ada yang tersimpan. Jalankan di dalam transaksi.
 */
export async function batalPinjaman(db: Db, i: BatalInput): Promise<{ angsuran: string[]; pencairan: string }> {
    bersihkanAlasan(i.alasan);
    const p = (await db.query<{ id: string }>('SELECT id FROM pinjaman_tunai WHERE no_pinjaman = $1 FOR UPDATE', [i.noBukti])).rows[0];
    if (!p) throw new Error(`Pinjaman ${i.noBukti} tidak ditemukan`);
    // Dicek di depan: pencairan yang sudah dibatalkan atau pinjaman yang ditutup memakai penghitung cicilan penuh, jadi bukan angsuran yang perlu dibalik.
    await cekBelumDikoreksi(db, 'pencairan', i.noBukti);
    await cekTidakDitutup(db, p.id);
    const angsuran: string[] = [];
    for (;;) {
        const n = (await db.query<{ jml_cicilan: number }>('SELECT jml_cicilan FROM pinjaman_tunai WHERE id = $1', [p.id])).rows[0].jml_cicilan;
        if (n <= 0) break;
        const b = (await db.query<{ no_bukti: string }>(
            "SELECT no_bukti FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND angsuran_ke = $2 AND COALESCE(no_bukti, '') <> ''", [p.id, n])).rows;
        if (b.length !== 1) throw new Error(`Angsuran ke-${n} pinjaman ${i.noBukti} tidak tercatat sebagai satu bukti di buku pinjaman; batalkan lewat jurnal`);
        angsuran.push((await batalAngsuran(db, { ...i, noBukti: b[0].no_bukti })).noBukti);
    }
    const c = await batalPencairan(db, i);
    return { angsuran, pencairan: c.noBukti };
}

// ---------- hapus permanen (tahun buku berjalan, arsip ke transaksi_koreksi) ----------

export async function tahunTutupBukuTerakhir(db: Pick<Db, 'query'>): Promise<number> {
    const r = await db.query<{ y: number | null }>(
        `SELECT GREATEST(
            COALESCE((SELECT MAX(tahun)::int FROM shu_tahun), 0),
            COALESCE((SELECT MAX(EXTRACT(YEAR FROM tgl_tutup_buku))::int FROM temp_shu_backup WHERE tgl_tutup_buku IS NOT NULL), 0)
        ) AS y`,
    );
    return Number(r.rows[0]?.y ?? 0);
}

async function wajibTahunTerbuka(db: Pick<Db, 'query'>, tanggalAsal: string, noBukti: string) {
    const tutup = await tahunTutupBukuTerakhir(db);
    const tahun = Number(String(tanggalAsal).slice(0, 4));
    if (tutup > 0 && tahun <= tutup) {
        throw new Error(`Bukti ${noBukti} (${String(tanggalAsal).slice(0, 10)}) berada di tahun buku yang sudah tutup buku (${tutup}), tidak boleh dihapus permanen. Gunakan pembatalan jurnal pembalik.`);
    }
}

const catatHapus = (db: Db, jenis: JenisKoreksi, sumberId: string, i: BatalInput, alasan: string, lama: object) => db.query(
    `INSERT INTO transaksi_koreksi (jenis, sumber_id, no_bukti, aksi, alasan, no_bukti_pembalik, opr, operator_id, data_lama, data_baru)
     VALUES ($1, $2, $3, 'hapus', $4, NULL, $5, $6, $7, $8)`,
    [jenis, sumberId, i.noBukti, alasan, i.opr, i.operatorId ?? null, JSON.stringify(lama), JSON.stringify({ dihapus: true })],
);

async function hapusSimpananPermanen(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const s = (await db.query(
        'SELECT s.*, a.nama, a.nik FROM simpanan s JOIN anggota a ON a.id = s.anggota_id WHERE s.no_bukti = $1 FOR UPDATE OF s, a', [i.noBukti])).rows[0];
    if (!s) throw new Error(`Bukti ${i.noBukti} tidak ditemukan`);
    if (i.noBukti.startsWith('SHU/')) throw new Error('Bukti SHU tidak bisa dihapus di sini');
    await cekBelumDikoreksi(db, 'simpanan', i.noBukti);
    await wajibTahunTerbuka(db, s.tgl_transaksi, i.noBukti);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT p.periode FROM potongan_gaji_anggota g JOIN potongan_gaji p ON p.id = g.potongan_gaji_id
          WHERE $1 IN (g.bukti_pokok, g.bukti_wajib, g.bukti_sukarela) LIMIT 1`, [i.noBukti])).rows[0];
    if (potongan) throw new Error(`Bukti ${i.noBukti} berasal dari Potongan Gaji periode ${potongan.periode}, jadi tidak bisa dihapus`);

    const setor = toUnits(s.rp_setoran), ambil = toUnits(s.rp_pengambilan);
    const saldoNow = toUnits((await db.query<{ s: string }>(
        'SELECT COALESCE(SUM(rp_setoran - rp_pengambilan), 0) s FROM simpanan WHERE anggota_id = $1 AND jenis_simpanan_id = $2',
        [s.anggota_id, s.jenis_simpanan_id])).rows[0].s);
    if (saldoNow - setor + ambil < 0n) throw new Error(`Saldo tersisa ${fromUnits(saldoNow)} tidak cukup untuk menghapus setoran ${fromUnits(setor)}`);

    const jurnal = (await db.query('SELECT * FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [i.noBukti])).rows;
    await catatHapus(db, 'simpanan', s.id, i, alasan, { ...s, jurnal });
    await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [i.noBukti]);
    await db.query('DELETE FROM simpanan WHERE id = $1', [s.id]);
    return { jenis: 'simpanan', noBukti: i.noBukti };
}

async function hapusAngsuranPermanen(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const r = (await db.query(`SELECT r.*, p.jml_cicilan, p.lama_angsuran, p.tgl_akhir_bayar, p.no_pinjaman AS nomor_pinjaman
        FROM pinjaman_tunai_rincian r JOIN pinjaman_tunai p ON p.id = r.pinjaman_tunai_id
        WHERE r.no_bukti = $1 FOR UPDATE OF r, p`, [i.noBukti])).rows;
    if (r.length !== 1) throw new Error(`Bukti ${i.noBukti} tercatat di ${r.length} baris; koreksi lewat jurnal`);
    const b = r[0];
    await cekBelumDikoreksi(db, 'angsuran', i.noBukti);
    const ke: number = b.angsuran_ke;
    if (ke <= 0) throw new Error(`Bukti ${i.noBukti} bukan angsuran`);
    if (ke !== b.jml_cicilan) throw new Error(`Hanya angsuran terakhir yang bisa dihapus: pinjaman ${b.nomor_pinjaman} sudah sampai angsuran ke-${b.jml_cicilan}, bukti ini ke-${ke}`);
    await cekTidakDitutup(db, b.pinjaman_tunai_id);
    await wajibTahunTerbuka(db, b.tanggal_angsuran, i.noBukti);
    const potongan = (await db.query<{ periode: string }>(
        'SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id WHERE x.no_bukti = $1 LIMIT 1', [i.noBukti])).rows[0];
    if (potongan) throw new Error(`Bukti ${i.noBukti} berasal dari Potongan Gaji periode ${potongan.periode}, jadi tidak bisa dihapus`);

    const jurnal = (await db.query('SELECT * FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [i.noBukti])).rows;
    await catatHapus(db, 'angsuran', b.id, i, alasan, { ...b, jurnal });
    await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [i.noBukti]);
    await db.query('DELETE FROM pinjaman_tunai_rincian WHERE id = $1', [b.id]);
    await db.query(
        `UPDATE pinjaman_tunai_rincian_tagih SET no_bukti = '', tgl_bayar = NULL, bayar_pokok = 0, bayar_bunga = 0 WHERE pinjaman_tunai_id = $1 AND angsuran_ke = $2`,
        [b.pinjaman_tunai_id, ke]);
    await db.query(
        `UPDATE pinjaman_tunai SET jml_cicilan = $2, sisa_cicilan = lama_angsuran - $2,
            tgl_akhir_bayar = (SELECT MAX(x.tanggal_angsuran) FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = $1 AND x.angsuran_ke > 0) WHERE id = $1`,
        [b.pinjaman_tunai_id, ke - 1]);
    return { jenis: 'angsuran', noBukti: i.noBukti };
}

async function hapusPencairanPermanen(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const p = (await db.query('SELECT * FROM pinjaman_tunai WHERE no_pinjaman = $1 FOR UPDATE', [i.noBukti])).rows[0];
    if (!p) throw new Error(`Pinjaman ${i.noBukti} tidak ditemukan`);
    await cekBelumDikoreksi(db, 'pencairan', i.noBukti);
    await wajibTahunTerbuka(db, p.tgl_pinjaman, i.noBukti);
    const angsuran = (await db.query('SELECT 1 FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND angsuran_ke > 0 LIMIT 1', [p.id])).rowCount;
    if (p.jml_cicilan > 0 || angsuran) throw new Error(`Pinjaman ${i.noBukti} sudah punya angsuran; hapus semua angsurannya dulu`);
    await cekTidakDitutup(db, p.id);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id
          WHERE x.pinjaman_id = $1 AND x.jenis <> 'kpr' AND g.status <> 'diposting' LIMIT 1`, [p.id])).rows[0];
    if (potongan) throw new Error(`Pinjaman ${i.noBukti} ada di Potongan Gaji periode ${potongan.periode} yang belum selesai`);
    const titipan = (await db.query("SELECT 1 FROM pinjaman_tunai_titipan WHERE pinjaman_tunai_id = $1 AND status <> 'POSTING' LIMIT 1", [p.id])).rowCount;
    if (titipan) throw new Error(`Pinjaman ${i.noBukti} masih punya titipan angsuran`);

    const rincian = (await db.query('SELECT * FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1', [p.id])).rows;
    const jurnal = (await db.query('SELECT * FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [i.noBukti])).rows;
    await catatHapus(db, 'pencairan', p.id, i, alasan, { ...p, rincian, jurnal });
    await db.query("UPDATE pinjaman_agunan SET pinjaman_tunai_id = NULL, tahap = 'siap_cair', diubah_pada = now() WHERE pinjaman_tunai_id = $1", [p.id]);
    await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [i.noBukti]);
    await db.query('DELETE FROM pinjaman_tunai_rincian_tagih WHERE pinjaman_tunai_id = $1', [p.id]);
    await db.query('DELETE FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1', [p.id]);
    await db.query('DELETE FROM pinjaman_tunai WHERE id = $1', [p.id]);
    return { jenis: 'pencairan', noBukti: i.noBukti };
}

async function hapusAngsuranKprPermanen(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const r = (await db.query(`SELECT r.*, k.jml_cicilan, k.no_pinjaman AS nomor_kpr
        FROM kpr_rincian r JOIN kpr k ON k.id = r.kpr_id WHERE r.no_bukti = $1 FOR UPDATE OF r, k`, [i.noBukti])).rows;
    if (r.length !== 1) throw new Error(`Bukti ${i.noBukti} tercatat di ${r.length} baris; koreksi lewat jurnal`);
    const b = r[0];
    await cekBelumDikoreksi(db, 'kpr_angsuran', i.noBukti);
    const ke: number = b.angsuran_ke;
    if (ke <= 0) throw new Error(`Bukti ${i.noBukti} bukan angsuran`);
    if (ke !== b.jml_cicilan) throw new Error(`Hanya angsuran terakhir yang bisa dihapus: KPR ${b.nomor_kpr} sudah sampai angsuran ke-${b.jml_cicilan}, bukti ini ke-${ke}`);
    await wajibTahunTerbuka(db, b.tanggal_angsuran, i.noBukti);
    const potongan = (await db.query<{ periode: string }>(
        'SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id WHERE x.no_bukti = $1 LIMIT 1', [i.noBukti])).rows[0];
    if (potongan) throw new Error(`Bukti ${i.noBukti} berasal dari Potongan Gaji periode ${potongan.periode}`);

    const jurnal = (await db.query('SELECT * FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [i.noBukti])).rows;
    await catatHapus(db, 'kpr_angsuran', b.id, i, alasan, { ...b, jurnal });
    await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [i.noBukti]);
    await db.query('DELETE FROM kpr_rincian WHERE id = $1', [b.id]);
    await db.query(
        `UPDATE kpr SET jml_cicilan = $2, tgl_akhir_bayar = (SELECT MAX(x.tanggal_angsuran) FROM kpr_rincian x WHERE x.kpr_id = $1 AND x.angsuran_ke > 0) WHERE id = $1`,
        [b.kpr_id, ke - 1]);
    return { jenis: 'kpr_angsuran', noBukti: i.noBukti };
}

async function hapusPencairanKprPermanen(db: Db, i: BatalInput): Promise<BatalHasil> {
    const alasan = bersihkanAlasan(i.alasan);
    const k = (await db.query('SELECT * FROM kpr WHERE no_pinjaman = $1 FOR UPDATE', [i.noBukti])).rows[0];
    if (!k) throw new Error(`KPR ${i.noBukti} tidak ditemukan`);
    await cekBelumDikoreksi(db, 'kpr_pencairan', i.noBukti);
    await wajibTahunTerbuka(db, k.tgl_pinjaman, i.noBukti);
    const angsuran = (await db.query('SELECT 1 FROM kpr_rincian WHERE kpr_id = $1 AND angsuran_ke > 0 LIMIT 1', [k.id])).rowCount;
    if (k.jml_cicilan > 0 || angsuran) throw new Error(`KPR ${i.noBukti} sudah punya angsuran; hapus semua angsurannya dulu`);
    const potongan = (await db.query<{ periode: string }>(
        `SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id
          WHERE x.pinjaman_id = $1 AND x.jenis = 'kpr' AND g.status <> 'diposting' LIMIT 1`, [k.id])).rows[0];
    if (potongan) throw new Error(`KPR ${i.noBukti} ada di Potongan Gaji periode ${potongan.periode} yang belum selesai`);

    const rincian = (await db.query('SELECT * FROM kpr_rincian WHERE kpr_id = $1', [k.id])).rows;
    await catatHapus(db, 'kpr_pencairan', k.id, i, alasan, { ...k, rincian });
    await db.query('DELETE FROM kpr_rincian WHERE kpr_id = $1', [k.id]);
    await db.query('DELETE FROM kpr WHERE id = $1', [k.id]);
    return { jenis: 'kpr_pencairan', noBukti: i.noBukti };
}

/** Hapus permanen satu bukti pada tahun buku berjalan (menyimpan snapshot lengkap ke transaksi_koreksi). */
export async function hapusPermanenBukti(db: Db, i: BatalInput): Promise<BatalHasil> {
    const proses = {
        simpanan: hapusSimpananPermanen,
        angsuran: hapusAngsuranPermanen,
        pencairan: hapusPencairanPermanen,
        kpr_angsuran: hapusAngsuranKprPermanen,
        kpr_pencairan: hapusPencairanKprPermanen,
    };
    return proses[await sumberBukti(db, i.noBukti)](db, i);
}

/** Hapus permanen satu pinjaman tunai beserta seluruh angsurannya pada tahun buku berjalan. */
export async function hapusPermanenPinjaman(db: Db, i: BatalInput): Promise<{ angsuran: string[]; pencairan: string }> {
    bersihkanAlasan(i.alasan);
    const p = (await db.query<{ id: string; tgl_pinjaman: string }>('SELECT id, tgl_pinjaman::text FROM pinjaman_tunai WHERE no_pinjaman = $1 FOR UPDATE', [i.noBukti])).rows[0];
    if (!p) throw new Error(`Pinjaman ${i.noBukti} tidak ditemukan`);
    await cekBelumDikoreksi(db, 'pencairan', i.noBukti);
    await cekTidakDitutup(db, p.id);
    await wajibTahunTerbuka(db, p.tgl_pinjaman, i.noBukti);
    const angsuran: string[] = [];
    for (;;) {
        const n = (await db.query<{ jml_cicilan: number }>('SELECT jml_cicilan FROM pinjaman_tunai WHERE id = $1', [p.id])).rows[0].jml_cicilan;
        if (n <= 0) break;
        const b = (await db.query<{ no_bukti: string }>(
            "SELECT no_bukti FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND angsuran_ke = $2 AND COALESCE(no_bukti, '') <> ''", [p.id, n])).rows;
        if (b.length !== 1) throw new Error(`Angsuran ke-${n} pinjaman ${i.noBukti} tidak tercatat sebagai satu bukti di buku pinjaman`);
        angsuran.push((await hapusAngsuranPermanen(db, { ...i, noBukti: b[0].no_bukti })).noBukti);
    }
    const c = await hapusPencairanPermanen(db, i);
    return { angsuran, pencairan: c.noBukti };
}

/**
 * Bersihkan permanen pasangan transaksi yang SUDAH dibatalkan sebelumnya (bukti asal + bukti pembalik BTL/BTLA/BTLC)
 * pada tahun buku berjalan. Menghapus kedua sisi dari jurnal_umum dan tabel transaksi agar saldo bulanan bersih.
 */
export async function hapusPasanganBatal(db: Db, idKoreksi: number, opr: string, operatorId?: number) {
    const k = (await db.query<{
        id: number; jenis: JenisKoreksi; sumber_id: string | null; no_bukti: string; no_bukti_pembalik: string | null;
        alasan: string; data_lama: Record<string, unknown>;
    }>(
        "SELECT id, jenis, sumber_id::text, no_bukti, no_bukti_pembalik, alasan, data_lama FROM transaksi_koreksi WHERE id = $1 AND aksi = 'batal' FOR UPDATE",
        [idKoreksi],
    )).rows[0];
    if (!k) throw new Error('Riwayat pembatalan tidak ditemukan atau sudah dibersihkan');

    const tglAsal = String(
        k.data_lama?.tgl_transaksi ?? k.data_lama?.tanggal ?? k.data_lama?.tgl_pinjaman ?? '',
    ).slice(0, 10);
    if (!tglAsal) throw new Error('Tanggal asal transaksi tidak tercatat di riwayat koreksi');
    await wajibTahunTerbuka(db, tglAsal, k.no_bukti);

    const buktiList = [k.no_bukti, k.no_bukti_pembalik].filter((x): x is string => Boolean(x));

    if (k.jenis === 'simpanan') {
        await db.query('DELETE FROM simpanan WHERE no_bukti = ANY($1::text[])', [buktiList]);
    } else if (k.jenis === 'angsuran') {
        await db.query('DELETE FROM pinjaman_tunai_rincian WHERE no_bukti = ANY($1::text[])', [buktiList]);
    } else if (k.jenis === 'pencairan') {
        const p = (await db.query<{ id: string }>('SELECT id FROM pinjaman_tunai WHERE no_pinjaman = $1 FOR UPDATE', [k.no_bukti])).rows[0];
        if (p) {
            const adaAngs = (await db.query("SELECT 1 FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1 AND no_bukti <> ALL($2::text[]) LIMIT 1", [p.id, buktiList])).rowCount;
            if (adaAngs) throw new Error(`Pinjaman ${k.no_bukti} masih memiliki baris angsuran/pembatalan angsuran; bersihkan angsurannya dulu dari Riwayat koreksi.`);
            await db.query("UPDATE pinjaman_agunan SET pinjaman_tunai_id = NULL, tahap = 'siap_cair', diubah_pada = now() WHERE pinjaman_tunai_id = $1", [p.id]);
            await db.query('DELETE FROM pinjaman_tunai_rincian_tagih WHERE pinjaman_tunai_id = $1', [p.id]);
            await db.query('DELETE FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1', [p.id]);
            await db.query('DELETE FROM pinjaman_tunai WHERE id = $1', [p.id]);
        }
    } else if (k.jenis === 'kpr_angsuran') {
        await db.query('DELETE FROM kpr_rincian WHERE no_bukti = ANY($1::text[])', [buktiList]);
    } else if (k.jenis === 'kpr_pencairan') {
        const kp = (await db.query<{ id: string }>('SELECT id FROM kpr WHERE no_pinjaman = $1 FOR UPDATE', [k.no_bukti])).rows[0];
        if (kp) {
            const adaAngs = (await db.query("SELECT 1 FROM kpr_rincian WHERE kpr_id = $1 AND no_bukti <> ALL($2::text[]) LIMIT 1", [kp.id, buktiList])).rowCount;
            if (adaAngs) throw new Error(`KPR ${k.no_bukti} masih memiliki baris angsuran; bersihkan angsurannya dulu.`);
            await db.query('DELETE FROM kpr_rincian WHERE kpr_id = $1', [kp.id]);
            await db.query('DELETE FROM kpr WHERE id = $1', [kp.id]);
        }
    }

    const jurnalDihapus = (await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = ANY($1::text[]) RETURNING id, nomor_bukti, kode_perkiraan, debit_jurnalumum, kredit_jurnalumum', [buktiList])).rows;

    await db.query(
        `UPDATE transaksi_koreksi
            SET aksi = 'hapus',
                data_lama = data_lama || jsonb_build_object('jurnal_dibersihkan', $2::jsonb),
                data_baru = COALESCE(data_baru, '{}'::jsonb) || jsonb_build_object('dibersihkan_permanen', true, 'oleh', $3::text, 'operator_id', $4::bigint, 'pada', now())
          WHERE id = $1`,
        [k.id, JSON.stringify(jurnalDihapus), opr, operatorId ?? null],
    );

    return { noBukti: k.no_bukti, pembalik: k.no_bukti_pembalik };
}

/** Bersihkan semua pasangan pembatalan (`aksi = 'batal'`) pada tahun buku terbuka sekaligus (angsuran/simpanan dulu, baru pencairan). */
export async function hapusSemuaPasanganBatal(db: Db, opr: string, operatorId?: number) {
    const tutup = await tahunTutupBukuTerakhir(db);
    const rows = (await db.query<{ id: number; jenis: JenisKoreksi; tgl_asal: string }>(
        `SELECT id, jenis,
                COALESCE(data_lama->>'tgl_transaksi', data_lama->>'tanggal', data_lama->>'tgl_pinjaman', '') AS tgl_asal
           FROM transaksi_koreksi
          WHERE aksi = 'batal'
          ORDER BY CASE WHEN jenis IN ('pencairan', 'kpr_pencairan') THEN 1 ELSE 0 END, id DESC`,
    )).rows;
    let jumlah = 0;
    for (const r of rows) {
        const tahun = Number(r.tgl_asal.slice(0, 4));
        if (!tahun || (tutup > 0 && tahun <= tutup)) continue;
        await hapusPasanganBatal(db, r.id, opr, operatorId);
        jumlah++;
    }
    return jumlah;
}

// ---------- jurnal susulan ----------

export interface RancanganJurnal {
    jenis: JenisKoreksi; noBukti: string; tanggal: string; deskripsi: string; sumberTipe: string; sumberId: string; noBuktiTransaksi?: string
    baris: { kodePerkiraan: string; namaPerkiraan: string | null; debit: string; kredit: string }[]
    peringatan: string[]
}

const akunKas = async (db: Pick<Db, 'query'>, id: string | null, no: string) => {
    const kode = id ? (await db.query<{ kode_perkiraan: string }>('SELECT kode_perkiraan FROM perkiraan WHERE id = $1', [id])).rows[0]?.kode_perkiraan : null;
    if (!kode) throw new Error(`Bukti ${no} tidak mencatat akun kas, jadi jurnalnya harus dibuat manual di Jurnal Umum`);
    return kode;
};

/** Tolak pencairan tanpa rincian bila ada pinjaman kembar berjurnal/berincian; beri peringatan bila tanpa rincian saja. */
async function cekPencairanSusulan(db: Pick<Db, 'query'>, p: { id: string; no_pinjaman: string; anggota_id: string; tgl: string; rp_pinjaman_pokok: string }, peringatan: string[]) {
    const r = Number((await db.query<{ n: string }>('SELECT COUNT(*) n FROM pinjaman_tunai_rincian WHERE pinjaman_tunai_id = $1', [p.id])).rows[0].n);
    if (r > 0) return;
    const dup = (await db.query<{ no_pinjaman: string }>(
        `SELECT p2.no_pinjaman FROM pinjaman_tunai p2
          WHERE p2.id <> $1 AND p2.anggota_id = $2 AND p2.tgl_pinjaman = $3 AND p2.rp_pinjaman_pokok = $4
            AND (EXISTS (SELECT 1 FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = p2.id)
                 OR EXISTS (SELECT 1 FROM jurnal_umum j WHERE j.nomor_bukti = p2.no_pinjaman))
          ORDER BY p2.id LIMIT 1`, [p.id, p.anggota_id, p.tgl, p.rp_pinjaman_pokok])).rows[0];
    if (dup) throw new Error(`Pinjaman ${p.no_pinjaman} tidak punya baris pencairan dan ada pinjaman identik (${dup.no_pinjaman}); diduga duplikat gagal input`);
    peringatan.push(`Pinjaman ${p.no_pinjaman} tidak memiliki baris pencairan di buku pinjaman; pastikan dana benar-benar dicairkan.`);
}

/** Cari jurnal manual JU/ atau BB/ berdekatan tanggal yang mungkin sudah mencatat transaksi ini. */
async function peringatanJurnalManual(db: Pick<Db, 'query'>, tanggal: string, nama: string, nik: string, nilai: string, peringatan: string[]) {
    const namaKunci = nama.trim();
    const nikKunci = nik.trim();
    const kand = (await db.query<{ nomor_bukti: string; tgl: string; deskripsi: string; nilai: string }>(
        `SELECT nomor_bukti, MIN(tanggal_jurnalumum)::text AS tgl, COALESCE(MAX(NULLIF(keterangan_bukti, '')), MIN(deskripsi)) AS deskripsi,
                SUM(debit_jurnalumum)::text AS nilai
           FROM jurnal_umum
          WHERE (nomor_bukti LIKE 'JU/%' OR nomor_bukti LIKE 'BB/%')
            AND tanggal_jurnalumum BETWEEN ($1::date - 3) AND ($1::date + 3)
          GROUP BY nomor_bukti
         HAVING (
             ($2 <> '' AND MAX(deskripsi) ILIKE '%' || $2 || '%')
             OR ($3 <> '' AND MAX(deskripsi) ILIKE '%' || $3 || '%')
             OR (MIN(tanggal_jurnalumum) = $1::date AND $4::numeric >= 1000 AND ABS(SUM(debit_jurnalumum) - $4::numeric) <= 1)
         )
          ORDER BY MIN(tanggal_jurnalumum), nomor_bukti LIMIT 3`, [tanggal, namaKunci, nikKunci, nilai])).rows;
    for (const k of kand) {
        peringatan.push(`Ditemukan jurnal manual ${k.nomor_bukti} (${k.tgl}, Rp ${Number(k.nilai).toLocaleString('id-ID')}): "${k.deskripsi}". Pastikan transaksi belum pernah dijurnal manual.`);
    }
}

/** Cek apakah pembatalan satu bukti jatuh di bulan berbeda dalam tahun berjalan yang masih terbuka (risiko menggeser mutasi bulanan). */
export async function cekBatalLintasBulan(db: Pick<Db, 'query'>, noBukti: string, tanggalPembalik: string): Promise<{ tanggalAsal: string } | null> {
    const j = (await db.query<{ tgl: string }>(
        `SELECT MIN(tanggal_jurnalumum)::text tgl FROM jurnal_umum WHERE nomor_bukti = $1
         UNION ALL SELECT tgl_transaksi::text FROM simpanan WHERE no_bukti = $1
         UNION ALL SELECT tanggal_angsuran::text FROM pinjaman_tunai_rincian WHERE no_bukti = $1 AND no_bukti <> no_pinjaman
         UNION ALL SELECT tgl_pinjaman::text FROM pinjaman_tunai WHERE no_pinjaman = $1
         UNION ALL SELECT tanggal_angsuran::text FROM kpr_rincian WHERE no_bukti = $1
         LIMIT 1`, [noBukti])).rows[0];
    if (!j?.tgl) return null;
    if (j.tgl.slice(0, 4) === tanggalPembalik.slice(0, 4) && j.tgl.slice(0, 7) !== tanggalPembalik.slice(0, 7)) {
        return { tanggalAsal: j.tgl };
    }
    return null;
}

/** Baris jurnal yang seharusnya ada untuk bukti tanpa jurnal, dari data transaksinya, dengan rumus yang sama dengan posting aslinya. Tidak menulis apa pun. */
export async function rancangJurnalSusulan(db: Pick<Db, 'query'>, no: string): Promise<RancanganJurnal> {
    const jenis = await sumberBukti(db, no);
    if ((await db.query('SELECT 1 FROM jurnal_umum WHERE nomor_bukti = $1 LIMIT 1', [no])).rowCount) throw new Error(`Bukti ${no} sudah punya jurnal`);
    if ((await db.query("SELECT 1 FROM transaksi_koreksi WHERE aksi = 'batal' AND $1 IN (no_bukti, no_bukti_pembalik) LIMIT 1", [no])).rowCount) throw new Error(`Bukti ${no} sudah dibatalkan, jadi tidak perlu jurnal`);
    let r: Omit<RancanganJurnal, 'baris' | 'jenis' | 'noBukti' | 'peringatan'>, lines: JournalLine[];
    let anggotaCek: { nama: string; nik: string; nilai: string } | null = null;
    const peringatan: string[] = [];
    if (jenis === 'simpanan') {
        const s = (await db.query(`SELECT s.id, s.tgl_transaksi::text tanggal, s.rp_setoran, s.rp_pengambilan, s.kas_perkiraan_id, a.nama, a.nik, j.nama_simpanan, p.kode_perkiraan akun
            FROM simpanan s JOIN anggota a ON a.id = s.anggota_id JOIN jenis_simpanan j ON j.id = s.jenis_simpanan_id JOIN perkiraan p ON p.id = j.coa_id WHERE s.no_bukti = $1`, [no])).rows[0];
        if (!s) throw new Error(`Jenis simpanan bukti ${no} tidak dikenali`);
        const kas = await akunKas(db, s.kas_perkiraan_id, no), setor = round2(toUnits(s.rp_setoran)), ambil = round2(toUnits(s.rp_pengambilan));
        r = { tanggal: s.tanggal, deskripsi: `${setor > 0n ? 'Setoran' : 'Pengambilan'} ${s.nama_simpanan} a/n: ${s.nama}/${s.nik}`, sumberTipe: 'simpanan', sumberId: s.id };
        lines = setor > 0n ? [{ kodePerkiraan: kas, debit: fromUnits(setor) }, { kodePerkiraan: s.akun, kredit: fromUnits(setor) }]
            : [{ kodePerkiraan: s.akun, debit: fromUnits(ambil) }, { kodePerkiraan: kas, kredit: fromUnits(ambil) }];
        anggotaCek = { nama: s.nama, nik: s.nik, nilai: fromUnits(setor > 0n ? setor : ambil) };
    } else if (jenis === 'angsuran') {
        const b = (await db.query(`SELECT x.id, x.tanggal_angsuran::text tanggal, x.debit_pokok, x.debit_bunga, x.rp_adm, x.rp_provisi,
                COALESCE(x.kas_perkiraan_id, p.kas_perkiraan_id, (SELECT y.kas_perkiraan_id FROM pinjaman_tunai_rincian y WHERE y.pinjaman_tunai_id = p.id AND y.kas_perkiraan_id IS NOT NULL ORDER BY y.angsuran_ke DESC LIMIT 1)) AS kas_perkiraan_id,
                x.angsuran_ke, x.no_pinjaman nomor, p.id pinjaman_id, a.nama, a.nik, jk.nama_kredit,
                p1.kode_perkiraan akun_kredit, p2.kode_perkiraan akun_jasa, p3.kode_perkiraan akun_adm, p4.kode_perkiraan akun_provisi
            FROM pinjaman_tunai_rincian x JOIN pinjaman_tunai p ON p.id = x.pinjaman_tunai_id JOIN anggota a ON a.id = p.anggota_id JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id
            LEFT JOIN perkiraan p1 ON p1.id = jk.coa_kredit_id LEFT JOIN perkiraan p2 ON p2.id = jk.coa_jasa_id LEFT JOIN perkiraan p3 ON p3.id = jk.coa_adm_id LEFT JOIN perkiraan p4 ON p4.id = jk.coa_provisi_id
            WHERE x.no_bukti = $1`, [no])).rows;
        if (b.length !== 1 || b[0].angsuran_ke <= 0) throw new Error(`Bukti ${no} bukan satu baris angsuran`);
        const x = b[0];
        r = { tanggal: x.tanggal, deskripsi: `Setoran ${x.nama_kredit} a/n: ${x.nama}/${x.nik}`, sumberTipe: 'pinjaman_tunai_rincian', sumberId: x.pinjaman_id, noBuktiTransaksi: x.nomor };
        lines = barisJurnalAngsuran({ pokok: toUnits(x.debit_pokok), jasa: toUnits(x.debit_bunga), adm: toUnits(x.rp_adm), provisi: toUnits(x.rp_provisi) },
            { kas: await akunKas(db, x.kas_perkiraan_id, no), kredit: x.akun_kredit, jasa: x.akun_jasa, adm: x.akun_adm, provisi: x.akun_provisi });
        const total = round2(toUnits(x.debit_pokok)) + round2(toUnits(x.debit_bunga)) + round2(toUnits(x.rp_adm)) + round2(toUnits(x.rp_provisi));
        anggotaCek = { nama: x.nama, nik: x.nik, nilai: fromUnits(total) };
    } else if (jenis === 'pencairan') {
        const p = (await db.query(`SELECT p.id, p.no_pinjaman, p.anggota_id, p.tgl_pinjaman::text tanggal, p.rp_pinjaman_pokok, p.kas_perkiraan_id, a.nama, a.nik, jk.nama_kredit, k.kode_perkiraan akun_kredit
            FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id JOIN perkiraan k ON k.id = jk.coa_kredit_id WHERE p.no_pinjaman = $1`, [no])).rows[0];
        if (!p) throw new Error(`Jenis kredit pinjaman ${no} tidak dikenali`);
        await cekPencairanSusulan(db, { id: p.id, no_pinjaman: p.no_pinjaman, anggota_id: p.anggota_id, tgl: p.tanggal, rp_pinjaman_pokok: p.rp_pinjaman_pokok }, peringatan);
        const pokok = fromUnits(round2(toUnits(p.rp_pinjaman_pokok)));
        r = { tanggal: p.tanggal, deskripsi: `Pencairan ${p.nama_kredit} a/n: ${p.nama}/${p.nik}`, sumberTipe: 'pinjaman_tunai', sumberId: p.id };
        lines = [{ kodePerkiraan: p.akun_kredit, debit: pokok }, { kodePerkiraan: await akunKas(db, p.kas_perkiraan_id, no), kredit: pokok }];
        anggotaCek = { nama: p.nama, nik: p.nik, nilai: pokok };
    } else if (jenis === 'kpr_angsuran') {
        const b = (await db.query(`SELECT x.id, x.tanggal_angsuran::text tanggal, x.debit_pokok,
                COALESCE(x.kas_perkiraan_id, (SELECT y.kas_perkiraan_id FROM kpr_rincian y WHERE y.kpr_id = k.id AND y.kas_perkiraan_id IS NOT NULL ORDER BY y.angsuran_ke DESC LIMIT 1)) AS kas_perkiraan_id,
                x.angsuran_ke, k.no_pinjaman nomor, k.id kpr_id, a.nama, a.nik, jk.nama_kredit, p.kode_perkiraan akun_titipan
            FROM kpr_rincian x JOIN kpr k ON k.id = x.kpr_id JOIN anggota a ON a.id = k.anggota_id JOIN jenis_kredit jk ON jk.id = k.jenis_kredit_id JOIN perkiraan p ON p.id = jk.coa_kredit_id WHERE x.no_bukti = $1`, [no])).rows;
        if (b.length !== 1 || b[0].angsuran_ke <= 0) throw new Error(`Bukti ${no} bukan satu baris angsuran`);
        const x = b[0], rp = fromUnits(round2(toUnits(x.debit_pokok)));
        r = { tanggal: x.tanggal, deskripsi: `Setoran ${x.nama_kredit} a/n: ${x.nama}`, sumberTipe: 'kpr_rincian', sumberId: x.kpr_id, noBuktiTransaksi: x.nomor };
        lines = [{ kodePerkiraan: await akunKas(db, x.kas_perkiraan_id, no), debit: rp }, { kodePerkiraan: x.akun_titipan, kredit: rp }];
        anggotaCek = { nama: x.nama, nik: x.nik, nilai: rp };
    } else throw new Error('Pencairan KPR memang tidak berjurnal');

    if (anggotaCek) await peringatanJurnalManual(db, r.tanggal, anggotaCek.nama, anggotaCek.nik, anggotaCek.nilai, peringatan);
    const pakai = lines.filter((l) => toUnits(l.debit ?? 0) !== 0n || toUnits(l.kredit ?? 0) !== 0n);
    const nama = (await db.query<{ kode_perkiraan: string; nama_perkiraan: string }>('SELECT kode_perkiraan, nama_perkiraan FROM perkiraan WHERE kode_perkiraan = ANY($1)', [pakai.map((l) => l.kodePerkiraan)])).rows;
    return { ...r, jenis, noBukti: no, peringatan, baris: pakai.map((l) => ({ kodePerkiraan: l.kodePerkiraan, namaPerkiraan: nama.find((n) => n.kode_perkiraan === l.kodePerkiraan)?.nama_perkiraan ?? null,
        debit: String(l.debit ?? '0'), kredit: String(l.kredit ?? '0') })) };
}

/** Tulis jurnal yang hilang dengan nomor bukti dan tanggal transaksinya, lalu catat di log. Tahun yang sudah ditutup ditolak postJournal. Jalankan di dalam transaksi. */
export async function buatJurnalSusulan(db: Db, i: Omit<BatalInput, 'tanggal'>): Promise<RancanganJurnal> {
    const alasan = bersihkanAlasan(i.alasan);
    const r = await rancangJurnalSusulan(db, i.noBukti);
    await postJournal(db, { nomorBukti: r.noBukti, tanggal: r.tanggal, deskripsi: r.deskripsi.slice(0, 200), opr: i.opr, sumberTipe: r.sumberTipe, sumberId: r.sumberId,
        noBuktiTransaksi: r.noBuktiTransaksi, sumberProses: 'sistem_batal', lines: r.baris.map((b) => ({ kodePerkiraan: b.kodePerkiraan, debit: b.debit, kredit: b.kredit })) });
    if (r.jenis === 'angsuran') {
        await db.query(`UPDATE pinjaman_tunai_rincian SET kas_perkiraan_id = (SELECT id FROM perkiraan WHERE kode_perkiraan = $2 LIMIT 1) WHERE no_bukti = $1 AND kas_perkiraan_id IS NULL`, [r.noBukti, r.baris[0]?.kodePerkiraan]);
    }
    await db.query(
        `INSERT INTO transaksi_koreksi (jenis, sumber_id, no_bukti, aksi, alasan, opr, operator_id, data_lama, data_baru)
         VALUES ($1, $2, $3, 'jurnal_susulan', $4, $5, $6, '{}', $7)`,
        [r.jenis, r.sumberId, r.noBukti, alasan, i.opr, i.operatorId ?? null, JSON.stringify({ tanggal: r.tanggal, baris: r.baris })]);
    return r;
}

export interface PratinjauUbahTanggal {
    jenis: JenisKoreksi;
    noBukti: string;
    tanggalLama: string;
    keterangan: string;
}

/** Baca info tanggal asal suatu bukti untuk form Ubah Tanggal Sinkron (khusus superadmin). */
export async function pratinjauUbahTanggal(db: Pick<Db, 'query'>, noBukti: string): Promise<PratinjauUbahTanggal> {
    const no = noBukti.trim();
    if (!no) throw new Error('Nomor bukti wajib diisi');
    const jenis = await sumberBukti(db, no);
    await cekBelumDikoreksi(db, jenis, no);
    let tanggalLama = '';
    let keterangan = '';
    if (jenis === 'simpanan') {
        const s = (await db.query<{ tgl: string; nama: string; jenis: string }>(
            `SELECT s.tgl_transaksi::text AS tgl, a.nama, j.nama_simpanan AS jenis
               FROM simpanan s JOIN anggota a ON a.id = s.anggota_id JOIN jenis_simpanan j ON j.id = s.jenis_simpanan_id
              WHERE s.no_bukti = $1`, [no])).rows[0];
        if (!s) throw new Error(`Bukti ${no} tidak ditemukan`);
        tanggalLama = s.tgl;
        keterangan = `${s.jenis} a/n ${s.nama}`;
    } else if (jenis === 'angsuran') {
        const r = (await db.query<{ tgl: string; nama: string; ke: number; nomor: string }>(
            `SELECT r.tanggal_angsuran::text AS tgl, a.nama, r.angsuran_ke AS ke, p.no_pinjaman AS nomor
               FROM pinjaman_tunai_rincian r JOIN pinjaman_tunai p ON p.id = r.pinjaman_tunai_id JOIN anggota a ON a.id = p.anggota_id
              WHERE r.no_bukti = $1 AND r.angsuran_ke > 0`, [no])).rows[0];
        if (!r) throw new Error(`Bukti angsuran ${no} tidak ditemukan`);
        tanggalLama = r.tgl;
        keterangan = `Angsuran ke-${r.ke} (${r.nomor}) a/n ${r.nama}`;
    } else if (jenis === 'pencairan') {
        const p = (await db.query<{ tgl: string; nama: string; kredit: string }>(
            `SELECT p.tgl_pinjaman::text AS tgl, a.nama, jk.nama_kredit AS kredit
               FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id JOIN jenis_kredit jk ON jk.id = p.jenis_kredit_id
              WHERE p.no_pinjaman = $1`, [no])).rows[0];
        if (!p) throw new Error(`Pinjaman ${no} tidak ditemukan`);
        tanggalLama = p.tgl;
        keterangan = `Pencairan ${p.kredit} a/n ${p.nama}`;
    } else if (jenis === 'kpr_angsuran') {
        const r = (await db.query<{ tgl: string; nama: string; ke: number; nomor: string }>(
            `SELECT r.tanggal_angsuran::text AS tgl, a.nama, r.angsuran_ke AS ke, k.no_pinjaman AS nomor
               FROM kpr_rincian r JOIN kpr k ON k.id = r.kpr_id JOIN anggota a ON a.id = k.anggota_id
              WHERE r.no_bukti = $1 AND r.angsuran_ke > 0`, [no])).rows[0];
        if (!r) throw new Error(`Bukti angsuran KPR ${no} tidak ditemukan`);
        tanggalLama = r.tgl;
        keterangan = `Angsuran KPR ke-${r.ke} (${r.nomor}) a/n ${r.nama}`;
    } else {
        const k = (await db.query<{ tgl: string; nama: string }>(
            `SELECT k.tgl_pinjaman::text AS tgl, a.nama FROM kpr k JOIN anggota a ON a.id = k.anggota_id WHERE k.no_pinjaman = $1`, [no])).rows[0];
        if (!k) throw new Error(`KPR ${no} tidak ditemukan`);
        tanggalLama = k.tgl;
        keterangan = `Pencairan KPR a/n ${k.nama}`;
    }
    await wajibTahunTerbuka(db, tanggalLama, no);
    return { jenis, noBukti: no, tanggalLama: tanggalLama.slice(0, 10), keterangan };
}

/** Ubah tanggal transaksi dan jurnalnya sekaligus secara sinkron pada tahun buku terbuka. */
export async function ubahTanggalBukti(
    db: Db,
    i: { noBukti: string; tanggalBaru: string; alasan: string; opr: string; operatorId?: number },
): Promise<{ jenis: JenisKoreksi; noBukti: string; tanggalLama: string; tanggalBaru: string }> {
    const alasan = bersihkanAlasan(i.alasan);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.tanggalBaru)) throw new Error('Format tanggal baru harus YYYY-MM-DD');
    const info = await pratinjauUbahTanggal(db, i.noBukti);
    if (info.tanggalLama === i.tanggalBaru) throw new Error('Tanggal baru sama dengan tanggal saat ini');
    await wajibTahunTerbuka(db, i.tanggalBaru, i.noBukti);
    const tahunPrefix = `${i.tanggalBaru.slice(2, 4)}${i.tanggalBaru.slice(5, 7)}${i.tanggalBaru.slice(8, 10)}`;

    let sumberId: string | null = null;
    if (info.jenis === 'simpanan') {
        const r = await db.query<{ id: string }>('UPDATE simpanan SET tgl_transaksi = $2 WHERE no_bukti = $1 RETURNING id', [info.noBukti, i.tanggalBaru]);
        sumberId = r.rows[0]?.id ?? null;
    } else if (info.jenis === 'angsuran') {
        const r = await db.query<{ id: string; pinjaman_tunai_id: string; angsuran_ke: number }>(
            'UPDATE pinjaman_tunai_rincian SET tanggal_angsuran = $2 WHERE no_bukti = $1 AND angsuran_ke > 0 RETURNING id, pinjaman_tunai_id, angsuran_ke',
            [info.noBukti, i.tanggalBaru],
        );
        const row = r.rows[0];
        if (!row) throw new Error(`Angsuran ${info.noBukti} tidak ditemukan`);
        sumberId = row.id;
        await db.query(
            'UPDATE pinjaman_tunai_rincian_tagih SET tgl_bayar = $3 WHERE pinjaman_tunai_id = $1 AND angsuran_ke = $2 AND no_bukti = $4',
            [row.pinjaman_tunai_id, row.angsuran_ke, i.tanggalBaru, info.noBukti],
        );
        await db.query(
            `UPDATE pinjaman_tunai SET tgl_akhir_bayar = (
                SELECT MAX(x.tanggal_angsuran) FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = $1 AND x.angsuran_ke > 0
             ) WHERE id = $1`,
            [row.pinjaman_tunai_id],
        );
    } else if (info.jenis === 'pencairan') {
        const r = await db.query<{ id: string }>('UPDATE pinjaman_tunai SET tgl_pinjaman = $2 WHERE no_pinjaman = $1 RETURNING id', [info.noBukti, i.tanggalBaru]);
        sumberId = r.rows[0]?.id ?? null;
        await db.query('UPDATE pinjaman_tunai_rincian SET tanggal_angsuran = $2 WHERE no_bukti = $1 AND angsuran_ke = 0', [info.noBukti, i.tanggalBaru]);
    } else if (info.jenis === 'kpr_angsuran') {
        const r = await db.query<{ id: string; kpr_id: string }>(
            'UPDATE kpr_rincian SET tanggal_angsuran = $2 WHERE no_bukti = $1 AND angsuran_ke > 0 RETURNING id, kpr_id',
            [info.noBukti, i.tanggalBaru],
        );
        const row = r.rows[0];
        if (!row) throw new Error(`Angsuran KPR ${info.noBukti} tidak ditemukan`);
        sumberId = row.id;
        await db.query(
            `UPDATE kpr SET tgl_akhir_bayar = (
                SELECT MAX(x.tanggal_angsuran) FROM kpr_rincian x WHERE x.kpr_id = $1 AND x.angsuran_ke > 0
             ) WHERE id = $1`,
            [row.kpr_id],
        );
    } else {
        const r = await db.query<{ id: string }>('UPDATE kpr SET tgl_pinjaman = $2 WHERE no_pinjaman = $1 RETURNING id', [info.noBukti, i.tanggalBaru]);
        sumberId = r.rows[0]?.id ?? null;
        await db.query('UPDATE kpr_rincian SET tanggal_angsuran = $2 WHERE no_bukti = $1 AND angsuran_ke = 0', [info.noBukti, i.tanggalBaru]);
    }

    const jRes = await db.query(
        'UPDATE jurnal_umum SET tanggal_jurnalumum = $2, tahun = $3 WHERE nomor_bukti = $1',
        [info.noBukti, i.tanggalBaru, tahunPrefix],
    );

    await db.query(
        `INSERT INTO transaksi_koreksi (jenis, sumber_id, no_bukti, aksi, alasan, no_bukti_pembalik, opr, operator_id, data_lama, data_baru)
         VALUES ($1, $2, $3, 'ubah_tanggal', $4, NULL, $5, $6, $7, $8)`,
        [
            info.jenis,
            sumberId,
            info.noBukti,
            alasan,
            i.opr,
            i.operatorId ?? null,
            JSON.stringify({ tanggal: info.tanggalLama }),
            JSON.stringify({ tanggal: i.tanggalBaru, jurnal_diubah: jRes.rowCount ?? 0 }),
        ],
    );

    return { jenis: info.jenis, noBukti: info.noBukti, tanggalLama: info.tanggalLama, tanggalBaru: i.tanggalBaru };
}

export interface PratinjauHapusAngsuranTengah {
    jenis: 'angsuran' | 'kpr_angsuran';
    noBukti: string;
    noPinjaman: string;
    anggota: string;
    tanggal: string;
    angsuranKe: number;
    jmlCicilan: number;
    adaSetelahnya: number;
    pokok: string;
    bunga: string;
    sisaPokokSekarang: string;
    sisaPokokSetelah: string;
}

/** Pratinjau dampak hapus permanen angsuran tertentu (termasuk angsuran tengah yang masih ada cicilan setelahnya). */
export async function pratinjauHapusAngsuranTengah(db: Pick<Db, 'query'>, noBukti: string): Promise<PratinjauHapusAngsuranTengah> {
    const no = noBukti.trim();
    if (!no) throw new Error('Nomor bukti angsuran wajib diisi');
    const jenis = await sumberBukti(db, no);
    if (jenis !== 'angsuran' && jenis !== 'kpr_angsuran') {
        throw new Error(`Bukti ${no} bukan angsuran pinjaman/KPR`);
    }
    await cekBelumDikoreksi(db, jenis, no);

    const potongan = (await db.query<{ periode: string }>(
        'SELECT g.periode FROM potongan_gaji_pinjaman x JOIN potongan_gaji g ON g.id = x.potongan_gaji_id WHERE x.no_bukti = $1 LIMIT 1',
        [no],
    )).rows[0];
    if (potongan) throw new Error(`Bukti ${no} berasal dari Potongan Gaji periode ${potongan.periode}, jadi tidak bisa dihapus di sini`);

    if (jenis === 'angsuran') {
        const b = (await db.query<{
            id: string; pinjaman_tunai_id: string; angsuran_ke: number; tanggal: string; debit_pokok: string; debit_bunga: string;
            no_pinjaman: string; jml_cicilan: number; nama: string; sisa_pokok: string;
        }>(
            `SELECT r.id, r.pinjaman_tunai_id, r.angsuran_ke, r.tanggal_angsuran::text AS tanggal, r.debit_pokok, r.debit_bunga,
                    p.no_pinjaman, p.jml_cicilan, a.nama,
                    (SELECT COALESCE(SUM(x.kredit_pokok - x.debit_pokok), 0) FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = p.id) AS sisa_pokok
               FROM pinjaman_tunai_rincian r
               JOIN pinjaman_tunai p ON p.id = r.pinjaman_tunai_id
               JOIN anggota a ON a.id = p.anggota_id
              WHERE r.no_bukti = $1 AND r.angsuran_ke > 0`,
            [no],
        )).rows[0];
        if (!b) throw new Error(`Angsuran ${no} tidak ditemukan`);
        await cekTidakDitutup(db, b.pinjaman_tunai_id);
        await wajibTahunTerbuka(db, b.tanggal, no);
        const adaSetelahnya = Math.max(0, Number(b.jml_cicilan) - Number(b.angsuran_ke));
        const sisaSekarang = toUnits(b.sisa_pokok);
        const pokok = toUnits(b.debit_pokok);
        return {
            jenis: 'angsuran',
            noBukti: no,
            noPinjaman: b.no_pinjaman,
            anggota: b.nama,
            tanggal: b.tanggal.slice(0, 10),
            angsuranKe: Number(b.angsuran_ke),
            jmlCicilan: Number(b.jml_cicilan),
            adaSetelahnya,
            pokok: fromUnits(pokok),
            bunga: fromUnits(toUnits(b.debit_bunga)),
            sisaPokokSekarang: fromUnits(sisaSekarang),
            sisaPokokSetelah: fromUnits(sisaSekarang + pokok),
        };
    }

    const k = (await db.query<{
        id: string; kpr_id: string; angsuran_ke: number; tanggal: string; debit_pokok: string; debit_bunga: string;
        no_pinjaman: string; jml_cicilan: number; nama: string; sisa_pokok: string;
    }>(
        `SELECT r.id, r.kpr_id, r.angsuran_ke, r.tanggal_angsuran::text AS tanggal, r.debit_pokok, r.debit_bunga,
                k.no_pinjaman, k.jml_cicilan, a.nama,
                (k.rp_pinjaman_pokok - (SELECT COALESCE(SUM(x.debit_pokok), 0) FROM kpr_rincian x WHERE x.kpr_id = k.id)) AS sisa_pokok
           FROM kpr_rincian r
           JOIN kpr k ON k.id = r.kpr_id
           JOIN anggota a ON a.id = k.anggota_id
          WHERE r.no_bukti = $1 AND r.angsuran_ke > 0`,
        [no],
    )).rows[0];
    if (!k) throw new Error(`Angsuran KPR ${no} tidak ditemukan`);
    await wajibTahunTerbuka(db, k.tanggal, no);
    const adaSetelahnya = Math.max(0, Number(k.jml_cicilan) - Number(k.angsuran_ke));
    const sisaSekarang = toUnits(k.sisa_pokok);
    const pokok = toUnits(k.debit_pokok);
    return {
        jenis: 'kpr_angsuran',
        noBukti: no,
        noPinjaman: k.no_pinjaman,
        anggota: k.nama,
        tanggal: k.tanggal.slice(0, 10),
        angsuranKe: Number(k.angsuran_ke),
        jmlCicilan: Number(k.jml_cicilan),
        adaSetelahnya,
        pokok: fromUnits(pokok),
        bunga: fromUnits(toUnits(k.debit_bunga)),
        sisaPokokSekarang: fromUnits(sisaSekarang),
        sisaPokokSetelah: fromUnits(sisaSekarang + pokok),
    };
}

/**
 * Hapus permanen angsuran tertentu (termasuk jika sudah ada cicilan setelahnya) pada tahun buku terbuka,
 * lalu geser nomor urut angsuran_ke setelahnya dan hitung ulang jml_cicilan + tgl_akhir_bayar.
 */
export async function hapusAngsuranTengah(
    db: Db,
    i: { noBukti: string; alasan: string; opr: string; operatorId?: number },
): Promise<PratinjauHapusAngsuranTengah> {
    const alasan = bersihkanAlasan(i.alasan);
    const info = await pratinjauHapusAngsuranTengah(db, i.noBukti);

    if (info.jenis === 'angsuran') {
        const b = (await db.query(
            `SELECT r.*, p.jml_cicilan, p.lama_angsuran, p.tgl_akhir_bayar, p.no_pinjaman AS nomor_pinjaman
               FROM pinjaman_tunai_rincian r JOIN pinjaman_tunai p ON p.id = r.pinjaman_tunai_id
              WHERE r.no_bukti = $1 AND r.angsuran_ke > 0 FOR UPDATE OF r, p`,
            [info.noBukti],
        )).rows[0];
        if (!b) throw new Error(`Angsuran ${info.noBukti} tidak ditemukan`);
        const jurnal = (await db.query('SELECT * FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [info.noBukti])).rows;
        await catatHapus(db, 'angsuran', b.id, { noBukti: info.noBukti, tanggal: info.tanggal, alasan, opr: i.opr, operatorId: i.operatorId }, alasan, { ...b, jurnal });
        await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [info.noBukti]);
        await db.query('DELETE FROM pinjaman_tunai_rincian WHERE id = $1', [b.id]);
        await db.query(
            `UPDATE pinjaman_tunai_rincian SET angsuran_ke = angsuran_ke - 1
              WHERE pinjaman_tunai_id = $1 AND angsuran_ke > $2`,
            [b.pinjaman_tunai_id, b.angsuran_ke],
        );
        // Selaraskan tagih dari baris rincian terbaru untuk cicilan >= angsuran_ke yang dihapus.
        await db.query(
            `UPDATE pinjaman_tunai_rincian_tagih t
                SET no_bukti = COALESCE(r.no_bukti, ''),
                    tgl_bayar = r.tanggal_angsuran,
                    bayar_pokok = COALESCE(r.debit_pokok, 0),
                    bayar_bunga = COALESCE(r.debit_bunga, 0)
               FROM (
                   SELECT t2.id AS tagih_id, r2.no_bukti, r2.tanggal_angsuran, r2.debit_pokok, r2.debit_bunga
                     FROM pinjaman_tunai_rincian_tagih t2
                     LEFT JOIN pinjaman_tunai_rincian r2
                       ON r2.pinjaman_tunai_id = t2.pinjaman_tunai_id AND r2.angsuran_ke = t2.angsuran_ke AND r2.angsuran_ke > 0
                    WHERE t2.pinjaman_tunai_id = $1 AND t2.angsuran_ke >= $2
               ) r
              WHERE t.id = r.tagih_id`,
            [b.pinjaman_tunai_id, b.angsuran_ke],
        );
        await db.query(
            `UPDATE pinjaman_tunai
                SET jml_cicilan = (SELECT COUNT(*)::int FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = $1 AND x.angsuran_ke > 0),
                    sisa_cicilan = GREATEST(0, lama_angsuran - (SELECT COUNT(*)::int FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = $1 AND x.angsuran_ke > 0)),
                    tgl_akhir_bayar = (SELECT MAX(x.tanggal_angsuran) FROM pinjaman_tunai_rincian x WHERE x.pinjaman_tunai_id = $1 AND x.angsuran_ke > 0)
              WHERE id = $1`,
            [b.pinjaman_tunai_id],
        );
        return info;
    }

    const k = (await db.query(
        `SELECT r.*, k.jml_cicilan, k.no_pinjaman AS nomor_kpr
           FROM kpr_rincian r JOIN kpr k ON k.id = r.kpr_id
          WHERE r.no_bukti = $1 AND r.angsuran_ke > 0 FOR UPDATE OF r, k`,
        [info.noBukti],
    )).rows[0];
    if (!k) throw new Error(`Angsuran KPR ${info.noBukti} tidak ditemukan`);
    const jurnal = (await db.query('SELECT * FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [info.noBukti])).rows;
    await catatHapus(db, 'kpr_angsuran', k.id, { noBukti: info.noBukti, tanggal: info.tanggal, alasan, opr: i.opr, operatorId: i.operatorId }, alasan, { ...k, jurnal });
    await db.query('DELETE FROM jurnal_umum WHERE nomor_bukti = $1', [info.noBukti]);
    await db.query('DELETE FROM kpr_rincian WHERE id = $1', [k.id]);
    await db.query(
        `UPDATE kpr_rincian SET angsuran_ke = angsuran_ke - 1
          WHERE kpr_id = $1 AND angsuran_ke > $2`,
        [k.kpr_id, k.angsuran_ke],
    );
    await db.query(
        `UPDATE kpr
            SET jml_cicilan = (SELECT COUNT(*)::int FROM kpr_rincian x WHERE x.kpr_id = $1 AND x.angsuran_ke > 0),
                tgl_akhir_bayar = (SELECT MAX(x.tanggal_angsuran) FROM kpr_rincian x WHERE x.kpr_id = $1 AND x.angsuran_ke > 0)
          WHERE id = $1`,
        [k.kpr_id],
    );
    return info;
}
