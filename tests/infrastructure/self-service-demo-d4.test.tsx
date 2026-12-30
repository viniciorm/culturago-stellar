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
import { setPublicCredentialV2ReadGatewayOverrideForTests } from '@/infrastructure/credentials/v2/SorobanCredentialV2Gateway';
import { setCredentialV21GatewayBundleForTests } from '@/infrastructure/credentials/v21/CredentialV21LifecycleService';
import {
  currentUtcDayKey,
  provisionIsolatedDemoOrganizerSession,
} from '@/infrastructure/credentials/v21/DemoControlsService';
import HomePage from '@/app/page';
import OrganizerPanel from '@/app/organizer/page';
import CredentialV2PublicPage from '@/app/credentials/[publicId]/page';
import {
  getOrganizerV21SessionSnapshot,
  issueSyntheticCredentialV21FromOrganizer,
  replaceCredentialV21FromOrganizer,
  revokeCredentialV21FromOrganizer,
} from '@/app/organizer/credential-v21-actions';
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

vi.mock('@/app/actions', () => ({
  getPublicEntities: async () => [],
}));

describe('December 2026 · Week 4 (D4): Self-Service Testnet Demo Discovery, End-to-End A -> B -> Revoke, Active Control Ownership Isolation & Quota Notices', () => {
  let transport: InMemoryChainTransport;
  let pgOperationStore: PostgreSQLOperationStore;
  let v21Gateway: SorobanStellarGateway;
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
    process.env.CULTURAGO_DEMO_DAILY_QUOTA_SCOPE = 'd4-self-service-suite';
    pgOperationStore = new PostgreSQLOperationStore();
  });

  beforeEach(async () => {
    cleanup();
    sessionCookieState.token = null;
    process.env.CULTURAGO_DEMO_DAILY_QUOTA_SCOPE = 'd4-self-service-suite';
    process.env.NEXT_PUBLIC_CULTURAGO_ENV = 'testnet';
    process.env.NEXT_PUBLIC_ENVIRONMENT = 'development';
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID = NOVEMBER_V2_CONTRACT;
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID =
      DECEMBER_V21_CONTRACT;
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED = 'true';
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '5';
    process.env.CULTURAGO_DEMO_DAILY_WRITE_LIMIT = '40';
    await resetDailyBudgetForTests();

    transport = new InMemoryChainTransport();
    const v21Config = {
      ...DEMO_CONFIG,
      environment: 'testnet' as const,
      networkPassphrase: 'Test SDF Network ; September 2015',
      credentialRegistryContractId: DECEMBER_V21_CONTRACT,
      explorerBase: 'https://stellar.expert/explorer/testnet',
    };
    v21Gateway = new SorobanStellarGateway(
      v21Config,
      transport,
      pgOperationStore,
      new MockSigner(DEDICATED_OPERATOR_ADDRESS)
    );
    const keylessV21Gateway = new SorobanStellarGateway(
      {
        ...v21Config,
        feePayerAddress: null,
        feePayerSecret: null,
      },
      transport,
      pgOperationStore,
      null
    );
    setCredentialV21GatewayBundleForTests({
      gateway: v21Gateway,
      store: pgOperationStore,
      contractId: DECEMBER_V21_CONTRACT,
      operatorAddress: DEDICATED_OPERATOR_ADDRESS,
    });
    setPublicCredentialV2ReadGatewayOverrideForTests({
      gateway: keylessV21Gateway,
      contractId: DECEMBER_V21_CONTRACT,
    });
  });

  afterAll(async () => {
    cleanup();
    setCredentialV21GatewayBundleForTests(null);
    setPublicCredentialV2ReadGatewayOverrideForTests(null);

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

  it('1. Evaluator Discovery on `/` and `/organizer`: renders visible self-service Testnet demo entry points without invitation or passkey in DEV and hides home banner when disabled', async () => {
    // Home page in DEV shows header link, hero CTA, and 3-step self-service demo card
    render(<HomePage />);
    expect(screen.getByTestId('nav-self-service-demo-link').getAttribute('href')).toBe(
      '/organizer'
    );
    expect(screen.getByTestId('hero-self-service-demo-cta').getAttribute('href')).toBe(
      '/organizer'
    );
    expect(screen.getByTestId('home-self-service-demo-card').textContent).toContain(
      'Sin invitación'
    );
    expect(screen.getByTestId('home-start-demo-session-button')).toBeTruthy();
    expect(
      screen.getByTestId('home-open-organizer-demo-link').getAttribute('href')
    ).toBe('/organizer');

    cleanup();

    // Unauthenticated /organizer in DEV shows self-service demo bootstrap card with 0 text inputs
    sessionCookieState.token = null;
    const unauthOrganizer = await OrganizerPanel({});
    const { container } = render(unauthOrganizer);
    expect(screen.getByTestId('d2-start-demo-session-card')).toBeTruthy();
    expect(screen.getByTestId('d2-start-demo-session-button').textContent).toContain(
      'Iniciar sesión demo sintética aislada'
    );
    expect(container.querySelectorAll('input, textarea, select').length).toBe(0);

    cleanup();

    // When demo sessions are disabled (e.g., production), home self-service banner is hidden
    process.env.NEXT_PUBLIC_ENVIRONMENT = 'production';
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED = 'false';
    render(<HomePage />);
    expect(screen.queryByTestId('home-self-service-demo-card')).toBeNull();
    expect(screen.queryByTestId('nav-self-service-demo-link')).toBeNull();
  });

  it('2. End-to-End Evaluator Story: issue A with immediate QR original download, replace A -> B, revoke B, and verify original QR of A without session shows A replaced & B revoked', async () => {
    const session1 = await createTrackedDemoSession();
    sessionCookieState.token = session1.sessionToken;

    const organizerJsx = await OrganizerPanel({});
    render(organizerJsx);

    // Issue A from UI and confirm QR original preview + download links appear right away
    fireEvent.click(screen.getByTestId('d2-issue-v21-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('d2-issue-v21-result')).toBeTruthy();
    });

    const qrImg = screen.getByTestId('d4-issued-qr-image') as HTMLImageElement;
    const qrTargetText = screen
      .getByTestId('d4-issued-qr-target-url')
      .textContent?.trim();
    expect(qrTargetText).toMatch(/^\/credentials\/cg2_[A-Za-z0-9_-]{16}$/);
    const publicIdA = qrTargetText!.replace('/credentials/', '');
    expect(qrImg.getAttribute('src')).toContain(
      `/api/credentials/${encodeURIComponent(publicIdA)}/qr`
    );
    expect(
      screen.getByTestId('d4-download-issued-qr-png').getAttribute('href')
    ).toContain(`/api/credentials/${encodeURIComponent(publicIdA)}/qr?format=png`);

    // Replace A -> B in UI
    fireEvent.click(screen.getByTestId('d2-lifecycle-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('d2-operation-result').textContent).toContain(
        'Reemplazo atómico confirmado'
      );
    });
    const publicIdB = screen
      .getByTestId('d2-selected-credential-id')
      .textContent!.trim();
    expect(publicIdB).not.toBe(publicIdA);

    // Wait for replacement transition to settle before clicking Revoke
    await waitFor(() => {
      expect(
        (screen.getByTestId('d2-action-revoke') as HTMLButtonElement).disabled
      ).toBe(false);
    });

    // Revoke B in UI
    fireEvent.click(screen.getByTestId('d2-action-revoke'));
    await waitFor(() => {
      expect(screen.getByTestId('d2-lifecycle-submit').textContent).toContain(
        `Revocar ${publicIdB}`
      );
    });
    fireEvent.click(screen.getByTestId('d2-lifecycle-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('d2-operation-result').textContent).toContain(
        `Revocación confirmada (${publicIdB})`
      );
    });

    // Clear session completely (simulate separate browser/incognito opening saved QR of A)
    cleanup();
    sessionCookieState.token = null;
    const publicFichaA = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdA }),
    });
    render(publicFichaA);

    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent?.trim()
    ).toBe('Reemplazada');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent?.trim()
    ).toBe('Huella íntegra (coincide 32/32 bytes)');
    expect(screen.getByTestId('successor-public-id').textContent?.trim()).toBe(
      publicIdB
    );
    expect(
      screen
        .getByTestId('successor-lifecycle-badge')
        .getAttribute('data-successor-state')
    ).toBe('revoked');
  });

  it('3. Active Control Ownership Isolation vs Revoked State Rejection & Quota Exhausted UI Notice', async () => {
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '4';
    const session1 = await createTrackedDemoSession();
    const session2 = await createTrackedDemoSession();

    // Session 1 performs 4 writes: Issue A (1/4), Replace A -> B (2/4), Revoke B (3/4), Issue active control C (4/4 -> quota exhausted!)
    sessionCookieState.token = session1.sessionToken;
    const issuedA = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session1.participationIds[0],
      participationMode: 'solo',
    });
    const replacedAB = await replaceCredentialV21FromOrganizer({
      publicId: issuedA.result.credential.publicId,
      presetId: 'preset_solo_pro_category',
    });
    await revokeCredentialV21FromOrganizer({
      publicId: replacedAB.result.successor.publicId,
      reasonPresetId: 'revocation_attendance_rectification',
    });
    const issuedControlC = await issueSyntheticCredentialV21FromOrganizer({
      participationId: session1.participationIds[1],
      participationMode: 'solo',
    });

    const publicIdA = issuedA.result.credential.publicId;
    const publicIdB = replacedAB.result.successor.publicId;
    const publicIdControlC = issuedControlC.result.credential.publicId;

    // Session 1 is now at 4/4 quota -> UI displays quota-exhausted notice
    const s1Panel = await OrganizerPanel({});
    render(s1Panel);
    expect(
      screen.getByTestId('d2-quota-exhausted-notice').textContent
    ).toContain('Cuota de escritura por sesión alcanzada (4/4');

    // Contrast within Session 1: attempting to modify already-revoked B fails with INVALID_STATE_TRANSITION (not UNAUTHORIZED)
    const probeInputS1 = screen.getByTestId('d4-isolation-target-public-id');
    fireEvent.change(probeInputS1, { target: { value: publicIdB } });
    fireEvent.click(screen.getByTestId('d4-isolation-probe-replace'));
    await waitFor(() => {
      expect(screen.getByTestId('d4-isolation-probe-code').textContent).toBe(
        'INVALID_STATE_TRANSITION'
      );
    });

    cleanup();

    // Switch to Session 2 (0/4 quota): probe server rejection on A (replaced), B (revoked), AND active control C (issued)
    sessionCookieState.token = session2.sessionToken;
    const submitsBeforeS2 = transport.submitCallCount;
    const s2Panel = await OrganizerPanel({});
    render(s2Panel);

    for (const targetId of [publicIdA, publicIdB, publicIdControlC]) {
      fireEvent.change(screen.getByTestId('d4-isolation-target-public-id'), {
        target: { value: targetId },
      });
      fireEvent.click(screen.getByTestId('d4-isolation-probe-replace'));
      await waitFor(() => {
        expect(screen.getByTestId('d4-isolation-probe-code').textContent).toBe(
          'UNAUTHORIZED'
        );
      });
      expect(screen.getByTestId('d4-isolation-probe-quota').textContent).toContain(
        '0 / 4 usadas'
      );

      fireEvent.click(screen.getByTestId('d4-isolation-probe-revoke'));
      await waitFor(() => {
        expect(screen.getByTestId('d4-isolation-probe-code').textContent).toBe(
          'UNAUTHORIZED'
        );
      });
      expect(screen.getByTestId('d4-isolation-probe-quota').textContent).toContain(
        '0 / 4 usadas'
      );
    }

    // Confirm 0 chain submissions, Session 2 quota preserved at 0, and Control C remains active (`issued`)
    expect(transport.submitCallCount).toBe(submitsBeforeS2);
    const snapS2 = await getOrganizerV21SessionSnapshot();
    expect(snapS2.quota.sessionUsed).toBe(0);

    const dbControlC = await query<{ status: string }>(
      `SELECT status::text AS status FROM credentials WHERE public_id = $1`,
      [publicIdControlC]
    );
    expect(dbControlC.rows[0].status).toBe('issued');
  });
});
