ALTER TABLE t_file DROP CONSTRAINT IF EXISTS ck_file_media_dimensions,
 DROP CONSTRAINT IF EXISTS ck_file_media_duration,
 DROP COLUMN IF EXISTS media_width, DROP COLUMN IF EXISTS media_height,
 DROP COLUMN IF EXISTS media_duration_ms, DROP COLUMN IF EXISTS thumbnail_available,
 DROP COLUMN IF EXISTS preview_available;
