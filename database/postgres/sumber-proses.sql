-- Penanda asal transaksi (Manual vs Posting Sistem vs Data Lama Desktop) pada tabel transaksi utama.
-- Aman dijalankan berulang: ADD COLUMN DEFAULT 'desktop' berjalan instan (metadata-only di PG 11+) untuk >1 jt baris,
-- lalu default kolom diubah ke 'manual' untuk insert baru yang tidak mengisi sumber_proses secara eksplisit.

ALTER TABLE simpanan ADD COLUMN IF NOT EXISTS sumber_proses varchar(20) NOT NULL DEFAULT 'desktop';
ALTER TABLE simpanan ALTER COLUMN sumber_proses SET DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ix_simpanan_sumber_proses ON simpanan (sumber_proses);

ALTER TABLE pinjaman_tunai ADD COLUMN IF NOT EXISTS sumber_proses varchar(20) NOT NULL DEFAULT 'desktop';
ALTER TABLE pinjaman_tunai ALTER COLUMN sumber_proses SET DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ix_pinjaman_tunai_sumber_proses ON pinjaman_tunai (sumber_proses);

ALTER TABLE pinjaman_tunai_rincian ADD COLUMN IF NOT EXISTS sumber_proses varchar(20) NOT NULL DEFAULT 'desktop';
ALTER TABLE pinjaman_tunai_rincian ALTER COLUMN sumber_proses SET DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ix_pinjaman_tunai_rincian_sumber_proses ON pinjaman_tunai_rincian (sumber_proses);

ALTER TABLE kpr ADD COLUMN IF NOT EXISTS sumber_proses varchar(20) NOT NULL DEFAULT 'desktop';
ALTER TABLE kpr ALTER COLUMN sumber_proses SET DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ix_kpr_sumber_proses ON kpr (sumber_proses);

ALTER TABLE kpr_rincian ADD COLUMN IF NOT EXISTS sumber_proses varchar(20) NOT NULL DEFAULT 'desktop';
ALTER TABLE kpr_rincian ALTER COLUMN sumber_proses SET DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ix_kpr_rincian_sumber_proses ON kpr_rincian (sumber_proses);

ALTER TABLE jurnal_umum ADD COLUMN IF NOT EXISTS sumber_proses varchar(20) NOT NULL DEFAULT 'desktop';
ALTER TABLE jurnal_umum ALTER COLUMN sumber_proses SET DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS ix_jurnal_umum_sumber_proses ON jurnal_umum (sumber_proses);
