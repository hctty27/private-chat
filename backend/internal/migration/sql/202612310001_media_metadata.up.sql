ALTER TABLE t_file
 ADD COLUMN IF NOT EXISTS media_width INTEGER,
 ADD COLUMN IF NOT EXISTS media_height INTEGER,
 ADD COLUMN IF NOT EXISTS media_duration_ms BIGINT,
 ADD COLUMN IF NOT EXISTS thumbnail_available BOOLEAN,
 ADD COLUMN IF NOT EXISTS preview_available BOOLEAN;
ALTER TABLE t_file DROP CONSTRAINT IF EXISTS ck_file_media_dimensions,
 DROP CONSTRAINT IF EXISTS ck_file_media_duration;
ALTER TABLE t_file ADD CONSTRAINT ck_file_media_dimensions CHECK (
 (media_width IS NULL AND media_height IS NULL)
 OR (media_width IS NOT NULL AND media_height IS NOT NULL AND media_width BETWEEN 1 AND 16384 AND media_height BETWEEN 1 AND 16384 AND media_width::BIGINT * media_height <= 100000000)
), ADD CONSTRAINT ck_file_media_duration CHECK (media_duration_ms BETWEEN 1 AND 86400000);
