-- OEM Clients + Contacts tables
-- Run on the VPS: psql $DATABASE_URL -f migrate_oem_clients.sql

CREATE TABLE IF NOT EXISTS oem_clients (
    id                  SERIAL PRIMARY KEY,
    oem_brand           VARCHAR(100)  NOT NULL,
    name                VARCHAR(200)  NOT NULL,
    region              VARCHAR(100),
    city                VARCHAR(100),
    state               VARCHAR(100),
    phone               VARCHAR(50),
    email               VARCHAR(200),
    status              VARCHAR(50)   NOT NULL DEFAULT 'active',
    notes               TEXT,
    responsible_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS oem_client_contacts (
    id          SERIAL PRIMARY KEY,
    client_id   INT          NOT NULL REFERENCES oem_clients(id) ON DELETE CASCADE,
    name        VARCHAR(200) NOT NULL,
    designation VARCHAR(200),
    phone       VARCHAR(50),
    email       VARCHAR(200),
    is_primary  BOOLEAN      NOT NULL DEFAULT FALSE,
    notes       TEXT,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oem_client_contacts_client_id ON oem_client_contacts(client_id);
