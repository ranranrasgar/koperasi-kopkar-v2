import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';
import { postJournal } from '../src/posting/journal.ts';
import { batalSimpanan } from '../src/posting/koreksi.ts';
import { bayarAngsuran, cairkanPinjaman } from '../src/posting/pinjaman.ts';
import { setorSimpanan } from '../src/posting/simpanan.ts';
import { alasanTerkunci, alasanTolakHapus, bacaJurnalUmum, hapusBarisJurnal, hapusJurnalUmum, hapusSemuaBarisKosong, postJurnalUmum, STATUS_PENYESUAIAN, tandaiPenyesuaian, ubahJurnalUmum } from '../src/posting/jurnal-umum.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test('No. Reff bawaan sama dengan nomor bukti dan bisa diganti; keterangan bukti tetap terbaca walau tiap baris punya keterangan', async () => {
    await inTx(async (db) => {
        const lines = [{ kodePerkiraan: '5.1.00.40', debit: 1000, deskripsi: 'Baris debit' }, { kodePerkiraan: '1.1.01.41', kredit: 1000, deskripsi: 'Baris kredit' }];
        const a = await postJurnalUmum(db, { tanggal: '2026-10-22', deskripsi: 'Keterangan bukti', opr: 'uji', lines });
        const b1 = await bacaJurnalUmum(db, a.nomorBukti);
        assert.equal(b1?.noReff, a.nomorBukti);
        assert.equal(b1?.deskripsi, 'Keterangan bukti');
        await ubahJurnalUmum(db, a.nomorBukti, { tanggal: '2026-10-22', deskripsi: 'Keterangan bukti', opr: 'uji', lines, noReff: ' REF-01 ' });
        assert.equal((await bacaJurnalUmum(db, a.nomorBukti))?.noReff, 'REF-01');
    });
});

test.after(() => pool.end());

test('jurnal umum: nomor JU baru, tahun berawalan JU, keterangan per baris, seimbang', async () => {
    await inTx(async (db) => {
        const res = await postJurnalUmum(db, { tanggal: '2026-10-22', deskripsi: 'Beban listrik', opr: 'uji', lines: [
            { kodePerkiraan: '5.1.00.95', debit: '251500', deskripsi: 'BEBAN LISTRIK OKTOBER' },
            { kodePerkiraan: '1.1.01.21', kredit: '251500' },
        ] });
        assert.match(res.nomorBukti, /^JU\/261022\/\d+$/);
        const rows = (await db.query(`SELECT tahun, deskripsi, debit_jurnalumum d, kredit_jurnalumum k, sumber_tipe, sumber_id, sumber_proses
            FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan`, [res.nomorBukti])).rows;
        assert.deepEqual(rows, [
            { tahun: 'JU261022', deskripsi: 'BEBAN LISTRIK OKTOBER', d: '251500.0000', k: '0.0000', sumber_tipe: 'jurnal', sumber_id: null, sumber_proses: 'manual' },
            { tahun: 'JU261022', deskripsi: 'Beban listrik', d: '0.0000', k: '251500.0000', sumber_tipe: 'jurnal', sumber_id: null, sumber_proses: 'manual' },
        ]);
        // Nomor sequence selalu di atas nomor JU lama, jadi tidak menimpa jurnal desktop.
        const maxLama = (await db.query(`SELECT MAX(substring(nomor_bukti FROM '[0-9]+$')::bigint) m FROM jurnal_umum
            WHERE nomor_bukti LIKE 'JU/%' AND sumber_tipe IS NULL`)).rows[0].m;
        assert.ok(Number(res.nomorBukti.split('/')[2]) > Number(maxLama));
    });
});

test('jurnal umum: tidak seimbang dan tanpa keterangan ditolak', async () => {
    await inTx(async (db) => {
        await db.query('SAVEPOINT a');
        await assert.rejects(postJurnalUmum(db, { tanggal: '2026-10-22', deskripsi: 'x', opr: 'uji', lines: [
            { kodePerkiraan: '5.1.00.95', debit: 100 }, { kodePerkiraan: '1.1.01.21', kredit: 90 }] }), /tidak seimbang/);
        await db.query('ROLLBACK TO a');
        await assert.rejects(postJurnalUmum(db, { tanggal: '2026-10-22', deskripsi: ' ', opr: 'uji', lines: [] }), /wajib diisi/);
    });
});

test('jurnal umum: baca, ubah, hapus', async () => {
    await inTx(async (db) => {
        const a = await postJurnalUmum(db, { tanggal: '2031-04-01', deskripsi: 'Awal', opr: 'uji', lines: [
            { kodePerkiraan: '5.1.00.95', debit: '600', deskripsi: 'baris sendiri' }, { kodePerkiraan: '5.1.00.95', debit: '400' }, { kodePerkiraan: '1.1.01.21', kredit: '1000' }] });
        const b = await bacaJurnalUmum(db, a.nomorBukti);
        assert.equal(b?.deskripsi, 'Awal');
        assert.equal(b?.terkunci, null);
        assert.deepEqual(b?.baris.map((x) => [x.kodePerkiraan, Number(x.debit), Number(x.kredit), x.deskripsi]),
            [['5.1.00.95', 600, 0, 'baris sendiri'], ['5.1.00.95', 400, 0, 'Awal'], ['1.1.01.21', 0, 1000, 'Awal']]);
        await ubahJurnalUmum(db, a.nomorBukti, { tanggal: '2031-04-01', deskripsi: 'Diubah', opr: 'uji', lines: [
            { kodePerkiraan: '5.1.00.95', debit: '700' }, { kodePerkiraan: '1.1.01.21', kredit: '700' }] });
        assert.equal(Number((await bacaJurnalUmum(db, a.nomorBukti))?.baris[0].debit), 700);
        await db.query('SAVEPOINT a');
        await assert.rejects(ubahJurnalUmum(db, a.nomorBukti, { tanggal: '2031-04-02', deskripsi: 'x', opr: 'uji', lines: [] }), /Tanggal jurnal tidak bisa diubah/);
        await db.query('ROLLBACK TO a');
        await hapusJurnalUmum(db, a.nomorBukti);
        assert.equal(await bacaJurnalUmum(db, a.nomorBukti), null);
    });
});

test('bukti dari transaksi lain (bukan JU/JP/BB) bisa diubah dan dihapus; asal transaksinya tetap', async () => {
    await inTx(async (db) => {
        const nomor = 'SMPK-3104-999001';
        await postJournal(db, { nomorBukti: nomor, tanggal: '2031-04-01', deskripsi: 'Setoran', opr: 'uji', sumberTipe: 'simpanan', sumberId: 77, tahunPrefix: 'SMPK', sumberProses: 'sistem_potongan',
            lines: [{ kodePerkiraan: '1.1.01.21', debit: '1000' }, { kodePerkiraan: '5.1.00.95', kredit: '1000' }] });
        assert.equal(alasanTerkunci(nomor), null);
        assert.match(alasanTerkunci('TBT/251231/001') ?? '', /tutup buku/);
        assert.equal((await bacaJurnalUmum(db, nomor))?.terkunci, null);
        await ubahJurnalUmum(db, nomor, { tanggal: '2031-04-01', deskripsi: 'Setoran koreksi', opr: 'uji',
            lines: [{ kodePerkiraan: '1.1.01.21', debit: '1500' }, { kodePerkiraan: '5.1.00.95', kredit: '1500' }] });
        const baris = (await db.query('SELECT tahun, sumber_tipe, sumber_id::text sid, sumber_proses, debit_jurnalumum d FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [nomor])).rows;
        assert.deepEqual(baris.map((r) => [r.tahun, r.sumber_tipe, r.sid, r.sumber_proses, Number(r.d)]), [['SMPK310401', 'simpanan', '77', 'sistem_potongan', 1500], ['SMPK310401', 'simpanan', '77', 'sistem_potongan', 0]]);
        await hapusJurnalUmum(db, nomor);
        assert.equal(await bacaJurnalUmum(db, nomor), null);
    });
});

test('jurnal penyesuaian: nomor JP, status Penyesuaian, ubah mempertahankan penanda, tandai/kembalikan JU, hapus', async () => {
    await inTx(async (db) => {
        const lines = [{ kodePerkiraan: '5.1.00.40', debit: '3378101' }, { kodePerkiraan: '1.2.00.20', kredit: '3378101' }];
        const jp = await postJurnalUmum(db, { tanggal: '2026-10-31', deskripsi: 'Penyusutan Oktober', opr: 'uji', lines, penyesuaian: true });
        assert.match(jp.nomorBukti, /^JP\/261031\/\d+$/);
        const baris = (await db.query('SELECT tahun, status, sumber_tipe FROM jurnal_umum WHERE nomor_bukti = $1', [jp.nomorBukti])).rows;
        assert.deepEqual(baris, [{ tahun: 'JP261031', status: STATUS_PENYESUAIAN, sumber_tipe: 'penyesuaian' }, { tahun: 'JP261031', status: STATUS_PENYESUAIAN, sumber_tipe: 'penyesuaian' }]);
        const b = await bacaJurnalUmum(db, jp.nomorBukti);
        assert.equal(b?.penyesuaian, true);
        assert.equal(b?.terkunci, null);

        // Ubah: nomor dan penanda tetap.
        await ubahJurnalUmum(db, jp.nomorBukti, { tanggal: '2026-10-31', deskripsi: 'Penyusutan Oktober (koreksi)', opr: 'uji',
            lines: [{ kodePerkiraan: '5.1.00.40', debit: '4000000' }, { kodePerkiraan: '1.2.00.20', kredit: '4000000' }] });
        const sesudah = await bacaJurnalUmum(db, jp.nomorBukti);
        assert.equal(sesudah?.penyesuaian, true);
        assert.equal(Number(sesudah?.baris[0].debit), 4000000);
        assert.equal((await db.query('SELECT count(*)::int n FROM jurnal_umum WHERE nomor_bukti = $1', [jp.nomorBukti])).rows[0].n, 2);

        // JU biasa bukan penyesuaian; bisa ditandai dan dikembalikan; JP tidak bisa ditandai.
        const ju = await postJurnalUmum(db, { tanggal: '2026-10-31', deskripsi: 'Beban', opr: 'uji', lines });
        assert.equal((await bacaJurnalUmum(db, ju.nomorBukti))?.penyesuaian, false);
        await tandaiPenyesuaian(db, ju.nomorBukti, true);
        assert.equal((await bacaJurnalUmum(db, ju.nomorBukti))?.penyesuaian, true);
        await ubahJurnalUmum(db, ju.nomorBukti, { tanggal: '2026-10-31', deskripsi: 'Beban 2', opr: 'uji', lines });
        assert.equal((await bacaJurnalUmum(db, ju.nomorBukti))?.penyesuaian, true, 'penanda tetap setelah diubah');
        await tandaiPenyesuaian(db, ju.nomorBukti, false);
        assert.equal((await bacaJurnalUmum(db, ju.nomorBukti))?.penyesuaian, false);
        await assert.rejects(tandaiPenyesuaian(db, jp.nomorBukti, false), /hanya jurnal umum JU/);

        // Daftar penyesuaian hanya memuat JP (dan JU yang ditandai), dan hapus berfungsi.
        assert.equal((await db.query("SELECT count(*)::int n FROM jurnal_umum WHERE nomor_bukti = $1 AND status = 'Penyesuaian'", [jp.nomorBukti])).rows[0].n, 2);
        await hapusJurnalUmum(db, jp.nomorBukti);
        assert.equal(await bacaJurnalUmum(db, jp.nomorBukti), null);
    });
});

test('alasanTerkunci: JP/ boleh diubah seperti JU/', () => {
    assert.equal(alasanTerkunci('JP/261031/1'), null);
});

test('hapus satu baris: baris nol terhapus, baris bernilai yang membuat tidak seimbang ditolak, baris penyebab selisih bisa dihapus', async () => {
    await inTx(async (db) => {
        const a = await postJurnalUmum(db, { tanggal: '2031-04-01', deskripsi: 'Uji baris', opr: 'uji', lines: [
            { kodePerkiraan: '5.1.00.95', debit: 600 }, { kodePerkiraan: '5.1.00.95', debit: 400 }, { kodePerkiraan: '1.1.01.21', kredit: 1000 }] });
        const baris = async () => (await db.query('SELECT urutan, debit_jurnalumum::float d, kredit_jurnalumum::float k FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [a.nomorBukti])).rows;
        const [b1, b2, b3] = await baris();
        await db.query('UPDATE jurnal_umum SET debit_jurnalumum = 0 WHERE urutan = $1', [b2.urutan]);
        await db.query('UPDATE jurnal_umum SET kredit_jurnalumum = 600 WHERE urutan = $1', [b3.urutan]);
        assert.equal(await hapusBarisJurnal(db, Number(b2.urutan)), a.nomorBukti);
        assert.equal((await baris()).length, 2);
        await db.query('SAVEPOINT a');
        await assert.rejects(hapusBarisJurnal(db, Number(b1.urutan)), /tidak seimbang/);
        await db.query('ROLLBACK TO a');
        await db.query('UPDATE jurnal_umum SET kredit_jurnalumum = 0, debit_jurnalumum = 50 WHERE urutan = $1', [b3.urutan]);
        await db.query('UPDATE jurnal_umum SET debit_jurnalumum = 0 WHERE urutan = $1', [b1.urutan]);
        await hapusBarisJurnal(db, Number(b3.urutan));
        assert.equal((await baris()).length, 1);
        await assert.rejects(hapusBarisJurnal(db, 0), /tidak ditemukan/);
    });
});

test('hapus semua baris kosong: hanya baris nol tanpa akun COA, baris berisi utuh', async () => {
    await inTx(async (db) => {
        const a = await postJurnalUmum(db, { tanggal: '2031-04-01', deskripsi: 'Uji kosong', opr: 'uji', lines: [
            { kodePerkiraan: '5.1.00.95', debit: 600 }, { kodePerkiraan: '5.1.00.95', debit: 400 }, { kodePerkiraan: '1.1.01.21', kredit: 600 }] .concat([{ kodePerkiraan: '1.1.01.21', kredit: 400 }] as never[]) });
        const b = (await db.query('SELECT urutan FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan', [a.nomorBukti])).rows;
        await db.query("UPDATE jurnal_umum SET debit_jurnalumum = 0, kode_perkiraan = '0' WHERE urutan = $1", [b[1].urutan]);
        await db.query("UPDATE jurnal_umum SET kredit_jurnalumum = 0, kode_perkiraan = '0' WHERE urutan = $1", [b[3].urutan]);
        await db.query("UPDATE jurnal_umum SET debit_jurnalumum = 0 WHERE urutan = $1", [b[0].urutan]);
        assert.deepEqual(await hapusSemuaBarisKosong(db, '2031-04-01', '2031-04-01'), { dihapus: 2, dilewati: 0 });
        assert.equal((await db.query('SELECT 1 FROM jurnal_umum WHERE nomor_bukti = $1', [a.nomorBukti])).rowCount, 2);
    });
});

test('jurnal manual menolak akun induk, tetapi jurnal lama yang memakainya tetap bisa diubah', async () => {
    await inTx(async (db) => {
        const lawan = { kodePerkiraan: '1.1.01.21', kredit: 1000 };
        await db.query('SAVEPOINT a');
        await assert.rejects(postJurnalUmum(db, { tanggal: '2031-04-01', deskripsi: 'Uji', opr: 'uji', lines: [{ kodePerkiraan: '5.1.00.00', debit: 1000 }, lawan] }), /akun induk/);
        await db.query('ROLLBACK TO a');
        const a = await postJurnalUmum(db, { tanggal: '2031-04-01', deskripsi: 'Uji', opr: 'uji', lines: [{ kodePerkiraan: '5.1.00.95', debit: 1000 }, lawan] });
        await db.query("UPDATE jurnal_umum SET kode_perkiraan = '5.1.00.00' WHERE nomor_bukti = $1 AND debit_jurnalumum > 0", [a.nomorBukti]);
        await ubahJurnalUmum(db, a.nomorBukti, { tanggal: '2031-04-01', deskripsi: 'Ubah', opr: 'uji', lines: [{ kodePerkiraan: '5.1.00.00', debit: 1000 }, lawan] });
        await db.query('SAVEPOINT b');
        await assert.rejects(ubahJurnalUmum(db, a.nomorBukti, { tanggal: '2031-04-01', deskripsi: 'Ubah', opr: 'uji', lines: [{ kodePerkiraan: '5.0.00.00', debit: 1000 }, lawan] }), /akun induk/);
        await db.query('ROLLBACK TO b');
    });
});

test('jurnal transaksi yang masih ada tidak bisa dihapus; pasangan batal terkunci untuk ubah dan hapus', async () => {
    const a = (await pool.query("SELECT kode_agt FROM anggota WHERE aktif ORDER BY id LIMIT 1")).rows[0].kode_agt;
    await inTx(async (db) => {
        const kas = (await db.query("SELECT id FROM perkiraan WHERE kode_perkiraan = '1.1.01.41'")).rows[0].id;
        const gagal = async (fn: () => Promise<unknown>, pola: RegExp) => {
            await db.query('SAVEPOINT g'); await assert.rejects(fn(), pola); await db.query('ROLLBACK TO SAVEPOINT g');
        };
        const { noBukti } = await setorSimpanan(db, { kodeAgt: a, jenisSimpanan: '03', tanggal: '2026-11-06', jumlah: 50000, kasPerkiraanId: kas, opr: 'uji' });
        assert.match(await alasanTolakHapus(db, noBukti) ?? '', /Batal Transaksi/);
        assert.equal(await alasanTolakHapus(db, 'JU/261106/1'), null, 'jurnal manual selalu boleh');
        await gagal(() => hapusJurnalUmum(db, noBukti), /Batal Transaksi/);
        const baris = (await db.query('SELECT urutan FROM jurnal_umum WHERE nomor_bukti = $1 ORDER BY urutan LIMIT 1', [noBukti])).rows[0];
        await gagal(() => hapusBarisJurnal(db, Number(baris.urutan)), /Batal Transaksi/);
        assert.equal((await bacaJurnalUmum(db, noBukti))?.terkunci, null, 'sebelum batal masih boleh diubah');

        const r = await batalSimpanan(db, { noBukti, tanggal: '2026-11-06', alasan: 'Salah input nominal setoran', opr: 'uji' });
        for (const no of [noBukti, r.noBukti]) {
            assert.match((await bacaJurnalUmum(db, no))?.terkunci ?? '', /pembatalan/);
            await gagal(() => hapusJurnalUmum(db, no), /pembatalan/);
            await gagal(() => ubahJurnalUmum(db, no, { tanggal: '2026-11-06', deskripsi: 'x', opr: 'uji',
                lines: [{ kodePerkiraan: '1.1.01.41', debit: '1' }, { kodePerkiraan: '5.1.00.95', kredit: '1' }] }), /pembatalan/);
        }
    });
});

test('ubahJurnalUmum menyelaraskan kas_perkiraan_id di rincian pinjaman dan simpanan', async () => {
    const a = (await pool.query('SELECT kode_agt FROM anggota WHERE aktif AND rp_grade >= 1000000 ORDER BY id LIMIT 1')).rows[0].kode_agt;
    await inTx(async (db) => {
        const kas = Object.fromEntries((await db.query<{ id: string; kode_perkiraan: string }>(
            "SELECT id, kode_perkiraan FROM perkiraan WHERE kode_perkiraan IN ('1.1.01.31', '1.1.01.41')")).rows.map((r) => [r.kode_perkiraan, r.id]));
        const c = await cairkanPinjaman(db, { kodeAgt: a, kodeKredit: 'C01', tglPinjaman: '2026-11-06', pokok: 1000000, lama: 6, kasPerkiraanId: kas['1.1.01.31'], opr: 'uji' });
        const angs = await bayarAngsuran(db, { noPinjaman: c.noPinjaman, tanggal: '2026-11-10', kasPerkiraanId: kas['1.1.01.31'], opr: 'uji' });
        const simp = await setorSimpanan(db, { kodeAgt: a, jenisSimpanan: '03', tanggal: '2026-11-10', jumlah: 50000, kasPerkiraanId: kas['1.1.01.31'], opr: 'uji' });

        for (const no of [angs.noBukti, simp.noBukti]) {
            const j = await bacaJurnalUmum(db, no);
            assert.ok(j);
            await ubahJurnalUmum(db, no, {
                tanggal: j.tanggal, deskripsi: j.deskripsi, noReff: j.noReff, opr: 'uji',
                lines: j.baris.map((b) => ({
                    kodePerkiraan: b.kodePerkiraan === '1.1.01.31' ? '1.1.01.41' : b.kodePerkiraan,
                    debit: b.debit, kredit: b.kredit, deskripsi: b.deskripsi,
                })),
            });
        }
        assert.equal((await db.query('SELECT kas_perkiraan_id FROM pinjaman_tunai_rincian WHERE no_bukti = $1', [angs.noBukti])).rows[0].kas_perkiraan_id, kas['1.1.01.41']);
        assert.equal((await db.query('SELECT kas_perkiraan_id FROM simpanan WHERE no_bukti = $1', [simp.noBukti])).rows[0].kas_perkiraan_id, kas['1.1.01.41']);
    });
});
