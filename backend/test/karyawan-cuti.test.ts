import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPool, withTx, type Db } from '../src/db.ts';
import { bacaPengaturanGaji, simpanPengaturanGaji } from '../src/gaji/pengaturan.ts';
import { isiHadirKosong } from '../src/gaji/periode.ts';
import { passwordSementaraKaryawan } from '../src/karyawan/akun.ts';
import {
    ajukanCuti, batalkanCutiAdmin, batalkanCutiKaryawan, daftarCutiKaryawan, GalatCuti, hariKerja, setujuiCuti, sisaCutiTahunan, tolakCuti,
} from '../src/karyawan/cuti.ts';

const pool = createPool();
after(() => pool.end());
class Batal extends Error {}
const inTx = (fn: (db: Db) => Promise<void>) => withTx(pool, async (db) => { await fn(db); throw new Batal(); }).catch((e) => { if (!(e instanceof Batal)) throw e; });
const gagal = async (db: Db, fn: () => Promise<unknown>, pola: RegExp) => {
    await db.query('SAVEPOINT g'); await assert.rejects(fn(), (e) => e instanceof GalatCuti && pola.test(e.message)); await db.query('ROLLBACK TO SAVEPOINT g');
};
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1]);
// Tanggal relatif hari ini (Jakarta) supaya lolos batas mundur 30 hari: Senin pekan depan dst.
async function senin(db: Db, pekan: number) {
    return (await db.query<{ t: string }>(`SELECT (date_trunc('week', (now() AT TIME ZONE 'Asia/Jakarta')::date) + make_interval(weeks => $1))::date::text AS t`, [pekan])).rows[0].t;
}
const tambah = (t: string, n: number) => new Date(Date.parse(`${t}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function siapkan(db: Db) {
    const atur = await bacaPengaturanGaji(db);
    await simpanPengaturanGaji(db, Object.fromEntries(Object.entries({ ...atur, hariKerjaSeminggu: 6, hakCutiTahunan: 3 }).map(([k, v]) => [k, String(v)])), 'uji');
    const id = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI8', 'Cuti Uji', 0) RETURNING id`)).rows[0].id);
    await passwordSementaraKaryawan(db, id, 'uji');
    return id;
}

test('cuti: validasi, hari kerja tanpa Minggu, sisa cuti tahunan, tumpang tindih, surat dokter wajib', () => inTx(async (db) => {
    const id = await siapkan(db);
    const s1 = await senin(db, 1);
    assert.deepEqual(await hariKerja(db, s1, tambah(s1, 6)), [0, 1, 2, 3, 4, 5].map((n) => tambah(s1, n)), 'Senin-Sabtu, Minggu libur');
    const aju = (x: Partial<{ jenis: string; dari: string; sampai: string; alasan: string; lampiran: Uint8Array | null }>) =>
        ajukanCuti(db, id, { jenis: 'ANN', dari: s1, sampai: s1, alasan: 'Keperluan keluarga', ...x });
    await gagal(db, () => aju({ jenis: 'XXX' }), /jenis/);
    await gagal(db, () => aju({ sampai: tambah(s1, -1) }), /sebelum/);
    await gagal(db, () => aju({ alasan: ' ' }), /Alasan/);
    await gagal(db, () => aju({ dari: tambah(s1, 6), sampai: tambah(s1, 6) }), /hari libur/);
    await gagal(db, () => aju({ jenis: 'MED' }), /surat dokter/);
    await gagal(db, () => aju({ jenis: 'MED', lampiran: new Uint8Array([1, 2, 3]) }), /foto .* atau PDF/);
    await gagal(db, () => aju({ dari: tambah(s1, -60) }), /30 hari/);
    await gagal(db, () => aju({ sampai: tambah(s1, 3) }), /tinggal 3 hari, diajukan 4/);
    await aju({ sampai: tambah(s1, 1) }); // 2 hari
    assert.equal((await sisaCutiTahunan(db, id, Number(s1.slice(0, 4)))).sisa, 1);
    await gagal(db, () => aju({ dari: tambah(s1, 1), sampai: tambah(s1, 1), jenis: 'UNP' }), /Bertabrakan/);
    await aju({ jenis: 'MED', dari: tambah(s1, 2), sampai: tambah(s1, 2), lampiran: PDF });
    const daftar = await daftarCutiKaryawan(db, id);
    assert.equal(daftar.length, 2);
    assert.ok(daftar.find((c) => c.jenis === 'MED')?.ada_lampiran);
    // Batal oleh karyawan mengembalikan sisa cuti.
    await batalkanCutiKaryawan(db, id, Number(daftar.find((c) => c.jenis === 'ANN')!.id));
    assert.equal((await sisaCutiTahunan(db, id, Number(s1.slice(0, 4)))).sisa, 3);
}));

test('cuti: disetujui mengisi gaji_hadir periode draf, periode final menolak, batal admin mengosongkan, Isi hari kosong memakai cuti', () => inTx(async (db) => {
    const id = await siapkan(db);
    const s1 = await senin(db, 1);
    const periode = Number((await db.query(`INSERT INTO gaji_periode (periode, dari, sampai, dibuat_oleh) VALUES ('2098-01', $1, $2, 'uji') RETURNING id`,
        [tambah(s1, -3), tambah(s1, 3)])).rows[0].id); // periode berakhir Kamis: Jumat-Sabtu di luar periode
    await ajukanCuti(db, id, { jenis: 'UNP', dari: s1, sampai: tambah(s1, 5), alasan: 'Urusan', lampiran: null });
    const [c] = await daftarCutiKaryawan(db, id);
    await db.query(`INSERT INTO gaji_hadir (periode_id, karyawan_id, tanggal, kode) VALUES ($1, $2, $3, 'ATN')`, [periode, id, s1]);
    await setujuiCuti(db, Number(c.id), 'admin');
    const kode = async () => (await db.query<{ tanggal: string; kode: string }>(
        'SELECT tanggal::text, kode FROM gaji_hadir WHERE periode_id = $1 AND karyawan_id = $2 ORDER BY tanggal', [periode, id])).rows;
    assert.deepEqual((await kode()).map((r) => r.kode), ['UNP', 'UNP', 'UNP', 'UNP'], 'Senin-Kamis dalam periode, ATN tertimpa');
    await gagal(db, () => tolakCuti(db, Number(c.id), 'x', 'admin'), /sudah diputus/);

    await db.query(`UPDATE gaji_periode SET status = 'final' WHERE id = $1`, [periode]);
    await gagal(db, () => batalkanCutiAdmin(db, Number(c.id), 'admin'), /sudah final/);
    await db.query(`UPDATE gaji_periode SET status = 'draf' WHERE id = $1`, [periode]);
    await batalkanCutiAdmin(db, Number(c.id), 'admin');
    assert.equal((await kode()).length, 0);

    await ajukanCuti(db, id, { jenis: 'ANN', dari: tambah(s1, 1), sampai: tambah(s1, 1), alasan: 'Libur', lampiran: null });
    await setujuiCuti(db, Number((await daftarCutiKaryawan(db, id))[0].id), 'admin');
    await db.query('DELETE FROM gaji_hadir WHERE periode_id = $1', [periode]); // seolah periode baru dibuka setelah persetujuan
    const r = await isiHadirKosong(db, { periodeId: periode, karyawanId: id, pola: true });
    assert.equal(r.cuti, 1);
    assert.equal((await kode()).find((x) => x.tanggal === tambah(s1, 1))?.kode, 'ANN');

    await ajukanCuti(db, id, { jenis: 'MAT', dari: tambah(s1, 2), sampai: tambah(s1, 2), alasan: 'x', lampiran: null });
    const m = (await daftarCutiKaryawan(db, id)).find((x) => x.jenis === 'MAT')!;
    await gagal(db, () => tolakCuti(db, Number(m.id), '  ', 'admin'), /Alasan penolakan/);
    await tolakCuti(db, Number(m.id), 'Data kurang', 'admin');
    await gagal(db, () => batalkanCutiKaryawan(db, id, Number(m.id)), /sudah diputus/);
}));
