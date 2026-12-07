-- Exercise the public 500 MiB file boundary and voice message type (6).
-- All successful inserts are rolled back so this script is safe to run repeatedly.

BEGIN;

INSERT INTO t_file (
    object_key, owner_id, conversation_id, original_name, expected_size, actual_size,
    claimed_content_type, detected_content_type, status, confirmed_at
) VALUES (
    'ci-500mib-boundary', 1, '1_2', 'large-file.bin', 524288000, 524288000,
    'application/octet-stream', 'application/octet-stream', 'ready', NOW()
);

INSERT INTO t_message (conversation_id, sender_id, receiver_id, msg_type, content)
VALUES ('1_2', 1, 2, 6, '[语音]');

DO $$
BEGIN
    BEGIN
        INSERT INTO t_file (
            object_key, owner_id, conversation_id, original_name, expected_size, actual_size,
            claimed_content_type, status
        ) VALUES (
            'ci-over-500mib-boundary', 1, '1_2', 'too-large.bin', 524288001, 524288001,
            'application/octet-stream', 'pending'
        );
        RAISE EXCEPTION 'expected the 500 MiB file-size constraint to reject 524288001 bytes';
    EXCEPTION
        WHEN check_violation THEN
            NULL;
    END;
END $$;

ROLLBACK;
