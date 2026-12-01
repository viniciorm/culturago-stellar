#!/usr/bin/env node
/**
 * Prepares the third synthetic credential candidate (`D4-SINT-001`) for Week 4 (D4)
 * using the agreed synthetic issuer (`Agrupación Danza Viva Sintética`) and synthetic
 * subject (`Camila Danzante Sintética` / "Kamila Nur"), preserving all historical
 * credentials (`D1-SINT-001`, `D1-SINT-003` / `cg2_5bjYVuqiWWw0JEWP`, `D3-SINT-001` /
 * `cg2_qrxLiD7HACX_RFd7`).
 *
 * SAFETY GUARDRAILS:
 *   - Refuses to touch any production or real Festival (`fdvc`/`prod`/`festival`) database.
 *   - Only allows local `*_test` databases or explicitly authorized `culturago_dev` when
 *     `CULTURAGO_ALLOW_DEV_DB_PREP=true`.
 *   - NEVER enables `CULTURAGO_ALLOW_TESTNET_MUTATIONS` and NEVER submits Stellar transactions.
 */
import { createHash } from 'node:crypto';
import pg from 'pg';

const { Client } = pg;

export const D4_SYNTHETIC_FIXTURES = {
  synthetic: true,
  issuerId: 'd1000001-0000-4000-8000-000000000001',
  issuerSlug: 'agrupacion-danza-viva-sintetica',
  issuerName: 'Agrupación Danza Viva Sintética',
  subjectId: 'd1000003-0000-4000-8000-000000000003',
  subjectSlug: 'camila-danzante-sintetica',
  subjectDisplayName: 'Camila Danzante Sintética',
  subjectArtisticName: 'Kamila Nur',
  eventId: 'd4000001-0000-4000-8000-000000000001',
  eventSlug: 'cierre-sintetico-d4-release-mvp-2026',
  eventName: 'Cierre Sintético D4 Release MVP 2026',
  eventYear: 2026,
  eventStartDate: '2026-12-03',
  eventEndDate: '2026-12-04',
  eventLocation: 'Ñuñoa, Santiago',
  participationId: 'd4000002-0000-4000-8000-000000000002',
  presentationCode: 'D4-SINT-001',
  credentialFamily: 'participant',
  participationMode: 'solo',
  evidenceRole: 'confirmed_solo_performance',
  operatorAccountId: 'd4000004-0000-4000-8000-000000000004',
  claimId: 'd4000003-0000-4000-8000-000000000003',
  claimCode: 'D4-SINTETICO-2026',
};

export function deriveD4PreparedOnChainIdentifiers() {
  const issuerIdHex = createHash('sha256')
    .update(`culturago.entity.v1\0${D4_SYNTHETIC_FIXTURES.issuerId}`)
    .digest('hex');
  const subjectIdHex = createHash('sha256')
    .update(`culturago.entity.v1\0${D4_SYNTHETIC_FIXTURES.subjectId}`)
    .digest('hex');
  const eventIdHex = createHash('sha256')
    .update(`culturago.entity.v1\0${D4_SYNTHETIC_FIXTURES.eventId}`)
    .digest('hex');
  const scopeIdHex = createHash('sha256')
    .update(`culturago.participation.v2\0${D4_SYNTHETIC_FIXTURES.participationId}`)
    .digest('hex');

  const familyU32 = Buffer.alloc(4);
  familyU32.writeUInt32BE(101, 0);
  const businessKeyHex = createHash('sha256')
    .update(
      Buffer.concat([
        Buffer.from('culturago.registry.v2\0', 'utf8'),
        Buffer.from(subjectIdHex, 'hex'),
        Buffer.from(eventIdHex, 'hex'),
        familyU32,
        Buffer.from(scopeIdHex, 'hex'),
      ])
    )
    .digest('hex');

  return {
    familyCode: 101,
    hashSchema: 2,
    issuerIdHex,
    subjectIdHex,
    eventIdHex,
    scopeIdHex,
    businessKeyHex,
  };
}

export function validateD4PrepDatabaseUrl(connectionString, allowDevDb = false) {
  if (!connectionString) {
    throw new Error('D4 prep guard: DATABASE_URL or TEST_DATABASE_URL is required');
  }
  const parsed = new URL(connectionString);
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`D4 prep guard: unsupported protocol '${parsed.protocol}'`);
  }
  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName || /(prod|festival|fdvc)/i.test(dbName) || dbName === 'culturago') {
    throw new Error(
      `D4 prep guard: refusing database '${dbName}'. Production/Festival databases are strictly prohibited`
    );
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalTest =
    (host === '127.0.0.1' || host === 'localhost') && /^[a-z0-9_]+_test$/i.test(dbName);
  const isExplicitDev = allowDevDb && dbName === 'culturago_dev';
  if (!isLocalTest && !isExplicitDev) {
    throw new Error(
      `D4 prep guard: refusing host='${host}' db='${dbName}'. Only local '*_test' (or 'culturago_dev' with CULTURAGO_ALLOW_DEV_DB_PREP=true) is allowed`
    );
  }
  return dbName;
}

export async function prepareD4SyntheticIssuance(
  connectionString,
  options = { allowDevDb: false, seedClaimChallenge: true }
) {
  const expectedDbName = validateD4PrepDatabaseUrl(
    connectionString,
    Boolean(options.allowDevDb)
  );
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const dbCheck = await client.query('SELECT current_database() AS db_name');
    const activeDb = dbCheck.rows[0]?.db_name ?? '';
    if (activeDb !== expectedDbName) {
      throw new Error(
        `D4 prep guard: active database '${activeDb}' does not match '${expectedDbName}'`
      );
    }

    await client.query('BEGIN');

    // Upsert agreed synthetic issuer, subject, and D4 synthetic event (idempotent, non-destructive)
    await client.query(
      `INSERT INTO entities (id, kind, display_name, slug, country, city, status, is_public, active)
       VALUES
         ($1, 'organization', $2, $3, 'Chile', 'Santiago', 'verified', true, true),
         ($4, 'person', $5, $6, 'Chile', 'Santiago', 'verified', true, true),
         ($7, 'event', $8, $9, 'Chile', 'Ñuñoa, Santiago', 'verified', true, true)
       ON CONFLICT (id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         slug = EXCLUDED.slug,
         status = EXCLUDED.status,
         is_public = EXCLUDED.is_public,
         active = EXCLUDED.active`,
      [
        D4_SYNTHETIC_FIXTURES.issuerId,
        D4_SYNTHETIC_FIXTURES.issuerName,
        D4_SYNTHETIC_FIXTURES.issuerSlug,
        D4_SYNTHETIC_FIXTURES.subjectId,
        D4_SYNTHETIC_FIXTURES.subjectDisplayName,
        D4_SYNTHETIC_FIXTURES.subjectSlug,
        D4_SYNTHETIC_FIXTURES.eventId,
        D4_SYNTHETIC_FIXTURES.eventName,
        D4_SYNTHETIC_FIXTURES.eventSlug,
      ]
    );

    await client.query(
      `INSERT INTO organizations (entity_id, organization_type, contact_name, contact_email)
       VALUES ($1, 'school', 'Contacto Sintético D1', 'operador.sintetico@example.test')
       ON CONFLICT (entity_id) DO NOTHING`,
      [D4_SYNTHETIC_FIXTURES.issuerId]
    );

    await client.query(
      `INSERT INTO people (entity_id, legal_name, artistic_name, main_role)
       VALUES ($1, 'Camila Legal Sintética', $2, 'dancer')
       ON CONFLICT (entity_id) DO UPDATE SET
         artistic_name = EXCLUDED.artistic_name,
         main_role = EXCLUDED.main_role`,
      [D4_SYNTHETIC_FIXTURES.subjectId, D4_SYNTHETIC_FIXTURES.subjectArtisticName]
    );

    await client.query(
      `INSERT INTO events (entity_id, name, year, start_date, end_date, location, organizer_entity_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (entity_id) DO UPDATE SET
         name = EXCLUDED.name,
         year = EXCLUDED.year,
         start_date = EXCLUDED.start_date,
         end_date = EXCLUDED.end_date,
         location = EXCLUDED.location,
         organizer_entity_id = EXCLUDED.organizer_entity_id`,
      [
        D4_SYNTHETIC_FIXTURES.eventId,
        D4_SYNTHETIC_FIXTURES.eventName,
        D4_SYNTHETIC_FIXTURES.eventYear,
        D4_SYNTHETIC_FIXTURES.eventStartDate,
        D4_SYNTHETIC_FIXTURES.eventEndDate,
        D4_SYNTHETIC_FIXTURES.eventLocation,
        D4_SYNTHETIC_FIXTURES.issuerId,
      ]
    );

    // Upsert confirmed synthetic participation D4-SINT-001 without touching any issued credential
    await client.query(
      `INSERT INTO participations (id, subject_entity_id, event_id, state, presentation_code)
       VALUES ($1, $2, $3, 'participation_confirmed', $4)
       ON CONFLICT (id) DO UPDATE SET
         state = 'participation_confirmed',
         presentation_code = EXCLUDED.presentation_code`,
      [
        D4_SYNTHETIC_FIXTURES.participationId,
        D4_SYNTHETIC_FIXTURES.subjectId,
        D4_SYNTHETIC_FIXTURES.eventId,
        D4_SYNTHETIC_FIXTURES.presentationCode,
      ]
    );

    if (options.seedClaimChallenge !== false) {
      // Only refresh D4's dedicated synthetic operator claim if not yet active
      const existingAcc = await client.query(
        `SELECT status FROM accounts WHERE id = $1`,
        [D4_SYNTHETIC_FIXTURES.operatorAccountId]
      );
      if (existingAcc.rowCount === 0) {
        await client.query(
          `INSERT INTO accounts (id, status, person_entity_id, wallet_contract_address)
           VALUES ($1, 'pending_claim', NULL, 'CD4SIMULATEDOPERATORWALLET000000000000000000000000000004')`,
          [D4_SYNTHETIC_FIXTURES.operatorAccountId]
        );
      }
      await client.query(
        `INSERT INTO account_roles (account_id, role)
         VALUES ($1, 'operator')
         ON CONFLICT DO NOTHING`,
        [D4_SYNTHETIC_FIXTURES.operatorAccountId]
      );
      await client.query(
        `INSERT INTO issuer_operators (issuer_entity_id, operator_account_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [D4_SYNTHETIC_FIXTURES.issuerId, D4_SYNTHETIC_FIXTURES.operatorAccountId]
      );

      if (existingAcc.rowCount === 0 || existingAcc.rows[0].status === 'pending_claim') {
        const tokenDigest = createHash('sha256')
          .update(D4_SYNTHETIC_FIXTURES.claimCode)
          .digest();
        await client.query(
          `DELETE FROM auth_challenges WHERE id = $1 AND consumed_at IS NULL`,
          [D4_SYNTHETIC_FIXTURES.claimId]
        );
        await client.query(
          `INSERT INTO auth_challenges (id, challenge_digest, purpose, account_id, expires_at)
           VALUES ($1, $2, 'claim_account', $3, NOW() + INTERVAL '14 days')
           ON CONFLICT (id) DO NOTHING`,
          [
            D4_SYNTHETIC_FIXTURES.claimId,
            tokenDigest,
            D4_SYNTHETIC_FIXTURES.operatorAccountId,
          ]
        );
      }
    }

    const existingCred = await client.query(
      `SELECT public_id, status, payload_digest, issued_ledger
       FROM credentials
       WHERE participation_id = $1 AND status != 'revoked'`,
      [D4_SYNTHETIC_FIXTURES.participationId]
    );

    await client.query('COMMIT');
    return {
      fixtures: D4_SYNTHETIC_FIXTURES,
      onChainIdentifiers: deriveD4PreparedOnChainIdentifiers(),
      alreadyIssuedCredential: existingCred.rows[0] ?? null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const dbUrl =
    process.env.TEST_DATABASE_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:test@127.0.0.1:5433/culturago_test';

  prepareD4SyntheticIssuance(dbUrl, {
    allowDevDb: process.env.CULTURAGO_ALLOW_DEV_DB_PREP === 'true',
    seedClaimChallenge: !process.argv.includes('--no-claim'),
  })
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('Failed to prepare D4-SINT-001:', err.message);
      process.exit(1);
    });
}
