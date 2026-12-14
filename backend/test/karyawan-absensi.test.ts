import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPool, withTx, type Db } from '../src/db.ts';
import { passwordSementaraKaryawan } from '../src/karyawan/akun.ts';
import {
    absenHariIni, absenSelfie, GalatAbsenKaryawan, hapusFotoKedaluwarsa, jarakMeter, simpanLokasi, simpanPengaturanAbsen, tinjauAbsenKaryawan, ubahAbsenKaryawan,
} from '../src/karyawan/absensi.ts';

const pool = createPool();
after(() => pool.end());

class Batal extends Error {}
const inTx = (fn: (db: Db) => Promise<void>) => withTx(pool, async (db) => { await fn(db); throw new Batal(); }).catch((e) => { if (!(e instanceof Batal)) throw e; });
const gagal = async (db: Db, fn: () => Promise<unknown>, pola: RegExp) => {
    await db.query('SAVEPOINT g'); await assert.rejects(fn(), (e) => e instanceof GalatAbsenKaryawan && pola.test(e.message)); await db.query('ROLLBACK TO SAVEPOINT g');
};

const KANTOR = { lat: -6.2, lng: 106.8 };
const FOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
/** Karyawan uji dengan akun, satu lokasi kantor radius 100 m, jam masuk dan toleransi tertentu. */
async function siapkan(db: Db, jamMasuk = '23:59', toleransi = '0') {
    const id = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI2', 'Absen Uji', 0) RETURNING id`)).rows[0].id);
    await passwordSementaraKaryawan(db, id, 'uji');
    await db.query('DELETE FROM absensi_lokasi');
    await simpanPengaturanAbsen(db, { jamMasuk, toleransiMenit: toleransi, akurasiMaksM: '50', simpanFotoHari: '3' }, 'uji');
    return id;
}
const absen = (db: Db, karyawanId: number, x: Partial<{ lat: number; lng: number; akurasi: number; penanda: string; foto: Uint8Array }> = {}) =>
    absenSelfie(db, { karyawanId, lat: KANTOR.lat, lng: KANTOR.lng, akurasi: 10, foto: FOTO, penanda: 'hp-a', ...x });

test('jarak haversine', () => {
    assert.equal(jarakMeter(KANTOR.lat, KANTOR.lng, KANTOR.lat, KANTOR.lng), 0);
    const d = jarakMeter(-6.2, 106.8, -6.201, 106.8); // 0,001 derajat lintang = ±111 m
    assert.ok(d >= 110 && d <= 112, String(d));
});

test('selfie: tanpa lokasi, luar radius, kurang akurat, dan foto rusak ditolak', () => inTx(async (db) => {
    const id = await siapkan(db);
    await gagal(db, () => absen(db, id), /belum diatur/);
    await simpanLokasi(db, { nama: 'Kantor', lat: String(KANTOR.lat), lng: String(KANTOR.lng), radius: '100', aktif: true }, 'uji');
    await gagal(db, () => absen(db, id, { lat: -6.202 }), /di luar area absen: 22\d m dari Kantor \(batas 100 m\)/);
    await gagal(db, () => absen(db, id, { akurasi: 80 }), /kurang akurat/);
    await gagal(db, () => absen(db, id, { foto: new Uint8Array([1, 2, 3]) }), /Foto selfie/);
    await gagal(db, () => absen(db, id, { lat: Number.NaN }), /Lokasi tidak terbaca/);
    assert.equal(await absenHariIni(db, id), null);
}));

test('selfie: masuk, ulang cepat diabaikan, pulang; HP pertama terdaftar, HP lain bertanda', () => inTx(async (db) => {
    const id = await siapkan(db);
    await simpanLokasi(db, { nama: 'Kantor', lat: String(KANTOR.lat), lng: String(KANTOR.lng), radius: '100', aktif: true }, 'uji');
    const m = await absen(db, id, { lat: -6.2005 });
    assert.equal(m.jenis, 'masuk');
    assert.match(m.pesan, /^Masuk pukul \d\d:\d\d$/);
    const s = (await db.query('SELECT masuk_jarak_m, masuk_sumber, telat_menit, tanda FROM absensi_karyawan WHERE karyawan_id = $1', [id])).rows[0];
    assert.deepEqual([s.masuk_sumber, s.telat_menit, s.tanda], ['selfie', 0, []]);
    assert.ok(s.masuk_jarak_m > 50 && s.masuk_jarak_m < 60);
    assert.ok((await db.query('SELECT 1 FROM karyawan_akun WHERE karyawan_id = $1 AND perangkat_hash IS NOT NULL', [id])).rowCount);

    assert.equal((await absen(db, id)).jenis, 'sudah');
    await db.query("UPDATE absensi_karyawan SET masuk = masuk - interval '6 minutes' WHERE karyawan_id = $1", [id]);
    const p = await absen(db, id, { penanda: 'hp-b' });
    assert.equal(p.jenis, 'pulang');
    assert.match(p.pesan, /bukan HP terdaftar/);
    const t = (await db.query('SELECT tanda, pulang_sumber FROM absensi_karyawan WHERE karyawan_id = $1', [id])).rows[0];
    assert.deepEqual([t.tanda, t.pulang_sumber], [['perangkat_baru'], 'selfie']);
    assert.equal((await db.query('SELECT count(*)::int n FROM absensi_karyawan_foto f JOIN absensi_karyawan s ON s.id = f.absensi_id WHERE s.karyawan_id = $1', [id])).rows[0].n, 2);
    assert.equal((await absen(db, id)).jenis, 'sudah');
}));

test('telat dicatat bila lewat jam masuk + toleransi; koreksi admin menghitung ulang', () => inTx(async (db) => {
    const id = await siapkan(db, '00:00', '0');
    await simpanLokasi(db, { nama: 'Kantor', lat: String(KANTOR.lat), lng: String(KANTOR.lng), radius: '100', aktif: true }, 'uji');
    await absen(db, id);
    const r = (await db.query('SELECT id, telat_menit FROM absensi_karyawan WHERE karyawan_id = $1', [id])).rows[0];
    assert.ok(r.telat_menit > 0);
    await simpanPengaturanAbsen(db, { jamMasuk: '08:00', toleransiMenit: '10', akurasiMaksM: '50', simpanFotoHari: '3' }, 'uji');
    await ubahAbsenKaryawan(db, Number(r.id), '08:10', '');
    assert.equal((await db.query('SELECT telat_menit FROM absensi_karyawan WHERE id = $1', [r.id])).rows[0].telat_menit, 0);
    await ubahAbsenKaryawan(db, Number(r.id), '08:25', '17:00');
    const u = (await db.query('SELECT telat_menit, pulang_sumber FROM absensi_karyawan WHERE id = $1', [r.id])).rows[0];
    assert.deepEqual([u.telat_menit, u.pulang_sumber], [25, 'admin']);
    await gagal(db, () => ubahAbsenKaryawan(db, Number(r.id), '09:00', '08:00'), /sebelum jam masuk/);
}));

test('foto dihapus setelah lama simpan; bertanda ditahan sampai ditinjau', () => inTx(async (db) => {
    const id = await siapkan(db);
    await simpanLokasi(db, { nama: 'Kantor', lat: String(KANTOR.lat), lng: String(KANTOR.lng), radius: '100', aktif: true }, 'uji');
    await absen(db, id);
    const sid = Number((await db.query('SELECT id FROM absensi_karyawan WHERE karyawan_id = $1', [id])).rows[0].id);
    const ada = async () => (await db.query('SELECT count(*)::int n FROM absensi_karyawan_foto WHERE absensi_id = $1', [sid])).rows[0].n;
    await db.query("UPDATE absensi_karyawan_foto SET dibuat_pada = now() - interval '4 days' WHERE absensi_id = $1", [sid]);
    await db.query("UPDATE absensi_karyawan SET tanda = '{perangkat_baru}' WHERE id = $1", [sid]);
    await hapusFotoKedaluwarsa(db);
    assert.equal(await ada(), 1, 'bertanda belum ditinjau: ditahan');
    await tinjauAbsenKaryawan(db, sid, 'uji');
    await hapusFotoKedaluwarsa(db);
    assert.equal(await ada(), 1, 'baru ditinjau: lama simpan dihitung dari waktu tinjau');
    await db.query("UPDATE absensi_karyawan SET ditinjau_pada = now() - interval '4 days' WHERE id = $1", [sid]);
    await hapusFotoKedaluwarsa(db);
    assert.equal(await ada(), 0);
}));

test('pengaturan absensi divalidasi', () => inTx(async (db) => {
    await gagal(db, () => simpanPengaturanAbsen(db, { jamMasuk: '8:00', toleransiMenit: '10', akurasiMaksM: '50', simpanFotoHari: '3' }, 'uji'), /Jam masuk/);
    await gagal(db, () => simpanPengaturanAbsen(db, { jamMasuk: '08:00', toleransiMenit: '10', akurasiMaksM: '50', simpanFotoHari: '0' }, 'uji'), /Lama simpan/);
    await gagal(db, () => simpanLokasi(db, { nama: 'X', lat: '100', lng: '106', radius: '100', aktif: true }, 'uji'), /Latitude/);
    await gagal(db, () => simpanLokasi(db, { nama: 'X', lat: '-6', lng: '106', radius: '5', aktif: true }, 'uji'), /Radius/);
}));
