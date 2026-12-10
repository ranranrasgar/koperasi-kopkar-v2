import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';
import { importKaryawanMattel, parseTanggalExcel, petakanBarisKaryawan } from '../src/anggota/karyawan-mattel-import.ts';
import { bacaCsv } from '../src/xlsx-baca.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test.after(() => pool.end());

test('parseTanggalExcel dan bacaCsv memetakan format tanggal serta pemisah titik koma', () => {
    assert.equal(parseTanggalExcel('2024-05-10'), '2024-05-10');
    assert.equal(parseTanggalExcel('10/05/2024'), '2024-05-10');
    assert.equal(parseTanggalExcel('45422'), '2024-05-10'); // serial Excel 2024-05-10

    const matriks = bacaCsv('NIK;Nama;Departemen;Tgl Masuk\n999001;BUDI;PROD;10/05/2024\n');
    const baris = petakanBarisKaryawan(matriks);
    assert.equal(baris.length, 1);
    assert.equal(baris[0].nik, '999001');
    assert.equal(baris[0].nama, 'BUDI');
    assert.equal(baris[0].joindate, '2024-05-10');
});

test('importKaryawanMattel: tambah baru, update jika berubah, lewati jika sama', async () => {
    await inTx(async (db) => {
        const lama = (await db.query<{ nik: string; nama: string; grade: string; deptname: string }>(
            'SELECT nik, nama, grade, deptname FROM karyawan_mattel ORDER BY id LIMIT 1')).rows[0];
        assert.ok(lama, 'perlu minimal 1 baris karyawan_mattel');

        const hasil = await importKaryawanMattel(db, [
            // 1. Sama persis -> masuk hitungan sama
            { nik: lama.nik, nama: lama.nama, grade: lama.grade, deptname: lama.deptname },
            // 2. Baru -> ditambah
            { nik: 'UJI999888', plant: 'PTMW', nama: 'KARYAWAN UJI BARU', grade: 'M07', deptname: 'QA', sts: 'No Staff' },
        ]);
        assert.deepEqual(hasil, { total: 2, ditambah: 1, diubah: 0, sama: 1 });

        // 3. Update baris baru (ubah grade & no_rek, biarkan deptname kosong -> deptname lama tetap)
        const hasil2 = await importKaryawanMattel(db, [
            { nik: 'UJI999888', nama: 'KARYAWAN UJI BARU', grade: 'S07', no_rek: '1234567890' },
        ]);
        assert.deepEqual(hasil2, { total: 1, ditambah: 0, diubah: 1, sama: 0 });

        const cek = (await db.query<{ grade: string; deptname: string; no_rek: string }>(
            "SELECT grade, deptname, no_rek FROM karyawan_mattel WHERE nik = 'UJI999888'")).rows[0];
        assert.equal(cek.grade, 'S07');
        assert.equal(cek.deptname, 'QA');
        assert.equal(cek.no_rek, '1234567890');
    });
});
