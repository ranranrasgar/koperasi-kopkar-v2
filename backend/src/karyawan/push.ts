import type { Db } from '../db.ts';
import { kirimKeBaris, siapkanVapid, type LanggananPush } from '../anggota/push.ts';
import { JENIS_CUTI } from './cuti.ts';

// Web Push ke HP karyawan (aplikasi kry.): tugas survei baru/dikembalikan dan keputusan cuti. Memakai VAPID dan service worker
// yang sama dengan PWA anggota (anggota/public/sw.js); server uji tidak pernah mengirim (lihat siapkanVapid).
// Pemanggil (aksi admin) mengirim setelah transaksi tersimpan, tidak dalam mode uji; fungsi kabar* tidak pernah melempar.

type Pemanggil = Pick<Db, 'query'>;

export async function simpanLanggananKaryawan(db: Pemanggil, karyawanId: number, s: LanggananPush) {
    await db.query(
        `INSERT INTO karyawan_push (karyawan_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE SET karyawan_id = EXCLUDED.karyawan_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
        [karyawanId, s.endpoint, s.keys.p256dh, s.keys.auth]);
}

export async function hapusLanggananKaryawan(db: Pemanggil, karyawanId: number, endpoint: string) {
    await db.query('DELETE FROM karyawan_push WHERE karyawan_id = $1 AND endpoint = $2', [karyawanId, endpoint]);
}

/** Push ke semua perangkat karyawan ini. Tanpa VAPID (atau server uji) tidak ada yang terkirim. */
export async function kirimKeKaryawan(db: Pemanggil, karyawanId: number, n: { judul: string; isi: string; url: string }) {
    if (!siapkanVapid()) return { perangkat: 0, dikirim: 0, gagal: 0 };
    const rows = (await db.query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
        'SELECT id, endpoint, p256dh, auth FROM karyawan_push WHERE karyawan_id = $1', [karyawanId])).rows;
    const muatan = JSON.stringify({ judul: n.judul.slice(0, 50), isi: n.isi.slice(0, 500), url: n.url });
    return kirimKeBaris(db as Db, 'karyawan_push', rows, () => muatan);
}

const tgl = (t: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${t}T00:00:00Z`));

async function aman(label: string, fn: () => Promise<unknown>) {
    try { await fn(); } catch (e) { console.error(`push karyawan (${label}) gagal:`, (e as Error).message); }
}

/** Setelah tugaskan/kembalikan survei: kabari surveyornya sesuai status tugas sekarang. */
export async function kabarSurvei(db: Pemanggil, tugasId: number) {
    await aman('survei', async () => {
        const t = (await db.query<{ karyawan_id: string; status: string; pemohon: string; batas: string | null; catatan_tinjau: string | null }>(
            `SELECT t.karyawan_id, t.status, a.nama AS pemohon, t.batas_waktu::text AS batas, t.catatan_tinjau
               FROM survei_tugas t JOIN pengajuan_pinjaman pp ON pp.id = t.pengajuan_id JOIN anggota a ON a.id = pp.anggota_id WHERE t.id = $1`, [tugasId])).rows[0];
        if (!t) return;
        const pemohon = t.pemohon.trim();
        if (t.status === 'ditugaskan') await kirimKeKaryawan(db, Number(t.karyawan_id), {
            judul: 'Tugas survei baru', url: `/survei/${tugasId}`,
            isi: `Survei agunan ${pemohon}${t.batas ? `, batas ${tgl(t.batas)}` : ''}.`,
        });
        else if (t.status === 'dikembalikan') await kirimKeKaryawan(db, Number(t.karyawan_id), {
            judul: 'Survei perlu diperbaiki', url: `/survei/${tugasId}`,
            isi: `Survei ${pemohon}: ${t.catatan_tinjau ?? 'lihat catatan admin'}`,
        });
    });
}

/** Tugas aktif terbaru sebuah pengajuan (setelah tugaskanSurvei, yang tidak mengembalikan id). */
export async function kabarSurveiPengajuan(db: Pemanggil, pengajuanId: number) {
    await aman('survei', async () => {
        const t = (await db.query<{ id: string }>(
            `SELECT id FROM survei_tugas WHERE pengajuan_id = $1 AND status = 'ditugaskan' ORDER BY id DESC LIMIT 1`, [pengajuanId])).rows[0];
        if (t) await kabarSurvei(db, Number(t.id));
    });
}

/** Setelah cuti disetujui/ditolak/dibatalkan admin. */
export async function kabarCuti(db: Pemanggil, cutiId: number) {
    await aman('cuti', async () => {
        const c = (await db.query<{ karyawan_id: string; jenis: keyof typeof JENIS_CUTI; dari: string; sampai: string; status: string; alasan_tolak: string | null }>(
            `SELECT karyawan_id, jenis, dari::text, sampai::text, status, alasan_tolak FROM cuti_karyawan WHERE id = $1`, [cutiId])).rows[0];
        if (!c) return;
        const rentang = c.dari === c.sampai ? tgl(c.dari) : `${tgl(c.dari)} – ${tgl(c.sampai)}`;
        const jenis = JENIS_CUTI[c.jenis];
        const isi = c.status === 'disetujui' ? `${jenis} ${rentang} disetujui.`
            : c.status === 'ditolak' ? `${jenis} ${rentang} ditolak: ${c.alasan_tolak ?? '-'}`
            : c.status === 'batal' ? `${jenis} ${rentang} dibatalkan admin.` : null;
        if (isi) await kirimKeKaryawan(db, Number(c.karyawan_id), { judul: 'Keputusan cuti', isi, url: '/cuti' });
    });
}
