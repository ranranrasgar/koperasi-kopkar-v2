import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPool, withTx, type Db } from '../src/db.ts';
import { hapusLanggananKaryawan, kabarCuti, kabarSurvei, kirimKeKaryawan, simpanLanggananKaryawan } from '../src/karyawan/push.ts';

const pool = createPool();
after(() => pool.end());
class Batal extends Error {}
const inTx = (fn: (db: Db) => Promise<void>) => withTx(pool, async (db) => { await fn(db); throw new Batal(); }).catch((e) => { if (!(e instanceof Batal)) throw e; });
const SUB = (n: number) => ({ endpoint: `https://push.contoh.invalid/uji-${n}`, keys: { p256dh: 'p', auth: 'a' } });

test('push karyawan: langganan per perangkat pindah ke akun yang login, hapus hanya milik sendiri, tanpa VAPID tidak mengirim', () => inTx(async (db) => {
    const [a, b] = (await db.query<{ id: string }>(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJIP1', 'Push A', 0), ('KUJIP2', 'Push B', 0) RETURNING id`)).rows.map((r) => Number(r.id));
    const milik = async (endpoint: string) => (await db.query<{ karyawan_id: string }>('SELECT karyawan_id FROM karyawan_push WHERE endpoint = $1', [endpoint])).rows[0]?.karyawan_id;
    await simpanLanggananKaryawan(db, a, SUB(1));
    await simpanLanggananKaryawan(db, b, SUB(1)); // HP yang sama dipakai login karyawan lain
    assert.equal(await milik(SUB(1).endpoint), String(b));
    await hapusLanggananKaryawan(db, a, SUB(1).endpoint);
    assert.equal(await milik(SUB(1).endpoint), String(b), 'bukan milik a: tidak terhapus');
    await hapusLanggananKaryawan(db, b, SUB(1).endpoint);
    assert.equal(await milik(SUB(1).endpoint), undefined);

    const vapid = process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    try {
        await simpanLanggananKaryawan(db, a, SUB(2));
        assert.deepEqual(await kirimKeKaryawan(db, a, { judul: 'x', isi: 'y', url: '/beranda' }), { perangkat: 0, dikirim: 0, gagal: 0 });
        await kabarSurvei(db, -1); // tidak ada: diam, tidak melempar
        await kabarCuti(db, -1);
    } finally { if (vapid !== undefined) process.env.VAPID_PRIVATE_KEY = vapid; }
}));
