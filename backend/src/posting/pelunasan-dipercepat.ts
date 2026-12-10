import type { Db } from '../db.ts';
import { postJournal, type JournalLine } from './journal.ts';
import { fromUnits, toUnits } from './money.ts';

export interface HitungPelunasanResult {
    sisaPokok: number;
    jasaBerjalan: number;
    hariBerjalan: number;
    tglAcuan: string;
    penalti: number;
}

function selisihHari(dari: string, sampai: string): number {
    const a = Date.parse(`${dari.slice(0, 10)}T00:00:00Z`);
    const b = Date.parse(`${sampai.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return 0;
    return Math.round((b - a) / 86400000);
}

/** Hitung komponen pelunasan dipercepat (tanpa penalti): sisa pokok buku + jasa berjalan prorata s/d tanggal lunas. */
export async function hitungPelunasanDipercepat(
    db: Pick<Db, 'query'>,
    noPinjaman: string,
    tglLunas: string,
): Promise<HitungPelunasanResult> {
    const p = (await db.query<{ id: string; tgl_pinjaman: string; persen_bunga: string }>(
        'SELECT id, tgl_pinjaman::text, persen_bunga::text FROM pinjaman_tunai WHERE no_pinjaman = $1',
        [noPinjaman],
    )).rows[0];
    if (!p) throw new Error(`Pinjaman ${noPinjaman} tidak ditemukan`);

    const s = (await db.query<{ sisa_pokok: string; tgl_akhir: string | null }>(
        `SELECT COALESCE(SUM(kredit_pokok - debit_pokok), 0)::text AS sisa_pokok,
                MAX(CASE WHEN angsuran_ke > 0 THEN tanggal_angsuran::text END) AS tgl_akhir
           FROM pinjaman_tunai_rincian
          WHERE pinjaman_tunai_id = $1`,
        [p.id],
    )).rows[0];

    const sisaPokok = Math.max(0, Math.round(Number(s?.sisa_pokok ?? 0)));
    const tglAcuan = s?.tgl_akhir || p.tgl_pinjaman;
    const hariBerjalan = selisihHari(tglAcuan, tglLunas);
    const persen = Number(p.persen_bunga || 0);
    const jasaBerjalan = sisaPokok > 0 && hariBerjalan > 0
        ? Math.round(sisaPokok * (persen / 100) * (hariBerjalan / 30))
        : 0;

    return { sisaPokok, jasaBerjalan, hariBerjalan, tglAcuan, penalti: 0 };
}

export interface PelunasanDipercepatInput {
    noPinjaman: string;
    tanggal: string;
    kasPerkiraanId: number | string;
    opr: string;
    jasaBerjalan?: number;
    biayaRoya?: number;
}

export interface PelunasanDipercepatResult {
    noBukti: string;
    sisaPokok: number;
    jasaBerjalan: number;
    totalBayar: number;
}

const mmyy = (d: string) => d.slice(5, 7) + d.slice(2, 4);

/** Eksekusi pelunasan dipercepat (tanpa penalti) dalam satu transaksi: rincian, jurnal, status lunas, & status roya. */
export async function lunasiDipercepat(db: Db, i: PelunasanDipercepatInput): Promise<PelunasanDipercepatResult> {
    const p = (await db.query<{
        id: string;
        no_pinjaman: string;
        lama_angsuran: number;
        jml_cicilan: number;
        jenis_kredit_id: string;
        nama: string;
        nik: string;
    }>(
        `SELECT p.id, p.no_pinjaman, p.lama_angsuran, p.jml_cicilan, p.jenis_kredit_id, a.nama, a.nik
           FROM pinjaman_tunai p
           JOIN anggota a ON a.id = p.anggota_id
          WHERE p.no_pinjaman = $1
          FOR UPDATE OF p`,
        [i.noPinjaman],
    )).rows[0];
    if (!p) throw new Error(`Pinjaman ${i.noPinjaman} tidak ditemukan`);

    const kas = (await db.query<{ kode_perkiraan: string }>('SELECT kode_perkiraan FROM perkiraan WHERE id = $1', [i.kasPerkiraanId])).rows[0];
    if (!kas) throw new Error(`Akun kas ${i.kasPerkiraanId} tidak ada`);

    const jk = (await db.query<{ akun_kredit: string; akun_jasa: string }>(
        `SELECT p1.kode_perkiraan AS akun_kredit, p2.kode_perkiraan AS akun_jasa
           FROM jenis_kredit jk
           LEFT JOIN perkiraan p1 ON p1.id = jk.coa_kredit_id
           LEFT JOIN perkiraan p2 ON p2.id = jk.coa_jasa_id
          WHERE jk.id = $1`,
        [p.jenis_kredit_id],
    )).rows[0];
    if (!jk?.akun_kredit || !jk?.akun_jasa) throw new Error('COA kredit/jasa pada jenis pinjaman belum lengkap');

    const hitung = await hitungPelunasanDipercepat(db, i.noPinjaman, i.tanggal);
    const sisaPokok = hitung.sisaPokok;
    if (sisaPokok <= 0) throw new Error(`Pinjaman ${i.noPinjaman} sudah tidak memiliki sisa pokok`);
    const jasaBerjalan = i.jasaBerjalan !== undefined ? Math.max(0, Math.round(i.jasaBerjalan)) : hitung.jasaBerjalan;
    const totalBayar = sisaPokok + jasaBerjalan;

    const urutR = Number((await db.query("SELECT nextval('seq_pinjaman_rincian_urut') v")).rows[0].v);
    const noBukti = `ANGS-CR-${mmyy(i.tanggal)}-${urutR}`;
    const keBaru = Math.max(p.jml_cicilan + 1, p.lama_angsuran);

    await db.query(
        `INSERT INTO pinjaman_tunai_rincian (
            no_bukti, urut, no_pinjaman, deskripsi, debit_pokok, saldo_pokok, debit_bunga, saldo_bunga,
            rp_adm, rp_provisi, angsuran_ke, tanggal_angsuran, pinjaman_tunai_id, kas_perkiraan_id, sumber_proses
         ) VALUES ($1,$2,$3,'PELUNASAN DIPERCEPAT',$4,0,$5,0,0,0,$6,$7,$8,$9,'manual')`,
        [noBukti, urutR, p.no_pinjaman, sisaPokok, jasaBerjalan, keBaru, i.tanggal, p.id, i.kasPerkiraanId],
    );

    await db.query(
        'UPDATE pinjaman_tunai SET jml_cicilan = $2, sisa_cicilan = 0 WHERE id = $1',
        [p.id, p.lama_angsuran],
    );

    const lines: JournalLine[] = [
        { kodePerkiraan: kas.kode_perkiraan, debit: fromUnits(toUnits(totalBayar)) },
        { kodePerkiraan: jk.akun_kredit, kredit: fromUnits(toUnits(sisaPokok)) },
        ...(jasaBerjalan > 0 ? [{ kodePerkiraan: jk.akun_jasa, kredit: fromUnits(toUnits(jasaBerjalan)) }] : []),
    ];

    await postJournal(db, {
        nomorBukti: noBukti,
        tanggal: i.tanggal,
        opr: i.opr,
        sumberTipe: 'angsuran_pinjaman',
        sumberId: p.id,
        deskripsi: `Pelunasan Dipercepat ${p.no_pinjaman} a/n: ${p.nama}/${p.nik}`,
        lines,
    });

    await db.query(
        `UPDATE pinjaman_agunan
            SET status_roya = 'proses_roya',
                biaya_roya = COALESCE($2, biaya_roya),
                diubah_pada = now()
          WHERE pinjaman_tunai_id = $1`,
        [p.id, i.biayaRoya ?? null],
    );

    return { noBukti, sisaPokok, jasaBerjalan, totalBayar };
}

export async function ubahStatusRoya(
    db: Db,
    pinjamanTunaiId: number,
    statusRoya: 'terikat' | 'proses_roya' | 'selesai',
    tglRoya: string | null,
    biayaRoya: number,
) {
    if (!['terikat', 'proses_roya', 'selesai'].includes(statusRoya)) {
        throw new Error('Status roya tidak valid');
    }
    const r = await db.query(
        `UPDATE pinjaman_agunan
            SET status_roya = $2,
                tgl_roya = $3::date,
                biaya_roya = $4,
                diubah_pada = now()
          WHERE pinjaman_tunai_id = $1
          RETURNING id`,
        [pinjamanTunaiId, statusRoya, tglRoya || null, Math.max(0, Math.round(biayaRoya))],
    );
    if (r.rowCount === 0) throw new Error('Data agunan untuk pinjaman ini tidak ditemukan');
}
