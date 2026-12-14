import type { Db } from '../db.ts';
import type { KodeHadir } from '../gaji/hitung.ts';
import type { BarisGaji } from '../gaji/penggajian.ts';
import type { Periode } from '../gaji/periode.ts';

// Gaji dan lembur untuk aplikasi karyawan (kry.), baca saja. Slip hanya dari periode final (salinan gaji_slip.hasil, tidak berubah lagi);
// periode draf hanya menampilkan kehadiran dan lembur yang sudah dicatat admin. Semua query memakai karyawanId dari sesi.

type Pemanggil = Pick<Db, 'query'>;

/** Periode gaji yang memuat karyawan ini (punya kehadiran, lembur, atau slip), terbaru dulu. */
export async function periodeGajiKaryawan(db: Pemanggil, karyawanId: number, batas = 24) {
    return (await db.query<Periode & { gaji_bersih: number | null; jam_lembur: number }>(
        `SELECT p.id, p.periode, p.dari::text AS dari, p.sampai::text AS sampai, p.status,
                CASE WHEN p.status = 'final' THEN (s.hasil -> 'gaji' ->> 'gajiBersih')::numeric END AS gaji_bersih,
                COALESCE((SELECT sum(l.jam) FROM gaji_lembur l WHERE l.periode_id = p.id AND l.karyawan_id = $1), 0)::float AS jam_lembur
           FROM gaji_periode p
           LEFT JOIN gaji_slip s ON s.periode_id = p.id AND s.karyawan_id = $1 AND s.hasil IS NOT NULL
          WHERE s.karyawan_id IS NOT NULL
             OR EXISTS (SELECT 1 FROM gaji_hadir h WHERE h.periode_id = p.id AND h.karyawan_id = $1)
             OR EXISTS (SELECT 1 FROM gaji_lembur l WHERE l.periode_id = p.id AND l.karyawan_id = $1)
          ORDER BY p.periode DESC LIMIT $2`, [karyawanId, batas])).rows.map((r) => ({ ...r, gaji_bersih: r.gaji_bersih === null ? null : Number(r.gaji_bersih) }));
}

/** Rincian satu periode: kehadiran per kode, daftar lembur, dan slip (hanya bila final). null bila periode tidak ada. */
export async function rincianGajiKaryawan(db: Pemanggil, karyawanId: number, periodeId: number) {
    const p = (await db.query<Periode>('SELECT id, periode, dari::text AS dari, sampai::text AS sampai, status FROM gaji_periode WHERE id = $1', [periodeId])).rows[0];
    if (!p) return null;
    const [hadir, lembur, slip] = await Promise.all([
        db.query<{ kode: KodeHadir; jumlah: number }>(
            'SELECT kode, count(*)::int AS jumlah FROM gaji_hadir WHERE periode_id = $1 AND karyawan_id = $2 GROUP BY kode', [periodeId, karyawanId]),
        db.query<{ tanggal: string; mulai: string; selesai: string; jenis_hari: string; jam: number; jam_bobot: number; keterangan: string | null }>(
            `SELECT tanggal::text AS tanggal, to_char(mulai, 'HH24:MI') AS mulai, to_char(selesai, 'HH24:MI') AS selesai, jenis_hari,
                    jam::float AS jam, jam_bobot::float AS jam_bobot, keterangan
               FROM gaji_lembur WHERE periode_id = $1 AND karyawan_id = $2 ORDER BY tanggal`, [periodeId, karyawanId]),
        p.status === 'final'
            ? db.query<{ hasil: BarisGaji }>('SELECT hasil FROM gaji_slip WHERE periode_id = $1 AND karyawan_id = $2 AND hasil IS NOT NULL', [periodeId, karyawanId])
            : Promise.resolve({ rows: [] as { hasil: BarisGaji }[] }),
    ]);
    return {
        periode: p,
        hadir: Object.fromEntries(hadir.rows.map((h) => [h.kode, h.jumlah])) as Partial<Record<KodeHadir, number>>,
        lembur: lembur.rows,
        slip: slip.rows[0]?.hasil ?? null,
    };
}
