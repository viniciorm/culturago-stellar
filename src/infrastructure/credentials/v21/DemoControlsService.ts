import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { Keypair } from '@stellar/stellar-sdk';
import { domainError } from '@/domain/errors';
import { getPublicConfig, isPersistenceConfigured } from '@/infrastructure/config/env';
import { PostgreSQLIdentityStore } from '@/infrastructure/auth/PostgreSQLIdentityStore';
import { SessionService } from '@/infrastructure/auth/SessionService';
import { getPool, query, withTransaction } from '@/infrastructure/database/pool';
import { isDevEnvironmentForPublicDemo } from '@/infrastructure/credentials/v2/publicVerification';

export const DEMO_SYNTHETIC_ISSUER = {
  id: 'd1000001-0000-4000-8000-000000000001',
  slug: 'agrupacion-danza-viva-sintetica',
  displayName: 'Agrupación Danza Viva Sintética',
} as const;

export const DEMO_SYNTHETIC_SUBJECTS = [
  {
    id: 'd1000003-0000-4000-8000-000000000003',
    slug: 'camila-danzante-sintetica',
    displayName: 'Camila Danzante Sintética',
    artisticName: 'Kamila Nur',
    legalName: 'Camila Sintética Demo',
  },
  {
    id: 'd2000003-0000-4000-8000-000000000003',
    slug: 'valeria-solista-sintetica-d2',
    displayName: 'Valeria Solista Sintética',
    artisticName: 'Valeria Shams',
    legalName: 'Valeria Sintética Demo',
  },
  {
    id: 'd2000004-0000-4000-8000-000000000004',
    slug: 'elena-interprete-sintetica-d2',
    displayName: 'Elena Intérprete Sintética',
    artisticName: 'Elena Qamar',
    legalName: 'Elena Sintética Demo',
  },
] as const;

export const DEFAULT_DEMO_SESSION_WRITE_LIMIT = 5;
export const DEFAULT_DEMO_DAILY_WRITE_LIMIT = 40;
const ADVISORY_LOCK_NAMESPACE = 20261202;

export interface DemoOrganizerSessionRecord {
  sessionId: string;
  accountId: string;
  issuerEntityId: string;
  syntheticEventId: string;
  sessionCode: string;
  writeCount: number;
  createdAt: string;
}

export interface DemoWriteQuotaStatus {
  sessionUsed: number;
  sessionLimit: number;
  sessionRemaining: number;
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  utcDay: string;
}

export interface DedicatedDemoTestnetSignerConfig {
  signerAddress: string;
  signerSecret: string;
}

function readPositiveLimit(envKey: string, fallback: number): number {
  const raw = process.env[envKey]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || Number.isNaN(parsed) || parsed < 1) {
    throw domainError('INVALID_INPUT', `${envKey} debe ser un entero positivo`);
  }
  return parsed;
}

export function getConfiguredDemoSessionWriteLimit(): number {
  return readPositiveLimit(
    'CULTURAGO_DEMO_SESSION_WRITE_LIMIT',
    DEFAULT_DEMO_SESSION_WRITE_LIMIT
  );
}

export function getConfiguredDemoDailyWriteLimit(): number {
  return readPositiveLimit(
    'CULTURAGO_DEMO_DAILY_WRITE_LIMIT',
    DEFAULT_DEMO_DAILY_WRITE_LIMIT
  );
}

export function currentUtcDayKey(nowMs: number = Date.now()): {
  utcDay: string;
  dailyActorKey: string;
  resetAtMs: number;
} {
  const d = new Date(nowMs);
  const utcDay = d.toISOString().slice(0, 10);
  const nextUtcMidnight = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );
  const scope = process.env.CULTURAGO_DEMO_DAILY_QUOTA_SCOPE?.trim();
  return {
    utcDay,
    dailyActorKey: scope
      ? `demo_daily_writes:${scope}:${utcDay}`
      : `demo_daily_writes:${utcDay}`,
    resetAtMs: nextUtcMidnight,
  };
}

export function isDemoOrganizerSessionBootstrapAllowed(): boolean {
  const pub = getPublicConfig();
  if (pub.environment !== 'testnet') {
    return false;
  }
  if (!isPersistenceConfigured()) {
    return false;
  }
  if (process.env.CULTURAGO_DEMO_SESSIONS_ENABLED === 'false') {
    return false;
  }
  return (
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED === 'true' ||
    isDevEnvironmentForPublicDemo()
  );
}

export function getV21RegistryContractId(): string {
  const v21 =
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID?.trim() ||
    process.env.CREDENTIAL_REGISTRY_V21_CONTRACT_ID?.trim() ||
    null;
  if (!v21) {
    throw domainError(
      'STELLAR_UNAVAILABLE',
      'Falta configurar NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID para el registro Soroban V2.1'
    );
  }
  const pub = getPublicConfig();
  if (
    pub.credentialRegistryContractId &&
    pub.credentialRegistryContractId === v21 &&
    process.env.CULTURAGO_ALLOW_SHARED_V2_CONTRACT_FOR_TESTS !== 'true'
  ) {
    throw domainError(
      'INVALID_INPUT',
      'NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID debe ser distinto del contrato V2 original de noviembre'
    );
  }
  return v21;
}

/**
 * Dedicated Testnet signer for D2 organizer demo operations.
 * Hard-fails on mainnet and demo, enforces separation from admin, and never logs secrets.
 */
export function getDedicatedDemoTestnetSignerConfig(): DedicatedDemoTestnetSignerConfig {
  const pub = getPublicConfig();
  if (pub.environment !== 'testnet') {
    throw domainError(
      'INVALID_INPUT',
      `El firmante dedicado de demo solo está permitido en testnet (actual: ${pub.environment})`
    );
  }

  if (process.env.CULTURAGO_ALLOW_TESTNET_MUTATIONS !== 'true') {
    throw domainError(
      'UNAUTHORIZED',
      'Las escrituras en Stellar Testnet están deshabilitadas (se requiere CULTURAGO_ALLOW_TESTNET_MUTATIONS=true)'
    );
  }

  const signerSecret = (
    process.env.STELLAR_TESTNET_DEMO_SIGNER_SECRET ??
    process.env.STELLAR_TESTNET_OPERATOR_SECRET
  )?.trim();

  if (!signerSecret) {
    throw domainError(
      'INVALID_INPUT',
      'Se requiere STELLAR_TESTNET_DEMO_SIGNER_SECRET o STELLAR_TESTNET_OPERATOR_SECRET para firmar operaciones V2.1 en Testnet'
    );
  }

  let derivedAddress: string;
  try {
    derivedAddress = Keypair.fromSecret(signerSecret).publicKey();
  } catch {
    throw domainError(
      'INVALID_INPUT',
      'La llave del firmante dedicado de Testnet no es una semilla Ed25519 válida'
    );
  }

  const configuredAddress = (
    process.env.STELLAR_TESTNET_DEMO_SIGNER_ADDRESS ??
    process.env.STELLAR_TESTNET_OPERATOR_ADDRESS ??
    process.env.STELLAR_TESTNET_ISSUER_OPERATOR_ADDRESS
  )?.trim();

  if (configuredAddress && configuredAddress !== derivedAddress) {
    throw domainError(
      'INVALID_INPUT',
      'La semilla del firmante dedicado no coincide con la dirección pública configurada'
    );
  }

  const adminAddress = process.env.STELLAR_TESTNET_ADMIN_ADDRESS?.trim();
  if (adminAddress && derivedAddress === adminAddress) {
    throw domainError(
      'INVALID_INPUT',
      'El firmante dedicado de demo debe ser una cuenta distinta de STELLAR_TESTNET_ADMIN_ADDRESS'
    );
  }

  return {
    signerAddress: derivedAddress,
    signerSecret,
  };
}

// ============================================================================
// Serialized Submission Mutex (In-Process FIFO + PostgreSQL Advisory Lock)
// ============================================================================

const signerQueues = new Map<string, Promise<void>>();
let activeInsideSignerLock = 0;
let maxConcurrentInsideSignerLock = 0;
let totalSerializedSubmissions = 0;

export function resetSerializationMetricsForTests(): void {
  activeInsideSignerLock = 0;
  maxConcurrentInsideSignerLock = 0;
  totalSerializedSubmissions = 0;
}

export function getSerializationMetricsForTests(): {
  activeInsideSignerLock: number;
  maxConcurrentInsideSignerLock: number;
  totalSerializedSubmissions: number;
} {
  return {
    activeInsideSignerLock,
    maxConcurrentInsideSignerLock,
    totalSerializedSubmissions,
  };
}

/**
 * Serializes Soroban transaction simulation + signing + submission for a single
 * dedicated Testnet signer account so concurrent requests across sessions never
 * collide on classic account sequence numbers (`txBAD_SEQ`).
 */
export async function withSerializedSignerSubmission<T>(
  signerAddress: string,
  fn: () => Promise<T>
): Promise<T> {
  const lockKey = signerAddress.trim() || 'default-testnet-demo-signer';
  const previous = signerQueues.get(lockKey) ?? Promise.resolve();

  let releaseInProcess!: () => void;
  const currentGate = new Promise<void>((resolve) => {
    releaseInProcess = resolve;
  });
  const chained = previous.then(() => currentGate);
  signerQueues.set(lockKey, chained);

  await previous;

  const client = isPersistenceConfigured() ? await getPool().connect() : null;
  let pgLocked = false;

  try {
    if (client) {
      await client.query('SELECT pg_advisory_lock($1, hashtext($2))', [
        ADVISORY_LOCK_NAMESPACE,
        lockKey,
      ]);
      pgLocked = true;
    }

    activeInsideSignerLock += 1;
    totalSerializedSubmissions += 1;
    if (activeInsideSignerLock > maxConcurrentInsideSignerLock) {
      maxConcurrentInsideSignerLock = activeInsideSignerLock;
    }

    try {
      return await fn();
    } finally {
      activeInsideSignerLock -= 1;
    }
  } finally {
    if (client) {
      try {
        if (pgLocked) {
          await client.query('SELECT pg_advisory_unlock($1, hashtext($2))', [
            ADVISORY_LOCK_NAMESPACE,
            lockKey,
          ]);
        }
      } finally {
        client.release();
      }
    }
    releaseInProcess();
    if (signerQueues.get(lockKey) === chained) {
      signerQueues.delete(lockKey);
    }
  }
}

// ============================================================================
// Demo Session Provisioning & Lookup
// ============================================================================

function sha256Buffer(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

export async function getCurrentDemoOrganizerSession(): Promise<DemoOrganizerSessionRecord | null> {
  if (!isPersistenceConfigured()) return null;
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get('culturago_session')?.value;
  if (!sessionToken) return null;
  return getDemoOrganizerSessionByToken(sessionToken);
}

export async function getDemoOrganizerSessionByToken(
  sessionToken: string
): Promise<DemoOrganizerSessionRecord | null> {
  if (!isPersistenceConfigured() || !sessionToken) return null;
  const digest = sha256Buffer(sessionToken);
  const res = await query<{
    session_id: string;
    account_id: string;
    issuer_entity_id: string;
    synthetic_event_id: string;
    session_code: string;
    write_count: number;
    created_at: string;
  }>(
    `SELECT
       dos.session_id,
       dos.account_id,
       dos.issuer_entity_id,
       dos.synthetic_event_id,
       dos.session_code,
       dos.write_count,
       dos.created_at::text AS created_at
     FROM demo_organizer_sessions dos
     JOIN sessions s ON s.id = dos.session_id
     WHERE s.session_token_digest = $1
       AND s.revoked_at IS NULL
       AND s.idle_expires_at > NOW()
       AND s.absolute_expires_at > NOW()
     LIMIT 1`,
    [digest]
  );

  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    sessionId: row.session_id,
    accountId: row.account_id,
    issuerEntityId: row.issuer_entity_id,
    syntheticEventId: row.synthetic_event_id,
    sessionCode: row.session_code,
    writeCount: Number(row.write_count),
    createdAt: row.created_at,
  };
}

export interface ProvisionedDemoOrganizerSession {
  sessionToken: string;
  demoSession: DemoOrganizerSessionRecord;
  participationIds: string[];
}

/**
 * Provisions an isolated synthetic organizer demo session with its own opaque
 * `sessions` entry, `operator` account linked exclusively to the synthetic demo
 * issuer (`Agrupación Danza Viva Sintética`), and 3 isolated confirmed synthetic
 * participations scoped to `demo_session_id`.
 */
export async function provisionIsolatedDemoOrganizerSession(): Promise<ProvisionedDemoOrganizerSession> {
  if (!isDemoOrganizerSessionBootstrapAllowed()) {
    throw domainError(
      'UNAUTHORIZED',
      'Las sesiones de demostración aisladas solo están habilitadas en entorno DEV / Testnet'
    );
  }

  const tag = randomBytes(3).toString('hex').toUpperCase();
  const sessionCode = `DEMO-${tag}`;
  const accountId = randomUUID();
  const eventEntityId = randomUUID();
  const eventSlug = `muestra-sintetica-d2-${tag.toLowerCase()}-${eventEntityId.slice(0, 6)}`;
  const eventName = `Muestra Sintética Reemplazo V2.1 (${sessionCode})`;

  // 1. Idempotently ensure canonical synthetic demo issuer + synthetic performers exist
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO entities (id, kind, display_name, slug, country, city, status, is_public, active)
       VALUES ($1, 'organization', $2, $3, 'Chile', 'Santiago', 'verified', true, true)
       ON CONFLICT (id) DO NOTHING`,
      [
        DEMO_SYNTHETIC_ISSUER.id,
        DEMO_SYNTHETIC_ISSUER.displayName,
        DEMO_SYNTHETIC_ISSUER.slug,
      ]
    );
    await client.query(
      `INSERT INTO organizations (entity_id, organization_type, contact_name, contact_email)
       VALUES ($1, 'company', 'Coordinación Demo Sintética', 'demo-sintetica@culturago.example')
       ON CONFLICT (entity_id) DO NOTHING`,
      [DEMO_SYNTHETIC_ISSUER.id]
    );

    for (const subj of DEMO_SYNTHETIC_SUBJECTS) {
      await client.query(
        `INSERT INTO entities (id, kind, display_name, slug, country, city, status, is_public, active)
         VALUES ($1, 'person', $2, $3, 'Chile', 'Santiago', 'verified', true, true)
         ON CONFLICT (id) DO NOTHING`,
        [subj.id, subj.displayName, subj.slug]
      );
      await client.query(
        `INSERT INTO people (entity_id, legal_name, artistic_name, main_role)
         VALUES ($1, $2, $3, 'dancer')
         ON CONFLICT (entity_id) DO NOTHING`,
        [subj.id, subj.legalName, subj.artisticName]
      );
    }

    // Create isolated operator account + link to synthetic demo issuer
    await client.query(
      `INSERT INTO accounts (id, status) VALUES ($1, 'active')`,
      [accountId]
    );
    await client.query(
      `INSERT INTO account_roles (account_id, role) VALUES ($1, 'operator')`,
      [accountId]
    );
    await client.query(
      `INSERT INTO issuer_operators (issuer_entity_id, operator_account_id, active)
       VALUES ($1, $2, true)`,
      [DEMO_SYNTHETIC_ISSUER.id, accountId]
    );

    // Create session-exclusive synthetic event linked to the canonical synthetic demo issuer
    await client.query(
      `INSERT INTO entities (id, kind, display_name, slug, country, city, status, is_public, active)
       VALUES ($1, 'event', $2, $3, 'Chile', 'Santiago', 'verified', true, true)`,
      [eventEntityId, eventName, eventSlug]
    );
    await client.query(
      `INSERT INTO events (entity_id, name, year, start_date, end_date, location, organizer_entity_id)
       VALUES ($1, $2, 2026, '2026-12-20', '2026-12-21', 'Santiago, Chile (Sintético Testnet)', $3)`,
      [eventEntityId, eventName, DEMO_SYNTHETIC_ISSUER.id]
    );
  });

  // 2. Create opaque HTTP session with extended 2-hour idle TTL for demo evaluation
  const identityStore = new PostgreSQLIdentityStore();
  const sessionService = new SessionService(identityStore, {
    idleTtlMs: 2 * 60 * 60 * 1000,
    absoluteTtlMs: 24 * 60 * 60 * 1000,
  });
  const createdSession = await sessionService.create(accountId);

  // 3. Register demo_organizer_sessions row and 3 isolated confirmed synthetic participations
  const participationIds: string[] = [];
  const demoSession = await withTransaction(async (client) => {
    const demoRes = await client.query<{
      session_id: string;
      account_id: string;
      issuer_entity_id: string;
      synthetic_event_id: string;
      session_code: string;
      write_count: number;
      created_at: string;
    }>(
      `INSERT INTO demo_organizer_sessions (
         session_id,
         account_id,
         issuer_entity_id,
         synthetic_event_id,
         session_code,
         write_count
       ) VALUES ($1, $2, $3, $4, $5, 0)
       RETURNING
         session_id,
         account_id,
         issuer_entity_id,
         synthetic_event_id,
         session_code,
         write_count,
         created_at::text AS created_at`,
      [
        createdSession.id,
        accountId,
        DEMO_SYNTHETIC_ISSUER.id,
        eventEntityId,
        sessionCode,
      ]
    );

    for (let idx = 0; idx < DEMO_SYNTHETIC_SUBJECTS.length; idx++) {
      const subj = DEMO_SYNTHETIC_SUBJECTS[idx];
      const partId = randomUUID();
      const presCode = `DEC26-SINT-${tag}-0${idx + 1}`;
      await client.query(
        `INSERT INTO participations (
           id,
           subject_entity_id,
           event_id,
           state,
           presentation_code,
           demo_session_id
         ) VALUES ($1, $2, $3, 'participation_confirmed', $4, $5)`,
        [partId, subj.id, eventEntityId, presCode, createdSession.id]
      );
      participationIds.push(partId);
    }

    const row = demoRes.rows[0];
    return {
      sessionId: row.session_id,
      accountId: row.account_id,
      issuerEntityId: row.issuer_entity_id,
      syntheticEventId: row.synthetic_event_id,
      sessionCode: row.session_code,
      writeCount: Number(row.write_count),
      createdAt: row.created_at,
    };
  });

  return {
    sessionToken: createdSession.sessionToken,
    demoSession,
    participationIds,
  };
}

// ============================================================================
// Per-Session & Daily Write Quotas
// ============================================================================

export async function getDemoWriteQuotaStatus(
  demoSessionId: string | null,
  options?: {
    sessionLimitOverride?: number;
    dailyLimitOverride?: number;
    nowMs?: number;
  }
): Promise<DemoWriteQuotaStatus> {
  const sessionLimit =
    options?.sessionLimitOverride ?? getConfiguredDemoSessionWriteLimit();
  const dailyLimit =
    options?.dailyLimitOverride ?? getConfiguredDemoDailyWriteLimit();
  const nowMs = options?.nowMs ?? Date.now();
  const { utcDay, dailyActorKey } = currentUtcDayKey(nowMs);

  if (!isPersistenceConfigured()) {
    return {
      sessionUsed: 0,
      sessionLimit,
      sessionRemaining: sessionLimit,
      dailyUsed: 0,
      dailyLimit,
      dailyRemaining: dailyLimit,
      utcDay,
    };
  }

  let sessionUsed = 0;
  if (demoSessionId) {
    const sRes = await query<{ write_count: number }>(
      `SELECT write_count FROM demo_organizer_sessions WHERE session_id = $1`,
      [demoSessionId]
    );
    sessionUsed = Number(sRes.rows[0]?.write_count ?? 0);
  }

  const dRes = await query<{ count: number; reset_at: string | number }>(
    `SELECT count, reset_at
     FROM rate_budget_windows
     WHERE actor_id = $1 AND window_type = 'budget'`,
    [dailyActorKey]
  );

  let dailyUsed = 0;
  if (dRes.rows.length > 0) {
    const resetAt = Number(dRes.rows[0].reset_at);
    if (resetAt > nowMs) {
      dailyUsed = Number(dRes.rows[0].count);
    }
  }

  return {
    sessionUsed,
    sessionLimit,
    sessionRemaining: Math.max(0, sessionLimit - sessionUsed),
    dailyUsed,
    dailyLimit,
    dailyRemaining: Math.max(0, dailyLimit - dailyUsed),
    utcDay,
  };
}

/**
 * Atomically verifies and consumes 1 write unit against BOTH:
 *   1. The isolated demo session quota (`demo_organizer_sessions.write_count`)
 *   2. The global daily Testnet demo quota (`rate_budget_windows` under `demo_daily_writes:YYYY-MM-DD`)
 *
 * Rolls back cleanly if either quota is exhausted so neither counter drifts.
 */
export async function assertAndConsumeDemoWriteQuota(
  demoSessionId: string | null,
  options?: {
    sessionLimitOverride?: number;
    dailyLimitOverride?: number;
    nowMs?: number;
  }
): Promise<DemoWriteQuotaStatus> {
  const sessionLimit =
    options?.sessionLimitOverride ?? getConfiguredDemoSessionWriteLimit();
  const dailyLimit =
    options?.dailyLimitOverride ?? getConfiguredDemoDailyWriteLimit();
  const nowMs = options?.nowMs ?? Date.now();
  const { utcDay, dailyActorKey, resetAtMs } = currentUtcDayKey(nowMs);

  return withTransaction(async (client) => {
    let nextSessionUsed = 0;

    if (demoSessionId) {
      const sRes = await client.query<{ write_count: number }>(
        `SELECT write_count
         FROM demo_organizer_sessions
         WHERE session_id = $1
         FOR UPDATE`,
        [demoSessionId]
      );
      if (sRes.rows.length === 0) {
        throw domainError('UNAUTHORIZED', 'Sesión de demostración no encontrada');
      }
      const currentSessionUsed = Number(sRes.rows[0].write_count);
      if (currentSessionUsed >= sessionLimit) {
        throw domainError(
          'RATE_LIMITED',
          `Límite de escritura por sesión alcanzado (${currentSessionUsed}/${sessionLimit} operaciones en esta sesión demo).`
        );
      }
      nextSessionUsed = currentSessionUsed + 1;
    }

    // Check daily budget before mutating
    const existingDaily = await client.query<{
      count: number;
      reset_at: string | number;
    }>(
      `SELECT count, reset_at
       FROM rate_budget_windows
       WHERE actor_id = $1 AND window_type = 'budget'
       FOR UPDATE`,
      [dailyActorKey]
    );

    const currentDailyUsed =
      existingDaily.rows.length > 0 && Number(existingDaily.rows[0].reset_at) > nowMs
        ? Number(existingDaily.rows[0].count)
        : 0;

    if (currentDailyUsed >= dailyLimit) {
      throw domainError(
        'RATE_LIMITED',
        `Límite diario de escritura de la demo alcanzado (${currentDailyUsed}/${dailyLimit} operaciones hoy en Stellar Testnet).`
      );
    }

    const nextDailyUsed = currentDailyUsed + 1;

    if (demoSessionId) {
      await client.query(
        `UPDATE demo_organizer_sessions
         SET write_count = $2, updated_at = NOW()
         WHERE session_id = $1`,
        [demoSessionId, nextSessionUsed]
      );
    }

    await client.query(
      `INSERT INTO rate_budget_windows (actor_id, window_type, count, reset_at)
       VALUES ($1, 'budget', $2, $3)
       ON CONFLICT (actor_id, window_type) DO UPDATE
       SET count = $2,
           reset_at = CASE
             WHEN rate_budget_windows.reset_at <= $4 THEN $3
             ELSE rate_budget_windows.reset_at
           END`,
      [dailyActorKey, nextDailyUsed, resetAtMs, nowMs]
    );

    return {
      sessionUsed: nextSessionUsed,
      sessionLimit,
      sessionRemaining: Math.max(0, sessionLimit - nextSessionUsed),
      dailyUsed: nextDailyUsed,
      dailyLimit,
      dailyRemaining: Math.max(0, dailyLimit - nextDailyUsed),
      utcDay,
    };
  });
}
