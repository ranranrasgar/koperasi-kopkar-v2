import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPool, withTx, type Db } from '../src/db.ts';
import { aturAkunKaryawan, cariAkunKaryawan, cekPasswordBaru, GalatAkunKaryawan, gantiPasswordKaryawan, masukKaryawan, passwordSementaraKaryawan } from '../src/karyawan/akun.ts';

const pool = createPool();
after(() => pool.end());

class Batal extends Error {}
const inTx = (fn: (db: Db) => Promise<void>) => withTx(pool, async (db) => { await fn(db); throw new Batal(); }).catch((e) => { if (!(e instanceof Batal)) throw e; });
const karyawanUji = async (db: Db) => Number((await db.query(
    `INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI1', 'Karyawan Uji', 0) RETURNING id`)).rows[0].id);

test('aturan password baru', () => {
    assert.equal(cekPasswordBaru('pendek1'), 'Password minimal 8 karakter');
    assert.equal(cekPasswordBaru('tanpaangka'), 'Password harus berisi huruf dan angka');
    assert.equal(cekPasswordBaru('benar123'), null);
});

test('admin membuat akun, karyawan masuk dengan kode (huruf kecil juga), wajib ganti password', () => inTx(async (db) => {
    const id = await karyawanUji(db);
    const p = await passwordSementaraKaryawan(db, id, 'uji');
    assert.equal(p.baru, true);
    assert.equal((await masukKaryawan(db, 'KUJI1', 'salah123')).ok, false);
    assert.deepEqual(await masukKaryawan(db, 'tidakada', p.password), { ok: false, alasan: 'salah' });
    const m = await masukKaryawan(db, 'kuji1', p.password);
    assert.ok(m.ok);
    assert.equal(m.akun.wajib_ganti_password, true);

    const hash = await gantiPasswordKaryawan(db, id, p.password, 'baruSekali9');
    const akun = await cariAkunKaryawan(db, id);
    assert.equal(akun?.password_hash, hash);
    assert.equal(akun?.wajib_ganti_password, false);
    assert.ok((await masukKaryawan(db, 'KUJI1', 'baruSekali9')).ok);
    await assert.rejects(gantiPasswordKaryawan(db, id, 'salahLama1', 'lainLagi99'), GalatAkunKaryawan);

    // Reset oleh admin: password lama tidak berlaku, wajib ganti lagi.
    const p2 = await passwordSementaraKaryawan(db, id, 'uji');
    assert.equal(p2.baru, false);
    assert.equal((await masukKaryawan(db, 'KUJI1', 'baruSekali9')).ok, false);
    assert.equal((await cariAkunKaryawan(db, id))?.wajib_ganti_password, true);
}));

test('akun atau karyawan nonaktif tidak bisa masuk', () => inTx(async (db) => {
    const id = await karyawanUji(db);
    const p = await passwordSementaraKaryawan(db, id, 'uji');
    await aturAkunKaryawan(db, id, false, 'uji');
    assert.deepEqual(await masukKaryawan(db, 'KUJI1', p.password), { ok: false, alasan: 'nonaktif' });
    await aturAkunKaryawan(db, id, true, 'uji');
    await db.query('UPDATE karyawan SET aktif = false WHERE id = $1', [id]);
    assert.deepEqual(await masukKaryawan(db, 'KUJI1', p.password), { ok: false, alasan: 'nonaktif' });
    await assert.rejects(passwordSementaraKaryawan(db, id, 'uji'), /tidak aktif/);
}));

test('akun yang belum dibuat tidak bisa dinonaktifkan', () => inTx(async (db) => {
    const id = await karyawanUji(db);
    await assert.rejects(aturAkunKaryawan(db, id, false, 'uji'), /belum dibuat/);
}));
