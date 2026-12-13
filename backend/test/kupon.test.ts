import test from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx, type Db } from '../src/db.ts';

const pool = createPool();
const ROLLBACK = new Error('rollback-uji');
const inTx = async (fn: (db: Db) => Promise<void>) => {
    await assert.rejects(withTx(pool, async (db) => { await fn(db); throw ROLLBACK; }), (e) => e === ROLLBACK);
};
test.after(() => pool.end());

test('tabel kupon terpasang', async () => {
    const r = await pool.query(`SELECT to_regclass('kupon_program') AS p, to_regclass('kupon_sesi') AS s, to_regclass('kupon') AS k`);
    assert.ok(r.rows[0].p && r.rows[0].s && r.rows[0].k);
});

// ---------- Task 2: program, sesi, saring dan bagi ----------
import { batalBukti } from '../src/posting/koreksi.ts';
import { hapusProgram, KuponSalah, saringDanBagi, simpanProgram, simpanSesi, type IsianProgram, type IsianSesi } from '../src/kupon.ts';

const BULAN = { dari: '2026-11-01', sampai: '2026-11-30' };
const program = (x: Partial<IsianProgram> = {}): IsianProgram => ({
    nama: 'Uji Kupon', hadiah: 'Paket sembako', tglDari: BULAN.dari, tglSampai: BULAN.sampai, tglKedaluwarsa: '2026-12-31',
    syarat: { sumber: [], plafonMin: null, statusStaff: null }, aturanUrut: 'nama', ...x,
});
const sesi = (x: Partial<IsianSesi> = {}): IsianSesi => ({
    nama: 'Sesi 1', tanggal: '2026-12-20', jamMulai: '08:00', jamSelesai: '12:00', lokasi: 'Aula', warna: 'hijau', kuota: 1000, urut: 1, ...x,
});
const kuponDari = async (db: Db, programId: number) => (await db.query(
    `SELECT k.anggota_id::int AS anggota, k.sesi_id::int AS sesi, a.nama FROM kupon k JOIN anggota a ON a.id = k.anggota_id
      WHERE k.program_id = $1 ORDER BY k.id`, [programId])).rows as { anggota: number; sesi: number | null; nama: string }[];

/** Anggota aktif yang punya pinjaman tunai tidak dibatalkan dalam rentang (pembanding sederhana untuk saringan). */
const harapan = async (db: Db, dari: string, sampai: string) => new Set((await db.query(
    `SELECT DISTINCT a.id::int AS id FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id
      WHERE p.tgl_pinjaman BETWEEN $1 AND $2 AND a.aktif AND a.tgl_keluar IS NULL
        AND NOT EXISTS (SELECT 1 FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = p.id HAVING SUM(r.kredit_pokok) <= 0)
     UNION SELECT DISTINCT a.id::int FROM kpr k JOIN anggota a ON a.id = k.anggota_id
      WHERE k.tgl_pinjaman BETWEEN $1 AND $2 AND a.aktif AND a.tgl_keluar IS NULL`, [dari, sampai])).rows.map((r) => r.id as number));

test('saring: hanya pinjaman cair dalam periode, inklusif tgl_dari dan tgl_sampai', async () => {
    await inTx(async (db) => {
        const hari = (await db.query(`SELECT tgl_pinjaman AS t FROM pinjaman_tunai WHERE tgl_pinjaman BETWEEN $1 AND $2
            GROUP BY 1 HAVING count(*) >= 2 ORDER BY 1 LIMIT 1`, [BULAN.dari, BULAN.sampai])).rows[0].t as string;
        const id = await simpanProgram(db, program({ tglDari: hari, tglSampai: hari }), 'uji');
        await simpanSesi(db, id, sesi());
        const h = await saringDanBagi(db, id);
        const ada = new Set((await kuponDari(db, id)).map((k) => k.anggota));
        assert.deepEqual(ada, await harapan(db, hari, hari));
        assert.equal(h.lolos, ada.size);
        assert.equal(h.tanpaSesi, 0);
    });
});

test('saring: 2 pinjaman dalam periode tetap 1 kupon', async () => {
    await inTx(async (db) => {
        const id = await simpanProgram(db, program(), 'uji');
        await simpanSesi(db, id, sesi());
        await saringDanBagi(db, id);
        const dobel = await db.query('SELECT anggota_id FROM kupon WHERE program_id = $1 GROUP BY 1 HAVING count(*) > 1', [id]);
        assert.equal(dobel.rowCount, 0);
        const punya2 = (await db.query(`SELECT p.anggota_id::int AS id FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id
            WHERE p.tgl_pinjaman BETWEEN $1 AND $2 AND a.aktif AND a.tgl_keluar IS NULL GROUP BY 1 HAVING count(*) > 1 LIMIT 1`,
            [BULAN.dari, BULAN.sampai])).rows[0]?.id;
        if (punya2) assert.ok((await kuponDari(db, id)).some((k) => k.anggota === punya2));
    });
});

test('saring: pinjaman yang pencairannya dibatalkan tidak lolos', async () => {
    await inTx(async (db) => {
        const DES = { dari: '2026-12-01', sampai: '2026-12-31' };
        // Pinjaman tunai tanpa angsuran, satu-satunya pinjaman anggotanya di bulan itu.
        const p = (await db.query(`SELECT p.no_pinjaman, p.anggota_id::int AS anggota, p.tgl_pinjaman AS t FROM pinjaman_tunai p JOIN anggota a ON a.id = p.anggota_id
            WHERE p.tgl_pinjaman BETWEEN $1 AND $2 AND a.aktif AND a.tgl_keluar IS NULL AND p.jml_cicilan = 0
              AND NOT EXISTS (SELECT 1 FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = p.id AND r.angsuran_ke > 0)
              AND EXISTS (SELECT 1 FROM pinjaman_tunai_rincian r WHERE r.pinjaman_tunai_id = p.id)
              AND (SELECT count(*) FROM pinjaman_tunai q WHERE q.anggota_id = p.anggota_id AND q.tgl_pinjaman BETWEEN $1 AND $2) = 1
              AND NOT EXISTS (SELECT 1 FROM kpr k WHERE k.anggota_id = p.anggota_id AND k.tgl_pinjaman BETWEEN $1 AND $2)
            ORDER BY p.id DESC`, [DES.dari, DES.sampai])).rows;
        let dibatal: number | null = null;
        for (const x of p) {
            await db.query('SAVEPOINT coba');
            try {
                await batalBukti(db, { noBukti: x.no_pinjaman, tanggal: x.t, alasan: 'uji kupon anggota', opr: 'uji' });
                dibatal = x.anggota; break;
            } catch { await db.query('ROLLBACK TO SAVEPOINT coba'); }
        }
        assert.notEqual(dibatal, null, "data uji harus punya pinjaman yang bisa dibatalkan");
        const id = await simpanProgram(db, program({ tglDari: DES.dari, tglSampai: DES.sampai }), 'uji');
        await simpanSesi(db, id, sesi());
        await saringDanBagi(db, id);
        assert.ok(!(await kuponDari(db, id)).some((k) => k.anggota === dibatal));
    });
});

test('saring: syarat sumber dan plafon minimal', async () => {
    await inTx(async (db) => {
        const id = await simpanProgram(db, program({ syarat: { sumber: ['KOPERASI'], plafonMin: 10_000_000, statusStaff: null } }), 'uji');
        await simpanSesi(db, id, sesi());
        await saringDanBagi(db, id);
        const salah = await db.query(`SELECT k.anggota_id FROM kupon k WHERE k.program_id = $1 AND NOT EXISTS (
            SELECT 1 FROM pinjaman_tunai p JOIN jenis_kredit j ON j.id = p.jenis_kredit_id
             WHERE p.anggota_id = k.anggota_id AND p.tgl_pinjaman BETWEEN $2 AND $3 AND j.group_pinjaman = 'KOPERASI' AND p.rp_pinjaman_pokok >= 10000000)`,
            [id, BULAN.dari, BULAN.sampai]);
        assert.equal(salah.rowCount, 0);
        assert.ok((await kuponDari(db, id)).length > 0);
    });
});

test('bagi: kuota 2+3 untuk 7 lolos → 2, 3, tanpaSesi 2, urut nama', async () => {
    await inTx(async (db) => {
        // Periode terpendek di bulan itu dengan tepat 7 anggota lolos dicari dengan melebarkan dari tanggal 1.
        let id = 0, h = { lolos: 0, tanpaSesi: 0 };
        const s: number[] = [];
        for (let akhir = 1; akhir <= 30 && h.lolos < 7; akhir++) {
            if (id) await hapusProgram(db, id);
            id = await simpanProgram(db, program({ tglSampai: `2026-11-${String(akhir).padStart(2, '0')}` }), 'uji');
            s.length = 0;
            s.push(await simpanSesi(db, id, sesi({ kuota: 2, urut: 1 })), await simpanSesi(db, id, sesi({ nama: 'Sesi 2', kuota: 3, urut: 2 })));
            h = await saringDanBagi(db, id);
        }
        assert.ok(h.lolos >= 7);
        assert.equal(h.tanpaSesi, h.lolos - 5);
        const k = await kuponDari(db, id);
        const urutNama = (await db.query(`SELECT k.anggota_id::int AS a FROM kupon k JOIN anggota n ON n.id = k.anggota_id
            WHERE k.program_id = $1 ORDER BY n.nama, n.id`, [id])).rows.map((r) => r.a);
        const sesiDari = new Map(k.map((x) => [x.anggota, x.sesi]));
        assert.deepEqual(urutNama.map((a) => sesiDari.get(a)), [s[0], s[0], s[1], s[1], s[1], ...Array(h.lolos - 5).fill(null)]);
    });
});

test('program terbit tidak bisa diubah atau disaring ulang', async () => {
    await inTx(async (db) => {
        const id = await simpanProgram(db, program(), 'uji');
        await db.query(`UPDATE kupon_program SET status = 'terbit' WHERE id = $1`, [id]);
        await assert.rejects(saringDanBagi(db, id), KuponSalah);
        await assert.rejects(simpanProgram(db, program({ id }), 'uji'), KuponSalah);
        await assert.rejects(hapusProgram(db, id), KuponSalah);
    });
});

// ---------- Task 3: geser, keluarkan, tambah manual, terbit, selesai, batal ----------
import { batalkanProgram, geserKupon, keluarkanKupon, selesaikanProgram, tambahManual, terbitkan } from '../src/kupon.ts';

/** Program November dengan dua sesi besar, sudah disaring. */
const siapkan = async (db: Db) => {
    const id = await simpanProgram(db, program(), 'uji');
    const s1 = await simpanSesi(db, id, sesi({ kuota: 1000, urut: 1 }));
    const s2 = await simpanSesi(db, id, sesi({ nama: 'Sesi 2', warna: 'biru', kuota: 1000, urut: 2 }));
    await saringDanBagi(db, id);
    const kupon = (await db.query('SELECT id::int AS id, anggota_id::int AS anggota FROM kupon WHERE program_id = $1 ORDER BY id', [id])).rows;
    return { id, s1, s2, kupon: kupon as { id: number; anggota: number }[] };
};
const anggotaLuar = async (db: Db, programId: number) => Number((await db.query(
    `SELECT a.id FROM anggota a WHERE a.aktif AND a.tgl_keluar IS NULL AND NOT EXISTS (SELECT 1 FROM kupon k WHERE k.program_id = $1 AND k.anggota_id = a.id)
      ORDER BY a.id LIMIT 1`, [programId])).rows[0].id);

test('terbit: semua draf jadi aktif berkode unik', async () => {
    await inTx(async (db) => {
        const { id, kupon } = await siapkan(db);
        const terbit = await terbitkan(db, id, 'uji');
        assert.equal(terbit.length, kupon.length);
        const r = (await db.query('SELECT status, kode FROM kupon WHERE program_id = $1', [id])).rows;
        assert.ok(r.every((x) => x.status === 'aktif' && /^KPN-[A-HJ-NP-Z2-9]{6}$/.test(x.kode)));
        assert.equal(new Set(r.map((x) => x.kode)).size, r.length);
        assert.equal((await db.query('SELECT status FROM kupon_program WHERE id = $1', [id])).rows[0].status, 'terbit');
    });
});

test('terbit ditolak bila ada anggota tanpa sesi', async () => {
    await inTx(async (db) => {
        const id = await simpanProgram(db, program(), 'uji');
        await simpanSesi(db, id, sesi({ kuota: 1 }));
        const h = await saringDanBagi(db, id);
        assert.ok(h.tanpaSesi > 0);
        await assert.rejects(terbitkan(db, id, 'uji'), /belum mendapat sesi/);
    });
});

test('geser: kupon ditukar ditolak, melebihi kuota diberi tanda', async () => {
    await inTx(async (db) => {
        const { id, s2, kupon } = await siapkan(db);
        const kecil = await simpanSesi(db, id, sesi({ nama: 'Kecil', kuota: 1, urut: 3 }));
        const g = await geserKupon(db, [kupon[0].id, kupon[1].id], kecil);
        assert.equal(g.melebihiKuota, true);
        assert.deepEqual(g.dipindah.sort(), [kupon[0].id, kupon[1].id].sort());
        await terbitkan(db, id, 'uji');
        await db.query(`UPDATE kupon SET status = 'ditukar' WHERE id = $1`, [kupon[0].id]);
        await assert.rejects(geserKupon(db, [kupon[0].id], s2), /sudah ditukar/);
    });
});

test('keluarkan: draf jadi dikeluarkan, aktif jadi batal, alasan wajib', async () => {
    await inTx(async (db) => {
        const { id, kupon } = await siapkan(db);
        await assert.rejects(keluarkanKupon(db, kupon[0].id, ' '), KuponSalah);
        await keluarkanKupon(db, kupon[0].id, 'sudah dapat di program lain');
        await terbitkan(db, id, 'uji');
        await keluarkanKupon(db, kupon[1].id, 'salah data');
        const st = (await db.query('SELECT id::int AS id, status, kode FROM kupon WHERE id = ANY($1::bigint[])', [[kupon[0].id, kupon[1].id]])).rows;
        assert.equal(st.find((x) => x.id === kupon[0].id).status, 'dikeluarkan');
        assert.equal(st.find((x) => x.id === kupon[0].id).kode, null);
        assert.equal(st.find((x) => x.id === kupon[1].id).status, 'batal');
    });
});

test('tambah manual: anggota tidak lolos boleh dengan alasan, tanpa alasan/duplikat ditolak', async () => {
    await inTx(async (db) => {
        const { id, s1, kupon } = await siapkan(db);
        const luar = await anggotaLuar(db, id);
        await assert.rejects(tambahManual(db, id, luar, s1, ''), KuponSalah);
        await assert.rejects(tambahManual(db, id, kupon[0].anggota, s1, 'dobel'), /sudah punya kupon/);
        const k1 = await tambahManual(db, id, luar, s1, 'pinjaman tercatat terlambat');
        assert.deepEqual((await db.query('SELECT status, manual FROM kupon WHERE id = $1', [k1])).rows[0], { status: 'draf', manual: true });
        // Saring ulang tidak membuang kupon manual.
        await saringDanBagi(db, id);
        assert.equal((await db.query('SELECT 1 FROM kupon WHERE id = $1', [k1])).rowCount, 1);
        await terbitkan(db, id, 'uji');
        const luar2 = await anggotaLuar(db, id);
        const k2 = await tambahManual(db, id, luar2, s1, 'susulan setelah terbit');
        const r = (await db.query('SELECT status, kode FROM kupon WHERE id = $1', [k2])).rows[0];
        assert.equal(r.status, 'aktif');
        assert.match(r.kode, /^KPN-/);
    });
});

test('batalkan program: kupon aktif jadi batal, ditukar tetap; selesai dan hapus', async () => {
    await inTx(async (db) => {
        const { id, kupon } = await siapkan(db);
        await terbitkan(db, id, 'uji');
        await assert.rejects(hapusProgram(db, id), KuponSalah);
        await db.query(`UPDATE kupon SET status = 'ditukar' WHERE id = $1`, [kupon[0].id]);
        const batal = await batalkanProgram(db, id, 'stok hadiah tidak tersedia');
        assert.equal(batal.length, kupon.length - 1);
        assert.ok(!batal.includes(kupon[0].id));
        assert.equal((await db.query('SELECT status FROM kupon WHERE id = $1', [kupon[0].id])).rows[0].status, 'ditukar');
        await assert.rejects(selesaikanProgram(db, id), KuponSalah);
        await hapusProgram(db, id); // program batal boleh dihapus beserta kuponnya
        assert.equal((await db.query('SELECT count(*)::int AS n FROM kupon WHERE program_id = $1', [id])).rows[0].n, 0);
        assert.equal((await db.query('SELECT count(*)::int AS n FROM kupon_program WHERE id = $1', [id])).rows[0].n, 0);
    });
    await inTx(async (db) => {
        const { id } = await siapkan(db);
        await assert.rejects(selesaikanProgram(db, id), KuponSalah);
        await terbitkan(db, id, 'uji');
        await selesaikanProgram(db, id);
        assert.equal((await db.query('SELECT status FROM kupon_program WHERE id = $1', [id])).rows[0].status, 'selesai');
        await assert.rejects(hapusProgram(db, id), /selesai/); // riwayat program selesai disimpan
    });
});

// ---------- Task 4: cari, tukar, batal tukar, laporan, pengingat, kupon saya ----------
import { batalTukar, cariKupon, kuponSaya, kuponSayaSatu, rekapProgram, targetPengingat, tukarKupon } from '../src/kupon.ts';

const HARI_SESI = '2026-12-20';
const terbitSiap = async (db: Db) => {
    const s = await siapkan(db);
    await terbitkan(db, s.id, 'uji');
    return s;
};

test('tukar: berhasil sekali, tukar kedua → sudah_ditukar dengan ditukarOleh', async () => {
    await inTx(async (db) => {
        const { kupon } = await terbitSiap(db);
        const a = await tukarKupon(db, kupon[0].id, { oleh: 'petugas1', diambilOleh: 'Istri', hariIni: HARI_SESI });
        assert.equal(a.ok, true);
        if (a.ok) { assert.equal(a.kupon.status, 'ditukar'); assert.equal(a.kupon.diambilOleh, 'Istri'); }
        const b = await tukarKupon(db, kupon[0].id, { oleh: 'petugas2', hariIni: HARI_SESI });
        assert.equal(b.ok, false);
        if (!b.ok) { assert.equal(b.alasan, 'sudah_ditukar'); assert.equal(b.kupon.ditukarOleh, 'petugas1'); }
    });
});

test('tukar bersamaan: dua koneksi, tepat satu berhasil', async () => {
    const { id, kupon } = await withTx(pool, async (db) => terbitSiap(db));
    try {
        const hasil = await Promise.all([1, 2].map((n) => withTx(pool, (db) => tukarKupon(db, kupon[0].id, { oleh: `petugas${n}`, hariIni: HARI_SESI }))));
        assert.equal(hasil.filter((h) => h.ok).length, 1);
        assert.equal(hasil.filter((h) => !h.ok && h.alasan === 'sudah_ditukar').length, 1);
    } finally {
        await pool.query('DELETE FROM kupon_program WHERE id = $1', [id]);
    }
});

test('tukar di luar sesi dan anggota keluar → perlu_konfirmasi, dengan abaikan → ok', async () => {
    await inTx(async (db) => {
        const { kupon } = await terbitSiap(db);
        const a = await tukarKupon(db, kupon[0].id, { oleh: 'p', hariIni: '2026-12-21' });
        assert.ok(!a.ok && a.alasan === 'perlu_konfirmasi');
        if (!a.ok && a.alasan === 'perlu_konfirmasi') assert.deepEqual(a.peringatan, ['di_luar_sesi']);
        const b = await tukarKupon(db, kupon[0].id, { oleh: 'p', hariIni: '2026-12-21', abaikan: ['di_luar_sesi'] });
        assert.equal(b.ok, true);
        assert.equal((await db.query('SELECT di_luar_sesi FROM kupon WHERE id = $1', [kupon[0].id])).rows[0].di_luar_sesi, true);

        await db.query(`UPDATE anggota SET tgl_keluar = '2026-12-01' WHERE id = $1`, [kupon[1].anggota]);
        const c = await tukarKupon(db, kupon[1].id, { oleh: 'p', hariIni: HARI_SESI });
        assert.ok(!c.ok && c.alasan === 'perlu_konfirmasi' && c.peringatan.join() === 'anggota_keluar');
        assert.equal((await tukarKupon(db, kupon[1].id, { oleh: 'p', hariIni: HARI_SESI, abaikan: ['anggota_keluar'] })).ok, true);
    });
});

test('tukar: kedaluwarsa dan program batal ditolak; batalTukar mengembalikan aktif', async () => {
    await inTx(async (db) => {
        const { id, kupon } = await terbitSiap(db);
        const lewat = await tukarKupon(db, kupon[0].id, { oleh: 'p', hariIni: '2027-01-01' });
        assert.ok(!lewat.ok && lewat.alasan === 'kedaluwarsa');
        assert.equal((await tukarKupon(db, kupon[0].id, { oleh: 'p', hariIni: HARI_SESI })).ok, true);
        await assert.rejects(batalTukar(db, kupon[0].id, ''), KuponSalah);
        await batalTukar(db, kupon[0].id, 'salah tekan petugas');
        const r = (await db.query('SELECT status, ditukar_oleh FROM kupon WHERE id = $1', [kupon[0].id])).rows[0];
        assert.deepEqual(r, { status: 'aktif', ditukar_oleh: null });
        await batalkanProgram(db, id, 'uji batal program');
        const t = await tukarKupon(db, kupon[1].id, { oleh: 'p', hariIni: HARI_SESI });
        assert.ok(!t.ok && t.alasan === 'tidak_berlaku');
    });
});

test('cari, kupon saya, rekap, pengingat', async () => {
    await inTx(async (db) => {
        const { id, s1, kupon } = await terbitSiap(db);
        const kode = (await db.query('SELECT kode FROM kupon WHERE id = $1', [kupon[0].id])).rows[0].kode as string;
        assert.equal((await cariKupon(db, kode.toLowerCase()))[0]?.id, kupon[0].id);
        const kodeAgt = (await db.query('SELECT kode_agt FROM anggota WHERE id = $1', [kupon[0].anggota])).rows[0].kode_agt;
        assert.ok((await cariKupon(db, kodeAgt)).some((k) => k.id === kupon[0].id));

        const milik = await kuponSaya(db, kupon[0].anggota);
        assert.ok(milik.some((k) => k.id === kupon[0].id && k.warna === 'hijau'));
        assert.equal(await kuponSayaSatu(db, kupon[1].anggota, kupon[0].id), null);
        assert.equal((await kuponSayaSatu(db, kupon[0].anggota, kupon[0].id))?.kode, kode);

        await tukarKupon(db, kupon[0].id, { oleh: 'p', hariIni: HARI_SESI });
        const rekap = await rekapProgram(db, id);
        const r1 = rekap.sesi.find((s) => s.sesiId === s1)!;
        const jumlah1 = Number((await db.query(`SELECT count(*) FROM kupon WHERE sesi_id = $1 AND status IN ('aktif','ditukar')`, [s1])).rows[0].count);
        assert.equal(r1.jumlah, jumlah1);
        assert.equal(rekap.sesi.reduce((n, s) => n + s.ditukar, 0), 1);

        const target = await targetPengingat(db, s1);
        assert.ok(!target.some((t) => t.kuponId === kupon[0].id));
        assert.equal(target.length, jumlah1 - (r1.ditukar));
    });
});

// ---------- Perbaikan review akhir ----------
import { hapusSesi } from '../src/kupon.ts';

test('hapus sesi ditolak bila program sudah selesai atau batal', async () => {
    await inTx(async (db) => {
        const { id } = await terbitSiap(db);
        const kosong = await simpanSesi(db, id, sesi({ nama: 'Kosong', urut: 9 }));
        await selesaikanProgram(db, id);
        await assert.rejects(hapusSesi(db, kosong), /selesai atau dibatalkan/);
    });
});
