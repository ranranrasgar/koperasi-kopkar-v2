import test from 'node:test';
import assert from 'node:assert/strict';
import { angsuranAnuitas, hitungJadwalAnuitas } from '../src/posting/anuitas.ts';

test('anuitas 1%/bulan cocok dengan tabel simulasi MJS Sejahtera', () => {
    // Plafon 50 jt: 36 bln = 1.660.715, 48 bln = 1.316.692, 60 bln = 1.112.222
    assert.equal(angsuranAnuitas(50_000_000, 1, 36), 1_660_715);
    assert.equal(angsuranAnuitas(50_000_000, 1, 48), 1_316_692);
    assert.equal(angsuranAnuitas(50_000_000, 1, 60), 1_112_222);

    // Plafon 75 jt: 36 bln = 2.491.073, 48 bln = 1.975.038, 60 bln = 1.668.334
    assert.equal(angsuranAnuitas(75_000_000, 1, 36), 2_491_073);
    assert.equal(angsuranAnuitas(75_000_000, 1, 48), 1_975_038);
    assert.equal(angsuranAnuitas(75_000_000, 1, 60), 1_668_334);

    // Plafon 100 jt: 36 bln = 3.321.431, 48 bln = 2.633.384, 60 bln = 2.224.445
    assert.equal(angsuranAnuitas(100_000_000, 1, 36), 3_321_431);
    assert.equal(angsuranAnuitas(100_000_000, 1, 48), 2_633_384);
    assert.equal(angsuranAnuitas(100_000_000, 1, 60), 2_224_445);
});

test('hitungJadwalAnuitas: pokok naik, jasa turun, sisa pokok akhir tepat 0', () => {
    const j = hitungJadwalAnuitas(50_000_000, 1, 36);
    assert.equal(j.baris.length, 36);
    assert.equal(j.totalPokok, 50_000_000);
    assert.equal(j.baris[0].jasa, 500_000);
    assert.equal(j.baris[0].pokok, 1_160_715);
    assert.ok(j.baris[1].pokok > j.baris[0].pokok, 'porsi pokok naik tiap bulan');
    assert.ok(j.baris[1].jasa < j.baris[0].jasa, 'porsi jasa turun tiap bulan');
    assert.equal(j.baris.at(-1)?.sisaPokok, 0);
});
