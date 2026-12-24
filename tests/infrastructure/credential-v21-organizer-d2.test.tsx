// @vitest-environment jsdom
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { closePool, query } from '@/infrastructure/database/pool';
import { InMemoryChainTransport } from '@/infrastructure/stellar/InMemoryChainTransport';
import { DEMO_CONFIG, MockSigner } from '@/infrastructure/stellar/MockStellarGateway';
import { PostgreSQLOperationStore } from '@/infrastructure/stellar/PostgreSQLOperationStore';
import { SorobanStellarGateway } from '@/infrastructure/stellar/SorobanStellarGateway';
import {
  armV21InterruptionBeforeLocalDbUpdateForTests,
  setCredentialV21GatewayBundleForTests,
} from '@/infrastructure/credentials/v21/CredentialV21LifecycleService';
import {
  currentUtcDayKey,
  getSerializationMetricsForTests,
  provisionIsolatedDemoOrganizerSession,
  resetSerializationMetricsForTests,
} from '@/infrastructure/credentials/v21/DemoControlsService';
import {
  getOrganizerV21SessionSnapshot,
  issueSyntheticCredentialV21FromOrganizer,
  replaceCredentialV21FromOrganizer,
  revokeCredentialV21FromOrganizer,
} from '@/app/organizer/credential-v21-actions';
import OrganizerPanel from '@/app/organizer/page';
import {
  assertIsolatedTestDatabase,
  validateTestDatabaseUrl,
} from '../fixtures/assertIsolatedTestDatabase';

const testDbUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:test@127.0.0.1:5433/culturago_test';
validateTestDatabaseUrl(testDbUrl);
process.env.DATABASE_URL = testDbUrl;
process.env.NEXT_PUBLIC_CULTURAGO_ENV = 'testnet';
process.env.NEXT_PUBLIC_ENVIRONMENT = 'development';
process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE =
  'Test SDF Network ; September 2015';
process.env.NEXT_PUBLIC_STELLAR_RPC_URL = 'https://soroban-testnet.stellar.org';
process.env.NEXT_PUBLIC_STELLAR_EXPLORER_BASE =
  'https://stellar.expert/explorer/testnet';
process.env.WEBAUTHN_RP_ID = 'localhost';
process.env.WEBAUTHN_ORIGINS = 'http://localhost:3000';

const NOVEMBER_V2_CONTRACT =
  'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6';
const DECEMBER_V21_CONTRACT =
  'CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y';
const DEDICATED_OPERATOR_ADDRESS =
  'GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL';

const sessionCookieState = vi.hoisted(() => ({
  token: null as string | null,
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'culturago_session' && sessionCookieState.token
        ? { name: 'culturago_session', value: sessionCookieState.token }
        : undefined,
    set: (name: string, value: string) => {
      if (name === 'culturago_session') {
        sessionCookieState.token = value;
      }
    },
    delete: (name: string) => {
      if (name === 'culturago_session') {
        sessionCookieState.token = null;
      }
    },
  }),
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

describe('December 2026 · Week 2 (D2): /organizer V2.1 Workflow, Selector Integrity, Outbox-First Reconciliation & Demo Controls', () => {
  let transport: InMemoryChainTransport;
  let pgOperationStore: PostgreSQLOperationStore;
  const createdDemoSessionIds: string[] = [];
  const createdAccountIds: string[] = [];
  const createdSyntheticEventIds: string[] = [];
  let dbGuardVerified = false;

  async function resetDailyBudgetForTests() {
    const { dailyActorKey } = currentUtcDayKey();
    await query(
      `DELETE FROM rate_budget_windows WHERE actor_id = $1 AND window_type = 'budget'`,
      [dailyActorKey]
    );
  }

  async function createTrackedDemoSession() {
    const provisioned = await provisionIsolatedDemoOrganizerSession();
    createdDemoSessionIds.push(provisioned.demoSession.sessionId);
    createdAccountIds.push(provisioned.demoSession.accountId);
    createdSyntheticEventIds.push(provisioned.demoSession.syntheticEventId);
    return provisioned;
  }

  beforeAll(async () => {
    await assertIsolatedTestDatabase(testDbUrl, query);
    dbGuardVerified = true;

    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID = NOVEMBER_V2_CONTRACT;
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID =
      DECEMBER_V21_CONTRACT;
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED = 'true';
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '10';
    process.env.CULTURAGO_DEMO_DAILY_WRITE_LIMIT = '50';

    pgOperationStore = new PostgreSQLOperationStore();
  });

  beforeEach(async () => {
    cleanup();
    armV21InterruptionBeforeLocalDbUpdateForTests(null);
    resetSerializationMetricsForTests();
    process.env.NEXT_PUBLIC_CULTURAGO_ENV = 'testnet';
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID = NOVEMBER_V2_CONTRACT;
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID =
      DECEMBER_V21_CONTRACT;
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED = 'true';
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '10';
    process.env.CULTURAGO_DEMO_DAILY_WRITE_LIMIT = '50';
    await resetDailyBudgetForTests();

    transport = new InMemoryChainTransport();
    const v21Config = {
      ...DEMO_CONFIG,
      environment: 'testnet' as const,
      networkPassphrase: 'Test SDF Network ; September 2015',
      credentialRegistryContractId: DECEMBER_V21_CONTRACT,
      explorerBase: 'https://stellar.expert/explorer/testnet',
    };
    const gateway = new SorobanStellarGateway(
      v21Config,
      transport,
      pgOperationStore,
      new MockSigner(DEDICATED_OPERATOR_ADDRESS)
    );
    setCredentialV21GatewayBundleForTests({
      gateway,
      store: pgOperationStore,
      contractId: DECEMBER_V21_CONTRACT,
      operatorAddress: DEDICATED_OPERATOR_ADDRESS,
    });
  });

  afterAll(async () => {
    cleanup();
    setCredentialV21GatewayBundleForTests(null);
    armV21InterruptionBeforeLocalDbUpdateForTests(null);

    if (!dbGuardVerified) {
      await closePool();
      return;
    }

    if (createdDemoSessionIds.length > 0) {
      await query(
        `DELETE FROM stellar_operations
         WHERE (payload->'context'->'issuancePlan'->>'demoSessionId') = ANY($1::text[])
            OR (payload->'context'->'replacementPlan'->>'demoSessionId') = ANY($1::text[])
            OR (payload->'context'->'revocationPlan'->>'demoSessionId') = ANY($1::text[])`,
        [createdDemoSessionIds]
      );
      await query(
        `UPDATE credentials
         SET replaced_by_credential_id = NULL,
             replaces_credential_id = NULL
         WHERE demo_session_id = ANY($1::uuid[])`,
        [createdDemoSessionIds]
      );
      await query(
        `DELETE FROM credentials WHERE demo_session_id = ANY($1::uuid[])`,
        [createdDemoSessionIds]
      );
      await query(
        `DELETE FROM participations WHERE demo_session_id = ANY($1::uuid[])`,
        [createdDemoSessionIds]
      );
      await query(
        `DELETE FROM demo_organizer_sessions WHERE session_id = ANY($1::uuid[])`,
        [createdDemoSessionIds]
      );
    }

    if (createdSyntheticEventIds.length > 0) {
      await query(
        `DELETE FROM events WHERE entity_id = ANY($1::uuid[])`,
        [createdSyntheticEventIds]
      );
      await query(
        `DELETE FROM entities WHERE id = ANY($1::uuid[])`,
        [createdSyntheticEventIds]
      );
    }

    if (createdAccountIds.length > 0) {
      await query(
        `DELETE FROM issuer_operators WHERE operator_account_id = ANY($1::uuid[])`,
        [createdAccountIds]
      );
      await query(
        `DELETE FROM sessions WHERE account_id = ANY($1::uuid[])`,
        [createdAccountIds]
      );
      await query(
        `DELETE FROM account_roles WHERE account_id = ANY($1::uuid[])`,
        [createdAccountIds]
      );
      await query(
        `DELETE FROM accounts WHERE id = ANY($1::uuid[])`,
        [createdAccountIds]
      );
    }

    await resetDailyBudgetForTests();
    await closePool();
  });

  it('1. Organizer UI workflow & Selector Integrity: matches visible selection with submitted credential across issue -> select -> replace with preset -> revoke', async () => {
    const session = await createTrackedDemoSession();
    sessionCookieState.token = session.sessionToken;

    // Issue two synthetic credentials in this isolated demo session
    const issued1 = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session.participationIds[0],
      participationMode: 'solo',
    });
    const issued2 = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session.participationIds[1],
      participationMode: 'solo',
    });

    const cred1PublicId = issued1.result.credential.publicId;
    const cred2PublicId = issued2.result.credential.publicId;
    expect(cred1PublicId).not.toBe(cred2PublicId);

    // Render /organizer UI as this demo session
    const pageJsx = await OrganizerPanel({});
    render(pageJsx);

    const credSelect = screen.getByTestId(
      'd2-credential-select'
    ) as HTMLSelectElement;
    expect(credSelect.options.length).toBe(2);

    // Explicitly select the SECOND credential (cred2PublicId) in the UI selector
    fireEvent.change(credSelect, { target: { value: cred2PublicId } });
    expect(credSelect.value).toBe(cred2PublicId);

    // Verify the "Credencial seleccionada" summary card matches the selector 1:1
    const selectedCard = screen.getByTestId('d2-selected-credential-card');
    expect(selectedCard.getAttribute('data-selected-public-id')).toBe(
      cred2PublicId
    );
    expect(screen.getByTestId('d2-selected-credential-id').textContent).toBe(
      cred2PublicId
    );
    expect(
      screen.getByTestId('d2-selected-credential-digest').textContent
    ).toBe(issued2.result.credential.payloadDigest);

    // Select replacement preset `preset_group_ensemble_mode` and submit
    const presetSelect = screen.getByTestId(
      'd2-replacement-preset-select'
    ) as HTMLSelectElement;
    fireEvent.change(presetSelect, {
      target: { value: 'preset_group_ensemble_mode' },
    });

    const submitBtn = screen.getByTestId('d2-lifecycle-submit');
    expect(submitBtn.textContent).toContain(cred2PublicId);
    fireEvent.click(submitBtn);

    // Wait for confirmed replacement result in UI
    await waitFor(() => {
      expect(screen.getByTestId('d2-operation-result')).toBeTruthy();
    });

    const resultBox = screen.getByTestId('d2-operation-result');
    expect(resultBox.textContent).toContain('Reemplazo atómico confirmado');
    expect(resultBox.textContent).toContain(cred2PublicId);

    // Verify cred1 was NOT touched (still active `issued`), while cred2 is `replaced`
    // and its new successor B2 is now automatically selected in the active selector!
    const dbCred1 = await query<{ status: string }>(
      `SELECT status::text AS status FROM credentials WHERE public_id = $1`,
      [cred1PublicId]
    );
    const dbCred2 = await query<{
      status: string;
      replaced_by_credential_id: string | null;
    }>(
      `SELECT status::text AS status, replaced_by_credential_id FROM credentials WHERE public_id = $1`,
      [cred2PublicId]
    );
    expect(dbCred1.rows[0].status).toBe('issued');
    expect(dbCred2.rows[0].status).toBe('replaced');
    expect(dbCred2.rows[0].replaced_by_credential_id).toBeTruthy();

    const succRes = await query<{ public_id: string; status: string }>(
      `SELECT public_id, status::text AS status FROM credentials WHERE id = $1`,
      [dbCred2.rows[0].replaced_by_credential_id]
    );
    const successorB2PublicId = succRes.rows[0].public_id;
    expect(succRes.rows[0].status).toBe('issued');

    // Crucially: after replacement, cred2PublicId is removed from eligible selector options
    // and the visible selector + selected card now both point to successorB2PublicId!
    expect(credSelect.value).toBe(successorB2PublicId);
    expect(
      screen
        .getByTestId('d2-selected-credential-card')
        .getAttribute('data-selected-public-id')
    ).toBe(successorB2PublicId);

    // Switch action to Revoke and revoke the newly selected successorB2PublicId
    fireEvent.click(screen.getByTestId('d2-action-revoke'));
    const revReasonSelect = screen.getByTestId(
      'd2-revocation-preset-select'
    ) as HTMLSelectElement;
    fireEvent.change(revReasonSelect, {
      target: { value: 'revocation_attendance_rectification' },
    });
    expect(screen.getByTestId('d2-lifecycle-submit').textContent).toContain(
      successorB2PublicId
    );
    fireEvent.click(screen.getByTestId('d2-lifecycle-submit'));

    await waitFor(() => {
      expect(
        screen.getByTestId('d2-operation-result').textContent
      ).toContain(`Revocación confirmada (${successorB2PublicId})`);
    });

    const dbSuccAfterRevoke = await query<{ status: string; revoked_ledger: number | null }>(
      `SELECT status::text AS status, revoked_ledger FROM credentials WHERE public_id = $1`,
      [successorB2PublicId]
    );
    expect(dbSuccAfterRevoke.rows[0].status).toBe('revoked');
    expect(dbSuccAfterRevoke.rows[0].revoked_ledger).toBeGreaterThan(0);

    // And the selector automatically advances to the remaining active credential (cred1PublicId)!
    expect(credSelect.value).toBe(cred1PublicId);

    // Server-side selector digest guard also rejects any mismatched expectedOriginalDigest
    await expect(
      revokeCredentialV21FromOrganizer({
        publicId: cred1PublicId,
        reasonPresetId: 'revocation_duplicate_registration',
        expectedOriginalDigest: 'f'.repeat(64),
      })
    ).rejects.toThrow(/no coincide con la selección visible/i);
  });

  it('2. Outbox-First Reconciliation & Interruption Retry: records before send, leaves DB unchanged until confirmed + readback, and reconciles interruption into 1 effective operation and 1 successor', async () => {
    const session = await createTrackedDemoSession();
    sessionCookieState.token = session.sessionToken;

    const issuedA = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session.participationIds[0],
      participationMode: 'solo',
    });
    const publicIdA = issuedA.result.credential.publicId;
    const uuidA = issuedA.result.credential.id;

    // 2a. Simulate interruption right AFTER Stellar confirms `replace_credential` & readback,
    // and BEFORE PostgreSQL updates `credentials`.
    const submitsBeforeReplace = transport.submitCallCount;
    armV21InterruptionBeforeLocalDbUpdateForTests('replace');

    await expect(
      replaceCredentialV21FromOrganizer({
        publicId: publicIdA,
        presetId: 'preset_solo_pro_category',
        expectedOriginalDigest: issuedA.result.credential.payloadDigest,
      })
    ).rejects.toThrow(/SIMULATED_INTERRUPTION_AFTER_STELLAR_CONFIRMATION:replace/);

    // Verify operation WAS recorded in `stellar_operations` and submitted once to Stellar...
    expect(transport.submitCallCount).toBe(submitsBeforeReplace + 1);
    const midOpRes = await query<{ id: string; phase: string; tx_hash: string | null }>(
      `SELECT id, phase::text AS phase, tx_hash
       FROM stellar_operations
       WHERE idempotency_key = $1`,
      [`replace_v21:${publicIdA}`]
    );
    expect(midOpRes.rows.length).toBe(1);
    expect(midOpRes.rows[0].phase).toBe('confirmed');
    expect(midOpRes.rows[0].tx_hash).toBeTruthy();

    // ...while PostgreSQL `credentials` has NOT yet marked A as replaced nor created any successor!
    const midCredARes = await query<{
      status: string;
      replaced_by_credential_id: string | null;
      replaced_at: string | null;
    }>(
      `SELECT status::text AS status, replaced_by_credential_id, replaced_at::text AS replaced_at
       FROM credentials
       WHERE id = $1`,
      [uuidA]
    );
    expect(midCredARes.rows[0].status).toBe('issued');
    expect(midCredARes.rows[0].replaced_by_credential_id).toBeNull();
    expect(midCredARes.rows[0].replaced_at).toBeNull();

    const midSuccCount = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM credentials WHERE replaces_credential_id = $1`,
      [uuidA]
    );
    expect(Number(midSuccCount.rows[0].count)).toBe(0);

    // Attempting to switch presets during retry is strictly blocked so a second distinct successor cannot form
    await expect(
      replaceCredentialV21FromOrganizer({
        publicId: publicIdA,
        presetId: 'preset_group_ensemble_mode',
      })
    ).rejects.toThrow(/Reintentá con ese mismo preajuste para reconciliar un único sucesor/i);

    // 2b. Retry replacement with the original preset: reconciles cleanly WITHOUT re-submitting to Stellar!
    const reconciledReplace = await replaceCredentialV21FromOrganizer({
      publicId: publicIdA,
      presetId: 'preset_solo_pro_category',
    });

    expect(reconciledReplace.result.reconciledFromExistingOperation).toBe(true);
    expect(transport.submitCallCount).toBe(submitsBeforeReplace + 1); // Zero extra chain tx!
    expect(reconciledReplace.result.txHash).toBe(midOpRes.rows[0].tx_hash);

    // Verify PostgreSQL: 1 effective operation, A is `replaced`, and EXACTLY 1 unique successor B!
    const finalOpCount = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM stellar_operations WHERE idempotency_key = $1`,
      [`replace_v21:${publicIdA}`]
    );
    expect(Number(finalOpCount.rows[0].count)).toBe(1);

    const finalSuccessors = await query<{ id: string; public_id: string; status: string }>(
      `SELECT id, public_id, status::text AS status
       FROM credentials
       WHERE replaces_credential_id = $1`,
      [uuidA]
    );
    expect(finalSuccessors.rows.length).toBe(1);
    expect(finalSuccessors.rows[0].public_id).toBe(
      reconciledReplace.result.successor.publicId
    );
    expect(finalSuccessors.rows[0].status).toBe('issued');

    // 2c. Test interruption & retry on Revocation of successor B as well!
    const publicIdB = reconciledReplace.result.successor.publicId;
    const submitsBeforeRevoke = transport.submitCallCount;
    armV21InterruptionBeforeLocalDbUpdateForTests('revoke');

    await expect(
      revokeCredentialV21FromOrganizer({
        publicId: publicIdB,
        reasonPresetId: 'revocation_administrative_annulment',
      })
    ).rejects.toThrow(/SIMULATED_INTERRUPTION_AFTER_STELLAR_CONFIRMATION:revoke/);

    expect(transport.submitCallCount).toBe(submitsBeforeRevoke + 1);
    const midCredB = await query<{ status: string }>(
      `SELECT status::text AS status FROM credentials WHERE public_id = $1`,
      [publicIdB]
    );
    expect(midCredB.rows[0].status).toBe('issued');

    const reconciledRevoke = await revokeCredentialV21FromOrganizer({
      publicId: publicIdB,
      reasonPresetId: 'revocation_administrative_annulment',
    });
    expect(reconciledRevoke.result.reconciledFromExistingOperation).toBe(true);
    expect(transport.submitCallCount).toBe(submitsBeforeRevoke + 1);

    const finalRevokeOpCount = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM stellar_operations WHERE idempotency_key = $1`,
      [`revoke_v21:${publicIdB}`]
    );
    expect(Number(finalRevokeOpCount.rows[0].count)).toBe(1);

    const finalCredB = await query<{ status: string; revoked_ledger: number | null }>(
      `SELECT status::text AS status, revoked_ledger FROM credentials WHERE public_id = $1`,
      [publicIdB]
    );
    expect(finalCredB.rows[0].status).toBe('revoked');
    expect(finalCredB.rows[0].revoked_ledger).toBeGreaterThan(0);

    // 2d. Also verify that if a network submission stays PENDING (unconfirmed),
    // `stellar_operations` records the operation before send while PostgreSQL does NOT confirm the change!
    const issuedC = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session.participationIds[1],
      participationMode: 'solo',
    });
    const publicIdC = issuedC.result.credential.publicId;
    transport.nextSubmissionStaysPending = true;

    await expect(
      revokeCredentialV21FromOrganizer({
        publicId: publicIdC,
        reasonPresetId: 'revocation_duplicate_registration',
      })
    ).rejects.toThrow(/no quedó confirmada en Stellar/i);

    const pendingOpC = await query<{ phase: string; tx_hash: string | null }>(
      `SELECT phase::text AS phase, tx_hash FROM stellar_operations WHERE idempotency_key = $1`,
      [`revoke_v21:${publicIdC}`]
    );
    expect(pendingOpC.rows.length).toBe(1);
    expect(pendingOpC.rows[0].tx_hash).toBeTruthy();

    const unconfirmedCredC = await query<{ status: string }>(
      `SELECT status::text AS status FROM credentials WHERE public_id = $1`,
      [publicIdC]
    );
    expect(unconfirmedCredC.rows[0].status).toBe('issued');
  });

  it('3. Two-Session Ownership Isolation: Session B sees only its own synthetic data and cannot issue, replace, or revoke Session A credentials', async () => {
    const sessionA = await createTrackedDemoSession();
    const sessionB = await createTrackedDemoSession();

    expect(sessionA.demoSession.sessionId).not.toBe(sessionB.demoSession.sessionId);
    expect(sessionA.demoSession.sessionCode).not.toBe(sessionB.demoSession.sessionCode);

    // Session A issues a synthetic credential
    sessionCookieState.token = sessionA.sessionToken;
    const issuedByA = await issueSyntheticCredentialV21FromOrganizer({
      participationId: sessionA.participationIds[0],
      participationMode: 'solo',
    });
    const credAPublicId = issuedByA.result.credential.publicId;

    // Switch to Session B
    sessionCookieState.token = sessionB.sessionToken;
    const snapshotB = await getOrganizerV21SessionSnapshot();

    // Session B sees 0 credentials from Session A and disjoint participations
    expect(snapshotB.credentials.map((c) => c.publicId)).not.toContain(
      credAPublicId
    );
    expect(
      snapshotB.participations.map((p) => p.participationId)
    ).not.toContain(sessionA.participationIds[0]);

    const submitsBeforeAttack = transport.submitCallCount;

    // Session B attempts to issue using Session A's participationId -> UNAUTHORIZED
    await expect(
      issueSyntheticCredentialV21FromOrganizer({
        participationId: sessionA.participationIds[1],
        participationMode: 'solo',
      })
    ).rejects.toThrow(/propias de tu sesión/i);

    // Session B attempts to replace Session A's credential -> UNAUTHORIZED
    await expect(
      replaceCredentialV21FromOrganizer({
        publicId: credAPublicId,
        presetId: 'preset_solo_pro_category',
      })
    ).rejects.toThrow(/propias de tu sesión/i);

    // Session B attempts to revoke Session A's credential -> UNAUTHORIZED
    await expect(
      revokeCredentialV21FromOrganizer({
        publicId: credAPublicId,
        reasonPresetId: 'revocation_duplicate_registration',
      })
    ).rejects.toThrow(/propias de tu sesión/i);

    // Zero Soroban submissions occurred and Session B consumed 0 quota
    expect(transport.submitCallCount).toBe(submitsBeforeAttack);
    const snapshotBAfter = await getOrganizerV21SessionSnapshot();
    expect(snapshotBAfter.quota.sessionUsed).toBe(0);

    // Session A's credential remains completely intact (`issued`)
    const credACheck = await query<{ status: string }>(
      `SELECT status::text AS status FROM credentials WHERE public_id = $1`,
      [credAPublicId]
    );
    expect(credACheck.rows[0].status).toBe('issued');

    // Meanwhile Session B CAN operate normally on its own synthetic participation
    const issuedByB = await issueSyntheticCredentialV21FromOrganizer({
      participationId: sessionB.participationIds[0],
      participationMode: 'solo',
    });
    expect(issuedByB.result.credential.status).toBe('issued');
    expect(issuedByB.snapshot.quota.sessionUsed).toBe(1);
  });

  it('4. Dedicated Testnet Signer & Serialized Submissions: enforces signer separation and serializes concurrent submissions strictly one at a time', async () => {
    const session1 = await createTrackedDemoSession();
    const session2 = await createTrackedDemoSession();

    // Add artificial network delay in transport to overlap concurrent promises
    transport.artificialSubmitDelayMs = 45;
    transport.maxConcurrentSubmits = 0;
    resetSerializationMetricsForTests();

    const { CredentialV21LifecycleService } = await import(
      '@/infrastructure/credentials/v21/CredentialV21LifecycleService'
    );
    const { resolveActor } = await import('@/infrastructure/auth/resolveActor');
    const { PostgreSQLIdentityStore } = await import(
      '@/infrastructure/auth/PostgreSQLIdentityStore'
    );
    const idStore = new PostgreSQLIdentityStore();
    const actor1 = await resolveActor(idStore, session1.demoSession.accountId);
    const actor2 = await resolveActor(idStore, session2.demoSession.accountId);
    const svc = new CredentialV21LifecycleService();

    // Fire two concurrent submissions across two independent sessions sharing the dedicated signer
    const [res1, res2] = await Promise.all([
      svc.issueSyntheticCredentialV21({
        actor: actor1,
        demoSession: session1.demoSession,
        participationId: session1.participationIds[0],
        participationMode: 'solo',
      }),
      svc.issueSyntheticCredentialV21({
        actor: actor2,
        demoSession: session2.demoSession,
        participationId: session2.participationIds[0],
        participationMode: 'solo',
      }),
    ]);

    expect(res1.phase).toBe('confirmed');
    expect(res2.phase).toBe('confirmed');
    expect(res1.ledger).not.toBe(res2.ledger);

    const metrics = getSerializationMetricsForTests();
    expect(metrics.totalSerializedSubmissions).toBe(2);
    expect(metrics.maxConcurrentInsideSignerLock).toBe(1);
    expect(transport.maxConcurrentSubmits).toBe(1);
  });

  it('5. Write Quotas Integration: enforces both per-session write limit and daily global write limit atomically without counter drift', async () => {
    // 5a. Per-session write limit = 2 (daily limit = 20)
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '2';
    process.env.CULTURAGO_DEMO_DAILY_WRITE_LIMIT = '20';

    const sessionLimited = await createTrackedDemoSession();
    sessionCookieState.token = sessionLimited.sessionToken;

    // Write 1/2: Issue A -> OK
    const w1 = await issueSyntheticCredentialV21FromOrganizer({
      participationId: sessionLimited.participationIds[0],
      participationMode: 'solo',
    });
    expect(w1.result.quota.sessionUsed).toBe(1);
    expect(w1.result.quota.sessionRemaining).toBe(1);

    // Write 2/2: Replace A -> B -> OK
    const w2 = await replaceCredentialV21FromOrganizer({
      publicId: w1.result.credential.publicId,
      presetId: 'preset_artistic_honor_mention',
    });
    expect(w2.result.quota.sessionUsed).toBe(2);
    expect(w2.result.quota.sessionRemaining).toBe(0);

    const submitsAtSessionCap = transport.submitCallCount;

    // Write 3/2 in same session: Revoke B -> REJECTED by per-session limit!
    await expect(
      revokeCredentialV21FromOrganizer({
        publicId: w2.result.successor.publicId,
        reasonPresetId: 'revocation_duplicate_registration',
      })
    ).rejects.toThrow(/Límite de escritura por sesión alcanzado \(2\/2/i);

    expect(transport.submitCallCount).toBe(submitsAtSessionCap);

    // 5b. Daily global write limit = 3 (already 2 used today above; per-session limit = 10)
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '10';
    process.env.CULTURAGO_DEMO_DAILY_WRITE_LIMIT = '3';

    const freshSessionForDaily = await createTrackedDemoSession();
    sessionCookieState.token = freshSessionForDaily.sessionToken;

    // Write 3/3 today: Issue in fresh session -> OK (daily reaches 3/3, session is 1/10)
    const dailyW3 = await issueSyntheticCredentialV21FromOrganizer({
      participationId: freshSessionForDaily.participationIds[0],
      participationMode: 'solo',
    });
    expect(dailyW3.result.quota.dailyUsed).toBe(3);
    expect(dailyW3.result.quota.dailyRemaining).toBe(0);
    expect(dailyW3.result.quota.sessionUsed).toBe(1);

    const submitsAtDailyCap = transport.submitCallCount;

    // Write 4/3 today: even in a brand-new 3rd session with 0/10 session writes, daily limit blocks it
    // and rolls back so the 3rd session's `write_count` stays 0!
    const thirdSession = await createTrackedDemoSession();
    sessionCookieState.token = thirdSession.sessionToken;

    await expect(
      issueSyntheticCredentialV21FromOrganizer({
        participationId: thirdSession.participationIds[0],
        participationMode: 'solo',
      })
    ).rejects.toThrow(/Límite diario de escritura de la demo alcanzado \(3\/3/i);

    expect(transport.submitCallCount).toBe(submitsAtDailyCap);
    const thirdSnapshot = await getOrganizerV21SessionSnapshot();
    expect(thirdSnapshot.quota.sessionUsed).toBe(0);
    expect(thirdSnapshot.quota.dailyUsed).toBe(3);
  });

  it('6. Dual-Contract Background Worker Concurrency: reconciles V2.1 operations against persisted expected.contractId and never downgrades confirmed rows', async () => {
    const session = await createTrackedDemoSession();
    sessionCookieState.token = session.sessionToken;

    const issued = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session.participationIds[0],
      participationMode: 'solo',
    });
    expect(issued.result.phase).toBe('confirmed');

    const storedOp = await pgOperationStore.get(issued.result.operationId);
    expect(storedOp).not.toBeNull();
    expect(storedOp?.intent.expected?.contractId).toBe(DECEMBER_V21_CONTRACT);
    expect(storedOp?.state.phase).toBe('confirmed');

    // 6a. Monotonic confirmation guard: stale worker attempting to overwrite confirmed -> failed_terminal must be ignored
    const staleAttempt = structuredClone(storedOp!);
    staleAttempt.state.phase = 'failed_terminal';
    staleAttempt.state.errorCode = 'READBACK_MISMATCH';
    await pgOperationStore.save(staleAttempt);

    const afterStaleSave = await pgOperationStore.get(issued.result.operationId);
    expect(afterStaleSave?.state.phase).toBe('confirmed');
    expect(afterStaleSave?.state.errorCode).toBeNull();

    // 6b. Dual-contract worker gateway (configured with NOVEMBER_V2_CONTRACT) reconciling an in-flight V2.1 operation
    // must route readbacks to the persisted DECEMBER_V21_CONTRACT, not NOVEMBER_V2_CONTRACT
    const originalReadback = transport.readback.bind(transport);
    const readbackSpy = vi
      .spyOn(transport, 'readback')
      .mockImplementation(async (spec) => {
        if (spec.contractId !== DECEMBER_V21_CONTRACT) {
          return null;
        }
        return originalReadback(spec);
      });

    // Simulate an in-flight confirming state directly in DB to force worker gateway reconcile()
    await query(
      `UPDATE stellar_operations SET phase = 'confirming' WHERE id = $1`,
      [issued.result.operationId]
    );

    const workerV2Gateway = new SorobanStellarGateway(
      {
        ...DEMO_CONFIG,
        environment: 'testnet',
        networkPassphrase: 'Test SDF Network ; September 2015',
        credentialRegistryContractId: NOVEMBER_V2_CONTRACT,
        explorerBase: 'https://stellar.expert/explorer/testnet',
      },
      transport,
      pgOperationStore,
      new MockSigner(DEDICATED_OPERATOR_ADDRESS)
    );

    const reconciledState = await workerV2Gateway.reconcile(
      issued.result.operationId
    );
    expect(reconciledState.phase).toBe('confirmed');
    expect(reconciledState.errorCode).toBeNull();
    expect(readbackSpy).toHaveBeenCalled();
    readbackSpy.mockRestore();
  });
});
