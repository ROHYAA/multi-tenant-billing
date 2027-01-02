-- Uploaded file contents. Render's free disk is wiped on deploy, so files live in the database.
CREATE TABLE stored_files (
    storage_key VARCHAR(500) PRIMARY KEY,
    content     BYTEA        NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
