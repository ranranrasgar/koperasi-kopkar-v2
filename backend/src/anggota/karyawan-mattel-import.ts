import type { Db } from '../db.ts';

// Import / update massal data Karyawan Mattel dari file Excel (.xlsx) atau CSV.
// Kunci unik adalah `nik` (NIK / KPK): bila sudah ada, 
// field yang berubah diperbarui; bila belum ada, baris baru ditambahkan.

export interface BarisKaryawanInput {
    nik: string;
    plant?: string;
    nama: string;
    sts?: string;
    deptname?: string;
    sectname?: string;
    grade?: string;
    joindate?: string | null;
    tgl_lahir?: string | null;
    no_rek?: string;
    emphone?: string;
    emadd1?: string;
}

export interface HasilImportKaryawan {
    total: number;
    ditambah: number;
    diubah: number;
    sama: number;
}

const ALIAS_KOLOM: Record<string, keyof BarisKaryawanInput> = {
    nik: 'nik',
    kpk: 'nik',
    nikkpk: 'nik',
    plant: 'plant',
    nama: 'nama',
    namalengkap: 'nama',
    sts: 'sts',
    status: 'sts',
    deptname: 'deptname',
    departemen: 'deptname',
    dept: 'deptname',
    sectname: 'sectname',
    seksi: 'sectname',
    sect: 'sectname',
    grade: 'grade',
    joindate: 'joindate',
    tglmasuk: 'joindate',
    tanggalmasuk: 'joindate',
    tgllahir: 'tgl_lahir',
    tanggallahir: 'tgl_lahir',
    norek: 'no_rek',
    norekening: 'no_rek',
    rekening: 'no_rek',
    emphone: 'emphone',
    nohp: 'emphone',
    telepon: 'emphone',
    hp: 'emphone',
    emadd1: 'emadd1',
    alamat: 'emadd1',
};

const normHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Konversi nilai tanggal dari teks (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY) atau nomor seri Excel. */
export function parseTanggalExcel(raw: string | undefined): string | null {
    const v = (raw ?? '').trim();
    if (!v) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return validDate(v);
    const dmy = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
        const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
        return validDate(iso);
    }
    if (/^\d+(\.\d+)?$/.test(v)) {
        const serial = Math.floor(Number(v));
        if (serial >= 1 && serial <= 100000) {
            // Epoch Excel 1899-12-30 (mengakomodasi bug tahun kabisat 1900).
            const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
            return d.toISOString().slice(0, 10);
        }
    }
    throw new Error(`Format tanggal "${v}" tidak valid (gunakan YYYY-MM-DD atau DD/MM/YYYY)`);
}

function validDate(iso: string): string {
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) {
        throw new Error(`Tanggal "${iso}" tidak valid`);
    }
    return iso;
}

/** Petakan matriks baris hasil baca Excel/CSV (baris 0 = header) menjadi BarisKaryawanInput[]. */
export function petakanBarisKaryawan(matriks: string[][]): BarisKaryawanInput[] {
    if (matriks.length < 2) throw new Error('File kosong atau hanya berisi judul kolom');
    const headers = matriks[0].map((h) => ALIAS_KOLOM[normHeader(h)] ?? null);
    if (!headers.includes('nik')) throw new Error('Kolom NIK / KPK tidak ditemukan di baris judul');

    const hasil: BarisKaryawanInput[] = [];
    for (let i = 1; i < matriks.length; i++) {
        const row = matriks[i];
        if (!row.some((c) => c.trim() !== '')) continue;
        const obj: Partial<BarisKaryawanInput> = {};
        for (let c = 0; c < headers.length; c++) {
            const key = headers[c];
            if (!key) continue;
            const val = (row[c] ?? '').trim();
            if (key === 'joindate' || key === 'tgl_lahir') {
                try {
                    obj[key] = parseTanggalExcel(val);
                } catch (e) {
                    throw new Error(`Baris ${i + 1}: ${e instanceof Error ? e.message : 'tanggal tidak valid'}`);
                }
            } else {
                obj[key] = val;
            }
        }
        const nik = (obj.nik ?? '').trim();
        if (!nik) throw new Error(`Baris ${i + 1}: NIK wajib diisi`);
        if (nik.length > 25) throw new Error(`Baris ${i + 1}: NIK maksimal 25 karakter`);
        const nama = (obj.nama ?? '').trim();
        if (!nama) throw new Error(`Baris ${i + 1} (NIK ${nik}): Nama wajib diisi`);
        if (nama.length > 50) throw new Error(`Baris ${i + 1} (NIK ${nik}): Nama maksimal 50 karakter`);

        hasil.push({
            nik,
            plant: (obj.plant ?? '').trim() || 'PTME',
            nama,
            sts: (obj.sts ?? '').trim(),
            deptname: (obj.deptname ?? '').trim(),
            sectname: (obj.sectname ?? '').trim(),
            grade: (obj.grade ?? '').trim(),
            joindate: obj.joindate ?? null,
            tgl_lahir: obj.tgl_lahir ?? null,
            no_rek: (obj.no_rek ?? '').trim(),
            emphone: (obj.emphone ?? '').trim(),
            emadd1: (obj.emadd1 ?? '').trim(),
        });
    }
    if (hasil.length === 0) throw new Error('Tidak ada baris data karyawan yang bisa diimport');
    return hasil;
}

const BATAS: Record<string, number> = {
    plant: 25, nama: 50, sts: 10, deptname: 50, sectname: 50, grade: 5, no_rek: 50, emphone: 50, emadd1: 100,
};

function cekPanjang(baris: BarisKaryawanInput, noBaris: number) {
    for (const [k, maks] of Object.entries(BATAS)) {
        const v = String(baris[k as keyof BarisKaryawanInput] ?? '');
        if (v.length > maks) throw new Error(`Baris ${noBaris} (NIK ${baris.nik}): ${k} melebihi ${maks} karakter`);
    }
}

/**
 * Import atau update data karyawan_mattel di dalam transaksi.
 * Jika NIK sudah ada: hanya kolom yang berbeda (dan tidak kosong bila opsional, atau nilai baru) yang diperbarui.
 */
export async function importKaryawanMattel(db: Db, rows: BarisKaryawanInput[]): Promise<HasilImportKaryawan> {
    // Deduplikasi NIK di dalam file (baris terakhir menang).
    const unik = new Map<string, { data: BarisKaryawanInput; no: number }>();
    rows.forEach((r, idx) => {
        cekPanjang(r, idx + 2);
        unik.set(r.nik, { data: r, no: idx + 2 });
    });

    const niks = [...unik.keys()];
    const ada = (await db.query<{
        id: string; nik: string; plant: string; nama: string | null; sts: string | null;
        deptname: string | null; sectname: string | null; grade: string | null;
        joindate: string | null; tgl_lahir: string | null; no_rek: string | null;
        emphone: string | null; emadd1: string | null;
    }>(
        `SELECT id::text, nik, plant, nama, sts, deptname, sectname, grade,
                joindate::text, tgl_lahir::text, no_rek, emphone, emadd1
           FROM karyawan_mattel WHERE nik = ANY($1) FOR UPDATE`,
        [niks],
    )).rows;
    const petaAda = new Map(ada.map((x) => [x.nik, x]));

    let ditambah = 0;
    let diubah = 0;
    let sama = 0;

    for (const { data: r } of unik.values()) {
        const lama = petaAda.get(r.nik);
        if (!lama) {
            await db.query(
                `INSERT INTO karyawan_mattel (plant, nik, nama, sts, deptname, sectname, grade, joindate, tgl_lahir, no_rek, emphone, emadd1)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
                [r.plant || 'PTME', r.nik, r.nama, r.sts || '', r.deptname || '', r.sectname || '', r.grade || '',
                r.joindate ?? null, r.tgl_lahir ?? null, r.no_rek || '', r.emphone || '', r.emadd1 || ''],
            );
            ditambah++;
            continue;
        }

        // Jika sudah ada: bandingkan field baru (bila di file terisi) dengan data lama; pertahankan nilai lama bila sel di file kosong.
        const baru = {
            plant: r.plant || lama.plant,
            nama: r.nama || lama.nama || '',
            sts: r.sts || lama.sts || '',
            deptname: r.deptname || lama.deptname || '',
            sectname: r.sectname || lama.sectname || '',
            grade: r.grade || lama.grade || '',
            joindate: r.joindate ?? (lama.joindate ? lama.joindate.slice(0, 10) : null),
            tgl_lahir: r.tgl_lahir ?? (lama.tgl_lahir ? lama.tgl_lahir.slice(0, 10) : null),
            no_rek: r.no_rek || lama.no_rek || '',
            emphone: r.emphone || lama.emphone || '',
            emadd1: r.emadd1 || lama.emadd1 || '',
        };

        const berubah =
            baru.plant !== (lama.plant ?? '') ||
            baru.nama !== (lama.nama ?? '') ||
            baru.sts !== (lama.sts ?? '') ||
            baru.deptname !== (lama.deptname ?? '') ||
            baru.sectname !== (lama.sectname ?? '') ||
            baru.grade !== (lama.grade ?? '') ||
            baru.joindate !== (lama.joindate ? lama.joindate.slice(0, 10) : null) ||
            baru.tgl_lahir !== (lama.tgl_lahir ? lama.tgl_lahir.slice(0, 10) : null) ||
            baru.no_rek !== (lama.no_rek ?? '') ||
            baru.emphone !== (lama.emphone ?? '') ||
            baru.emadd1 !== (lama.emadd1 ?? '');

        if (!berubah) {
            sama++;
            continue;
        }

        await db.query(
            `UPDATE karyawan_mattel
                SET plant=$1, nama=$2, sts=$3, deptname=$4, sectname=$5, grade=$6,
                    joindate=$7, tgl_lahir=$8, no_rek=$9, emphone=$10, emadd1=$11
              WHERE id=$12`,
            [baru.plant, baru.nama, baru.sts, baru.deptname, baru.sectname, baru.grade,
            baru.joindate, baru.tgl_lahir, baru.no_rek, baru.emphone, baru.emadd1, lama.id],
        );
        diubah++;
    }

    return { total: unik.size, ditambah, diubah, sama };
}
