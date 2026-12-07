BEGIN;

ALTER TABLE t_file
    DROP CONSTRAINT IF EXISTS ck_file_expected_size;
ALTER TABLE t_file
    ADD CONSTRAINT ck_file_expected_size
    CHECK (expected_size >= 0 AND expected_size <= 524288000);

ALTER TABLE t_file
    DROP CONSTRAINT IF EXISTS ck_file_actual_size;
ALTER TABLE t_file
    ADD CONSTRAINT ck_file_actual_size
    CHECK (actual_size IS NULL OR (actual_size >= 0 AND actual_size <= 524288000));

ALTER TABLE t_message
    DROP CONSTRAINT IF EXISTS ck_message_msg_type;
ALTER TABLE t_message
    ADD CONSTRAINT ck_message_msg_type
    CHECK (msg_type IN (1, 2, 3, 4, 5, 6));

COMMIT;
