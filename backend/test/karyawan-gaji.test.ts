import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPool, withTx, type Db } from '../src/db.ts';
import { periodeGajiKaryawan, rincianGajiKaryawan } from '../src/karyawan/gaji.ts';

const pool = createPool();
after(() => pool.end());
class Batal extends Error {}
const inTx = (fn: (db: Db) => Promise<void>) => withTx(pool, async (db) => { await fn(db); throw new Batal(); }).catch((e) => { if (!(e instanceof Batal)) throw e; });

test('gaji karyawan: slip hanya dari periode final, periode draf hanya kehadiran dan lembur, karyawan lain tidak terbaca', () => inTx(async (db) => {
    const kry = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI6', 'Gaji Uji', 5000000) RETURNING id`)).rows[0].id);
    const lain = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI7', 'Lain Uji', 5000000) RETURNING id`)).rows[0].id);
    const baru = async (periode: string, status: string) => Number((await db.query(
        `INSERT INTO gaji_periode (periode, dari, sampai, status, dibuat_oleh) VALUES ($1, '2099-01-01', '2099-01-31', $2, 'uji') RETURNING id`, [periode, status])).rows[0].id);
    const final = await baru('2099-01', 'final');
    const draf = await baru('2099-02', 'draf');
    await db.query(`INSERT INTO gaji_hadir (periode_id, karyawan_id, tanggal, kode) VALUES ($1, $2, '2099-01-02', 'ATN'), ($1, $2, '2099-01-03', 'ATN'), ($1, $2, '2099-01-04', 'MED')`, [final, kry]);
    await db.query(`INSERT INTO gaji_slip (periode_id, karyawan_id, hasil) VALUES ($1, $2, $3)`, [final, kry, JSON.stringify({ kode: 'KUJI6', gaji: { gajiBersih: 4750000 } })]);
    await db.query(`INSERT INTO gaji_slip (periode_id, karyawan_id, hasil) VALUES ($1, $2, $3)`, [draf, kry, JSON.stringify({ kode: 'KUJI6', gaji: { gajiBersih: 1 } })]);
    await db.query(`INSERT INTO gaji_lembur (periode_id, karyawan_id, tanggal, mulai, selesai, jenis_hari, jam, jam_bobot, opr) VALUES ($1, $2, '2099-02-05', '17:00', '19:00', 'kerja', 2, 3.5, 'uji')`, [draf, kry]);

    const daftar = (await periodeGajiKaryawan(db, kry)).filter((p) => p.periode.startsWith('2099'));
    assert.deepEqual(daftar.map((p) => [p.periode, p.status, p.gaji_bersih, p.jam_lembur]), [['2099-02', 'draf', null, 2], ['2099-01', 'final', 4750000, 0]]);
    assert.equal((await periodeGajiKaryawan(db, lain)).filter((p) => p.periode.startsWith('2099')).length, 0);

    const f = await rincianGajiKaryawan(db, kry, final);
    assert.deepEqual(f?.hadir, { ATN: 2, MED: 1 });
    assert.equal(f?.slip?.gaji.gajiBersih, 4750000);
    const d = await rincianGajiKaryawan(db, kry, draf);
    assert.equal(d?.slip, null, 'slip periode draf tidak ditampilkan');
    assert.equal(d?.lembur[0].jam_bobot, 3.5);
    assert.equal((await rincianGajiKaryawan(db, lain, final))?.slip, null);
}));
