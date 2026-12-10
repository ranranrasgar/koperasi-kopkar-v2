import { inflateRawSync } from 'node:zlib';

// Pembaca file .xlsx dan .csv minimal tanpa pustaka luar (pasangan penulis frontend/src/lib/xlsx.ts).

interface ZipEntry {
    name: string;
    method: number;
    compSize: number;
    offset: number;
}

/** Baca daftar entri dari End of Central Directory ZIP. */
function listZipEntries(buf: Buffer): Map<string, ZipEntry> {
    let eocd = -1;
    const minOff = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minOff; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('File bukan arsip Excel (.xlsx) yang valid');

    const cdCount = buf.readUInt16LE(eocd + 10);
    const cdOffset = buf.readUInt32LE(eocd + 16);
    const entries = new Map<string, ZipEntry>();
    let pos = cdOffset;
    for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
        if (buf.readUInt32LE(pos) !== 0x02014b50) break;
        const method = buf.readUInt16LE(pos + 10);
        const compSize = buf.readUInt32LE(pos + 20);
        const nameLen = buf.readUInt16LE(pos + 28);
        const extraLen = buf.readUInt16LE(pos + 30);
        const commentLen = buf.readUInt16LE(pos + 32);
        const offset = buf.readUInt32LE(pos + 42);
        const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
        entries.set(name, { name, method, compSize, offset });
        pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

function readZipEntry(buf: Buffer, entry: ZipEntry): Buffer {
    const off = entry.offset;
    if (buf.readUInt32LE(off) !== 0x04034b50) throw new Error(`Entri ZIP rusak: ${entry.name}`);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const start = off + 30 + nameLen + extraLen;
    const slice = buf.subarray(start, start + entry.compSize);
    if (entry.method === 0) return slice;
    if (entry.method === 8) return inflateRawSync(slice);
    throw new Error(`Metode kompresi ZIP tidak didukung (${entry.method})`);
}

const unescXml = (s: string) => s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));

function parseSharedStrings(xml: string): string[] {
    const out: string[] = [];
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRe.exec(xml)) !== null) {
        const inner = m[1];
        const parts: string[] = [];
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(inner)) !== null) parts.push(unescXml(tm[1]));
        out.push(parts.join(''));
    }
    return out;
}

function colIndexFromRef(ref: string): number {
    const letters = ref.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? '';
    let idx = 0;
    for (let i = 0; i < letters.length; i++) idx = idx * 26 + (letters.charCodeAt(i) - 64);
    return Math.max(0, idx - 1);
}

/** Parse worksheet XML menjadi array baris sel string. */
function parseSheetXml(xml: string, shared: string[]): string[][] {
    const rows: string[][] = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(xml)) !== null) {
        const row: string[] = [];
        const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
        let cm: RegExpExecArray | null;
        while ((cm = cellRe.exec(rm[1])) !== null) {
            const attrs = cm[1];
            const body = cm[2];
            const ref = attrs.match(/\br="([^"]+)"/)?.[1] ?? '';
            const type = attrs.match(/\bt="([^"]+)"/)?.[1] ?? '';
            const col = ref ? colIndexFromRef(ref) : row.length;
            let val = '';
            if (type === 'inlineStr') {
                const parts: string[] = [];
                const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
                let tm: RegExpExecArray | null;
                while ((tm = tRe.exec(body)) !== null) parts.push(unescXml(tm[1]));
                val = parts.join('');
            } else {
                const raw = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '';
                if (type === 's') {
                    val = shared[Number(raw)] ?? '';
                } else if (type === 'str' || type === 'e') {
                    val = unescXml(raw);
                } else if (type === 'b') {
                    val = raw === '1' ? 'TRUE' : 'FALSE';
                } else {
                    val = raw;
                }
            }
            while (row.length < col) row.push('');
            row[col] = val;
        }
        if (row.some((c) => c.trim() !== '')) rows.push(row);
    }
    return rows;
}

/** Baca sheet pertama file .xlsx menjadi array baris (tiap baris = array string). */
export function bacaXlsx(buf: Buffer): string[][] {
    const entries = listZipEntries(buf);
    const ssEntry = entries.get('xl/sharedStrings.xml');
    const shared = ssEntry ? parseSharedStrings(readZipEntry(buf, ssEntry).toString('utf8')) : [];
    const sheetEntry = entries.get('xl/worksheets/sheet1.xml')
        ?? [...entries.values()].find((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name));
    if (!sheetEntry) throw new Error('Worksheet tidak ditemukan di file Excel');
    return parseSheetXml(readZipEntry(buf, sheetEntry).toString('utf8'), shared);
}

/** Baca CSV/TSV (deteksi otomatis pemisah koma, titik koma, atau tab). */
export function bacaCsv(teks: string): string[][] {
    const clean = teks.replace(/^\uFEFF/, '');
    const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
    const semi = (firstLine.match(/;/g) ?? []).length;
    const comma = (firstLine.match(/,/g) ?? []).length;
    const tab = (firstLine.match(/\t/g) ?? []).length;
    const sep = tab > semi && tab > comma ? '\t' : semi > comma ? ';' : ',';

    const rows: string[][] = [];
    let row: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"' && clean[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') inQuotes = false;
            else cur += ch;
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === sep) {
            row.push(cur); cur = '';
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && clean[i + 1] === '\n') i++;
            row.push(cur); cur = '';
            if (row.some((c) => c.trim() !== '')) rows.push(row);
            row = [];
        } else {
            cur += ch;
        }
    }
    if (cur !== '' || row.length > 0) {
        row.push(cur);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
    }
    return rows;
}
