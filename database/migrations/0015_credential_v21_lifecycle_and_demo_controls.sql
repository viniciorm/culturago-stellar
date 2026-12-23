-- ============================================================================
-- Migration 0015: Credential V2.1 Lifecycle (Replace & Revoke) & Demo Controls
-- CulturaGO Core Domain Schema — Instawards December 2026 (Week 2 / D2)
-- Idempotencia estricta: reejecutable N veces sin errores dentro de transacción.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTENSIÓN IDEMPOTENTE DE TIPOS ENUMERADOS
-- ----------------------------------------------------------------------------

ALTER TYPE credential_status ADD VALUE IF NOT EXISTS 'replaced';
ALTER TYPE operation_kind ADD VALUE IF NOT EXISTS 'replace_credential';

-- ----------------------------------------------------------------------------
-- 2. SESIONES DEMO AISLADAS PARA /organizer (Testnet V2.1)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS demo_organizer_sessions (
    session_id UUID PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    issuer_entity_id UUID NOT NULL REFERENCES entities(id) ON DELETE RESTRICT,
    synthetic_event_id UUID NOT NULL REFERENCES events(entity_id) ON DELETE RESTRICT,
    session_code VARCHAR(32) NOT NULL UNIQUE,
    write_count INTEGER NOT NULL DEFAULT 0 CHECK (write_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_demo_organizer_sessions_account
    ON demo_organizer_sessions (account_id);

DROP TRIGGER IF EXISTS trg_demo_organizer_sessions_modtime ON demo_organizer_sessions;
CREATE TRIGGER trg_demo_organizer_sessions_modtime
    BEFORE UPDATE ON demo_organizer_sessions
    FOR EACH ROW EXECUTE FUNCTION update_modified_column();

-- ----------------------------------------------------------------------------
-- 3. AISLAMIENTO POR SESIÓN EN PARTICIPACIONES SINTÉTICAS
-- ----------------------------------------------------------------------------

ALTER TABLE participations
    ADD COLUMN IF NOT EXISTS demo_session_id UUID;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_participations_demo_session'
    ) THEN
        ALTER TABLE participations
            ADD CONSTRAINT fk_participations_demo_session
            FOREIGN KEY (demo_session_id)
            REFERENCES demo_organizer_sessions(session_id)
            ON DELETE RESTRICT;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_participations_demo_session
    ON participations (demo_session_id, created_at ASC)
    WHERE demo_session_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. VÍNCULOS V2.1, CONTRATO DE REGISTRO Y SESIÓN DEMO EN `credentials`
-- ----------------------------------------------------------------------------

ALTER TABLE credentials
    ADD COLUMN IF NOT EXISTS registry_contract_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS replaced_by_credential_id UUID REFERENCES credentials(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS replaces_credential_id UUID REFERENCES credentials(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS replaced_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS replaced_ledger INTEGER,
    ADD COLUMN IF NOT EXISTS replacement_preset_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS demo_session_id UUID;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_credentials_demo_session'
    ) THEN
        ALTER TABLE credentials
            ADD CONSTRAINT fk_credentials_demo_session
            FOREIGN KEY (demo_session_id)
            REFERENCES demo_organizer_sessions(session_id)
            ON DELETE RESTRICT;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_credentials_no_self_replacement'
    ) THEN
        ALTER TABLE credentials
            ADD CONSTRAINT chk_credentials_no_self_replacement
            CHECK (
                (replaced_by_credential_id IS NULL OR replaced_by_credential_id <> id)
                AND
                (replaces_credential_id IS NULL OR replaces_credential_id <> id)
            );
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. UNICIDAD V2/V2.1: UN SOLO SUCESOR POR CREDENCIAL Y UNA ACTIVA POR SCOPE
-- ----------------------------------------------------------------------------

-- Nota: Se usa `status != 'revoked' AND replaced_at IS NULL` (operadores IMMUTABLE)
-- para poder crearse dentro de la misma transacción SQL que `ALTER TYPE ... ADD VALUE`
-- en PostgreSQL 16/17 sin depender de `status::text` (STABLE) ni del nuevo literal enum.
DROP INDEX IF EXISTS uq_credentials_participant_guest_non_revoked;
CREATE UNIQUE INDEX uq_credentials_participant_guest_non_revoked
    ON credentials (subject_entity_id, event_id, credential_family, participation_id)
    WHERE credential_family IN ('participant', 'guest')
      AND status != 'revoked'
      AND replaced_at IS NULL;

-- Garantiza a nivel de esquema que una credencial reemplazada tenga a lo sumo UN sucesor
CREATE UNIQUE INDEX IF NOT EXISTS uq_credentials_replaces_single_successor
    ON credentials (replaces_credential_id)
    WHERE replaces_credential_id IS NOT NULL;

-- Garantiza que cada sucesor apunte como máximo desde un único registro reemplazado
CREATE UNIQUE INDEX IF NOT EXISTS uq_credentials_replaced_by_single_target
    ON credentials (replaced_by_credential_id)
    WHERE replaced_by_credential_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_credentials_demo_session
    ON credentials (demo_session_id, created_at DESC)
    WHERE demo_session_id IS NOT NULL;
