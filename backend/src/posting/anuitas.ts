// Perhitungan jadwal angsuran metode Anuitas (angsuran bulanan tetap, jasa dihitung dari sisa pokok).
// Dipakai oleh produk Pinjaman Multiguna Beragunan "MJS Sejahtera" (1% per bulan efektif, 12% p.a.).

export interface BarisAnuitas {
    ke: number;
    pokok: number;
    jasa: number;
    total: number;
    sisaPokok: number;
}

export interface HasilJadwalAnuitas {
    angsuranPerBulan: number;
    totalPokok: number;
    totalJasa: number;
    baris: BarisAnuitas[];
}

/** Hitung angsuran bulanan tetap (dibulatkan ke rupiah terdekat). */
export function angsuranAnuitas(pokok: number, persenPerBulan: number, lama: number): number {
    if (!Number.isFinite(pokok) || pokok <= 0) throw new Error('Pokok pinjaman harus lebih dari nol');
    if (!Number.isInteger(lama) || lama < 1) throw new Error('Lama angsuran harus bilangan bulat >= 1');
    if (!Number.isFinite(persenPerBulan) || persenPerBulan < 0) throw new Error('Persen jasa tidak valid');

    const r = persenPerBulan / 100;
    if (r === 0) return Math.round(pokok / lama);
    const faktor = Math.pow(1 + r, lama);
    return Math.round((pokok * r * faktor) / (faktor - 1));
}

/** Hitung jadwal angsuran anuitas lengkap; angsuran terakhir melunasi sisa pokok pembulatan. */
export function hitungJadwalAnuitas(pokok: number, persenPerBulan: number, lama: number): HasilJadwalAnuitas {
    const pokokBulat = Math.round(pokok);
    const A = angsuranAnuitas(pokokBulat, persenPerBulan, lama);
    const r = persenPerBulan / 100;
    const baris: BarisAnuitas[] = [];
    let sisa = pokokBulat;
    let totalPokok = 0;
    let totalJasa = 0;

    for (let ke = 1; ke <= lama; ke++) {
        const jasa = Math.round(sisa * r);
        const p = ke === lama ? sisa : Math.min(sisa, Math.max(0, A - jasa));
        sisa -= p;
        totalPokok += p;
        totalJasa += jasa;
        baris.push({ ke, pokok: p, jasa, total: p + jasa, sisaPokok: sisa });
    }

    return { angsuranPerBulan: A, totalPokok, totalJasa, baris };
}
