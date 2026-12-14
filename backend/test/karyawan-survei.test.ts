import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, test } from 'node:test';
import { createPool, withTx, type Db } from '../src/db.ts';
import { passwordSementaraKaryawan } from '../src/karyawan/akun.ts';
import {
    batalkanSurvei, daftarPerluSurvei, detailTugasKaryawan, GalatSurvei, hapusBerkasSurvei, kembalikanSurvei, simpanSurvei, terimaSurvei,
    tugasKaryawan, tugaskanSurvei, unggahBerkasSurvei,
} from '../src/karyawan/survei.ts';

const pool = createPool();
after(() => pool.end());

class Batal extends Error {}
const inTx = (fn: (db: Db) => Promise<void>) => withTx(pool, async (db) => { await fn(db); throw new Batal(); }).catch((e) => { if (!(e instanceof Batal)) throw e; });
const gagal = async (db: Db, fn: () => Promise<unknown>, pola: RegExp) => {
    await db.query('SAVEPOINT g'); await assert.rejects(fn(), (e) => e instanceof GalatSurvei && pola.test(e.message)); await db.query('ROLLBACK TO SAVEPOINT g');
};
const FOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2]);

/** Pengajuan beragunan (status P, tahap verifikasi), dua jenis berkas (satu wajib), dan karyawan dengan akun. */
async function siapkan(db: Db) {
    const anggota = (await db.query<{ id: string }>('SELECT id FROM anggota ORDER BY id LIMIT 1')).rows[0].id;
    const pengajuan = Number((await db.query(
        `INSERT INTO pengajuan_pinjaman (kd_anggota, anggota_id, jenis_kredit_id, rp_pinjaman_pokok, lama_angsuran, status)
         VALUES ('UJI', $1, (SELECT id FROM jenis_kredit ORDER BY pakai_agunan DESC, id LIMIT 1), 50000000, 24, 'P') RETURNING id`, [anggota])).rows[0].id);
    await db.query(`INSERT INTO pinjaman_agunan (pengajuan_id, alamat_agunan, tahap) VALUES ($1, 'Jl. Uji 1', 'verifikasi')`, [pengajuan]);
    const foto = Number((await db.query(`INSERT INTO survei_jenis_berkas (nama, tipe, wajib_bawaan) VALUES ('Uji depan', 'foto', true) RETURNING id`)).rows[0].id);
    const dok = Number((await db.query(`INSERT INTO survei_jenis_berkas (nama, tipe, wajib_bawaan) VALUES ('Uji PBB', 'dokumen', false) RETURNING id`)).rows[0].id);
    const kry = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI3', 'Surveyor Uji', 0) RETURNING id`)).rows[0].id);
    const lain = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI4', 'Lain Uji', 0) RETURNING id`)).rows[0].id);
    await passwordSementaraKaryawan(db, kry, 'uji');
    await passwordSementaraKaryawan(db, lain, 'uji');
    return { pengajuan, foto, dok, kry, lain };
}

test('survei: tugaskan, unggah, kirim ditolak bila berkas wajib kurang, kirim, kembalikan, terima mengisi nilai pasar', () => inTx(async (db) => {
    const s = await siapkan(db);
    const berkas = [{ id: s.foto, wajib: true }, { id: s.dok, wajib: false }];
    await gagal(db, () => tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: s.kry, batasWaktu: null, catatan: null, berkas: [] }, 'uji'), /minimal satu berkas/);
    await tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: s.kry, batasWaktu: '2026-12-31', catatan: 'Cek akses', berkas }, 'uji');
    await gagal(db, () => tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: s.lain, batasWaktu: null, catatan: null, berkas }, 'uji'), /sudah punya tugas/);
    assert.equal((await daftarPerluSurvei(db)).find((p) => Number(p.pengajuan_id) === s.pengajuan)?.status_tugas, 'ditugaskan');

    const [t] = await tugasKaryawan(db, s.kry);
    const tugasId = Number(t.id);
    assert.equal((await tugasKaryawan(db, s.lain)).length, 0);
    assert.equal(await detailTugasKaryawan(db, s.lain, tugasId), null, 'karyawan lain tidak melihat tugas ini');
    const rinci = await detailTugasKaryawan(db, s.kry, tugasId);
    assert.equal(rinci?.alamat_agunan, 'Jl. Uji 1');
    assert.ok(!('rp_pinjaman_pokok' in (rinci ?? {})), 'surveyor tidak melihat nominal pinjaman');

    await gagal(db, () => unggahBerkasSurvei(db, s.kry, { tugasId, jenisBerkasId: s.foto, isi: PDF, uuid: crypto.randomUUID() }), /harus foto/);
    await gagal(db, () => unggahBerkasSurvei(db, s.lain, { tugasId, jenisBerkasId: s.foto, isi: FOTO, uuid: crypto.randomUUID() }), /tidak ada/);
    const dataKirim = { tugasId, taksiran: 'Rp 150.000.000', dasar: 'Harga tetangga', kondisi: 'Baik' };
    await gagal(db, () => simpanSurvei(db, s.kry, dataKirim, true), /belum lengkap: Uji depan/);
    await unggahBerkasSurvei(db, s.kry, { tugasId, jenisBerkasId: s.dok, isi: PDF, uuid: crypto.randomUUID() });
    const uuid = crypto.randomUUID();
    await unggahBerkasSurvei(db, s.kry, { tugasId, jenisBerkasId: s.foto, isi: FOTO, uuid, lat: '-6.2', lng: '106.8' });
    await unggahBerkasSurvei(db, s.kry, { tugasId, jenisBerkasId: s.foto, isi: FOTO, uuid }); // unggah ulang: tidak dobel
    const r1 = await detailTugasKaryawan(db, s.kry, tugasId);
    assert.equal(r1?.status, 'dikerjakan');
    assert.equal(r1?.berkas.find((b) => Number(b.jenis_berkas_id) === s.foto)?.berkas.length, 1);

    await gagal(db, () => simpanSurvei(db, s.kry, { ...dataKirim, taksiran: '' }, true), /Taksiran/);
    assert.equal(await simpanSurvei(db, s.kry, { ...dataKirim, taksiran: '', dasar: '' }, false), 'Isian disimpan'); // draf boleh kosong
    await simpanSurvei(db, s.kry, dataKirim, true);
    const idBerkas = Number(r1!.berkas[0].berkas[0].id);
    await gagal(db, () => hapusBerkasSurvei(db, s.kry, idBerkas), /sudah dikirim/);

    await gagal(db, () => kembalikanSurvei(db, tugasId, '', 'admin'), /Catatan perbaikan/);
    await kembalikanSurvei(db, tugasId, 'Foto kurang jelas', 'admin');
    assert.equal((await detailTugasKaryawan(db, s.kry, tugasId))?.catatan_tinjau, 'Foto kurang jelas');
    await hapusBerkasSurvei(db, s.kry, idBerkas);
    await unggahBerkasSurvei(db, s.kry, { tugasId, jenisBerkasId: s.foto, isi: FOTO, uuid: crypto.randomUUID() });
    await simpanSurvei(db, s.kry, dataKirim, true);

    await terimaSurvei(db, tugasId, '140.000.000', null, 'admin');
    const a = (await db.query('SELECT nilai_pasar, nilai_maks_ltv, penilai, tgl_penilaian FROM pinjaman_agunan WHERE pengajuan_id = $1', [s.pengajuan])).rows[0];
    assert.equal(Number(a.nilai_pasar), 140_000_000);
    assert.equal(Number(a.nilai_maks_ltv), 84_000_000);
    assert.equal(a.penilai, 'Surveyor Uji');
    assert.ok(a.tgl_penilaian);
    await gagal(db, () => batalkanSurvei(db, tugasId, 'admin'), /sudah selesai/);
    // Setelah diterima, pengajuan boleh ditugaskan lagi (survei ulang).
    await tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: s.lain, batasWaktu: null, catatan: null, berkas }, 'uji');
}));

test('survei: batal membebaskan pengajuan, karyawan tanpa akun ditolak', () => inTx(async (db) => {
    const s = await siapkan(db);
    const berkas = [{ id: s.foto, wajib: true }];
    const tanpaAkun = Number((await db.query(`INSERT INTO karyawan (kode, nama, umk) VALUES ('KUJI5', 'Tanpa Akun', 0) RETURNING id`)).rows[0].id);
    await gagal(db, () => tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: tanpaAkun, batasWaktu: null, catatan: null, berkas }, 'uji'), /punya akun/);
    await tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: s.kry, batasWaktu: null, catatan: null, berkas }, 'uji');
    const tugasId = Number((await tugasKaryawan(db, s.kry))[0].id);
    await batalkanSurvei(db, tugasId, 'admin');
    assert.equal((await tugasKaryawan(db, s.kry)).length, 0);
    await gagal(db, () => unggahBerkasSurvei(db, s.kry, { tugasId, jenisBerkasId: s.foto, isi: FOTO, uuid: crypto.randomUUID() }), /tidak ada/);
    await tugaskanSurvei(db, { pengajuanId: s.pengajuan, karyawanId: s.lain, batasWaktu: null, catatan: null, berkas }, 'uji');
}));
