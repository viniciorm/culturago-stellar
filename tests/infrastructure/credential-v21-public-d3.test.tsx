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
import { randomUUID } from 'node:crypto';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { closePool, query } from '@/infrastructure/database/pool';
import { PostgreSQLIdentityStore } from '@/infrastructure/auth/PostgreSQLIdentityStore';
import { SessionService } from '@/infrastructure/auth/SessionService';
import { InMemoryChainTransport } from '@/infrastructure/stellar/InMemoryChainTransport';
import { DEMO_CONFIG, MockSigner } from '@/infrastructure/stellar/MockStellarGateway';
import { PostgreSQLOperationStore } from '@/infrastructure/stellar/PostgreSQLOperationStore';
import { SorobanStellarGateway } from '@/infrastructure/stellar/SorobanStellarGateway';
import {
  SorobanCredentialV2Gateway,
  setCredentialV2GatewayOverrideForTests,
  setPublicCredentialV2ReadGatewayOverrideForTests,
} from '@/infrastructure/credentials/v2/SorobanCredentialV2Gateway';
import { setCredentialV21GatewayBundleForTests } from '@/infrastructure/credentials/v21/CredentialV21LifecycleService';
import {
  currentUtcDayKey,
  provisionIsolatedDemoOrganizerSession,
} from '@/infrastructure/credentials/v21/DemoControlsService';
import { issueParticipantCredentialV2FromOrganizer } from '@/app/organizer/credential-v2-actions';
import {
  issueSyntheticCredentialV21FromOrganizer,
  replaceCredentialV21FromOrganizer,
  revokeCredentialV21FromOrganizer,
} from '@/app/organizer/credential-v21-actions';
import { computeV2CredentialIdHex } from '@/domain/credentials/v2';
import CredentialV2PublicPage from '@/app/credentials/[publicId]/page';
import PublicVerifyLandingPage from '@/app/verify/page';
import VerifyRedirectPage from '@/app/verify/[credentialId]/page';
import { GET as getCredentialQrRoute } from '@/app/api/credentials/[publicId]/qr/route';
import { GET as getVerifyApiRoute } from '@/app/api/verify/[credentialId]/route';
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

const routerPushMock = vi.hoisted(() => vi.fn());
const routerReplaceMock = vi.hoisted(() => vi.fn());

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
  useRouter: () => ({
    push: routerPushMock,
    replace: routerReplaceMock,
    refresh: vi.fn(),
  }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

describe('December 2026 · Week 3 (D3): Public QR, V2/V2.1 Lifecycle & Lineage Verification, Orthogonal Integrity, and Stellar Unavailable Notices', () => {
  let v2Transport: InMemoryChainTransport;
  let v21Transport: InMemoryChainTransport;
  let pgOperationStore: PostgreSQLOperationStore;
  let keylessV21Gateway: SorobanStellarGateway;
  let keylessV2Gateway: SorobanStellarGateway;
  let dbGuardVerified = false;

  // November V2 compatibility fixture IDs
  const v2IssuerId = randomUUID();
  const v2SubjectId = randomUUID();
  const v2EventId = randomUUID();
  const v2ParticipationId = randomUUID();
  const v2OperatorAccountId = randomUUID();
  let v2PublicId = '';

  // December V2.1 D2->D3 story fixture IDs (A2 active, A1 replaced -> B1 revoked)
  const createdDemoSessionIds: string[] = [];
  const createdAccountIds: string[] = [];
  const createdSyntheticEventIds: string[] = [];
  let publicIdA1 = '';
  let publicIdB1 = '';
  let publicIdA2 = '';

  beforeAll(async () => {
    await assertIsolatedTestDatabase(testDbUrl, query);
    dbGuardVerified = true;

    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID =
      NOVEMBER_V2_CONTRACT;
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID =
      DECEMBER_V21_CONTRACT;
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED = 'true';
    process.env.CULTURAGO_DEMO_SESSION_WRITE_LIMIT = '10';
    process.env.CULTURAGO_DEMO_DAILY_WRITE_LIMIT = '50';
    process.env.CULTURAGO_DEMO_DAILY_QUOTA_SCOPE = 'd3-public-suite';

    const { dailyActorKey } = currentUtcDayKey();
    await query(
      `DELETE FROM rate_budget_windows WHERE actor_id = $1 AND window_type = 'budget'`,
      [dailyActorKey]
    );

    v2Transport = new InMemoryChainTransport();
    v21Transport = new InMemoryChainTransport();
    pgOperationStore = new PostgreSQLOperationStore();

    // 1. Setup original November V2 contract (`CBKX6WIZ...`) — reject `get_successor` / `get_predecessor`
    // if ever called on it, proving V2 backward compatibility never invokes V2.1 methods on `CBKX6WIZ...`!
    const origV2Readback = v2Transport.readback.bind(v2Transport);
    v2Transport.readback = async (spec) => {
      if (
        spec.method === 'get_successor' ||
        spec.method === 'get_predecessor'
      ) {
        throw new Error(
          `V2_ABI_VIOLATION: ${spec.method} does not exist on November V2 contract`
        );
      }
      return origV2Readback(spec);
    };

    const signingV2Gateway = new SorobanStellarGateway(
      {
        ...DEMO_CONFIG,
        environment: 'testnet',
        networkPassphrase: 'Test SDF Network ; September 2015',
        credentialRegistryContractId: NOVEMBER_V2_CONTRACT,
      },
      v2Transport,
      pgOperationStore,
      new MockSigner(DEDICATED_OPERATOR_ADDRESS)
    );
    keylessV2Gateway = new SorobanStellarGateway(
      {
        ...DEMO_CONFIG,
        environment: 'testnet',
        networkPassphrase: 'Test SDF Network ; September 2015',
        credentialRegistryContractId: NOVEMBER_V2_CONTRACT,
        feePayerAddress: null,
        feePayerSecret: null,
      },
      v2Transport,
      pgOperationStore,
      null
    );

    setCredentialV2GatewayOverrideForTests(
      new SorobanCredentialV2Gateway({
        gateway: signingV2Gateway,
        store: pgOperationStore,
        contractId: NOVEMBER_V2_CONTRACT,
        network: 'testnet',
        operatorAddress: DEDICATED_OPERATOR_ADDRESS,
      })
    );

    // 2. Setup December V2.1 contract (`CCHDHMNF...`)
    const signingV21Gateway = new SorobanStellarGateway(
      {
        ...DEMO_CONFIG,
        environment: 'testnet',
        networkPassphrase: 'Test SDF Network ; September 2015',
        credentialRegistryContractId: DECEMBER_V21_CONTRACT,
      },
      v21Transport,
      pgOperationStore,
      new MockSigner(DEDICATED_OPERATOR_ADDRESS)
    );
    keylessV21Gateway = new SorobanStellarGateway(
      {
        ...DEMO_CONFIG,
        environment: 'testnet',
        networkPassphrase: 'Test SDF Network ; September 2015',
        credentialRegistryContractId: DECEMBER_V21_CONTRACT,
        feePayerAddress: null,
        feePayerSecret: null,
      },
      v21Transport,
      pgOperationStore,
      null
    );

    setCredentialV21GatewayBundleForTests({
      gateway: signingV21Gateway,
      store: pgOperationStore,
      contractId: DECEMBER_V21_CONTRACT,
      operatorAddress: DEDICATED_OPERATOR_ADDRESS,
    });

    // Issue one November V2 credential on `CBKX6WIZ...`
    const identityStore = new PostgreSQLIdentityStore();
    const sessionService = new SessionService(identityStore);
    await query(
      `INSERT INTO entities (id, kind, display_name, slug, country, city, status, is_public, active)
       VALUES
         ($1, 'organization', 'Agrupación Noviembre Sintética', $2, 'Chile', 'Santiago', 'verified', true, true),
         ($3, 'person', 'Camila Noviembre Sintética', $4, 'Chile', 'Santiago', 'verified', true, true),
         ($5, 'event', 'Muestra Noviembre V2 Sintética 2026', $6, 'Chile', 'Santiago', 'verified', true, true)`,
      [
        v2IssuerId,
        `org-nov-v2-${v2IssuerId.slice(0, 8)}`,
        v2SubjectId,
        `cam-nov-v2-${v2SubjectId.slice(0, 8)}`,
        v2EventId,
        `evt-nov-v2-${v2EventId.slice(0, 8)}`,
      ]
    );
    await query(
      `INSERT INTO people (entity_id, legal_name, artistic_name, main_role)
       VALUES ($1, 'Camila Legal V2', 'Kamila V2', 'dancer')`,
      [v2SubjectId]
    );
    await query(
      `INSERT INTO events (entity_id, name, year, start_date, end_date, location, organizer_entity_id)
       VALUES ($1, 'Muestra Noviembre V2 Sintética 2026', 2026, '2026-11-26', '2026-11-27', 'Santiago', $2)`,
      [v2EventId, v2IssuerId]
    );
    await query(
      `INSERT INTO participations (id, subject_entity_id, event_id, state, presentation_code)
       VALUES ($1, $2, $3, 'participation_confirmed', 'D3-SINT-NOV-V2')`,
      [v2ParticipationId, v2SubjectId, v2EventId]
    );
    await identityStore.createAccount({
      id: v2OperatorAccountId,
      status: 'active',
      personEntityId: null,
      walletContractAddress: null,
    });
    await identityStore.grantRole(v2OperatorAccountId, 'operator');
    await identityStore.linkIssuerOperator(v2IssuerId, v2OperatorAccountId);
    const v2Session = await sessionService.create(v2OperatorAccountId);
    sessionCookieState.token = v2Session.sessionToken;

    const v2Issued = await issueParticipantCredentialV2FromOrganizer({
      participationId: v2ParticipationId,
      issuerEntityId: v2IssuerId,
      subjectEntityId: v2SubjectId,
      eventEntityId: v2EventId,
    });
    v2PublicId = v2Issued.credential.publicId;

    // Issue the D2 -> D3 V2.1 story (`A1`, `A2`, replace `A1 -> B1`, revoke `B1`) on `CCHDHMNF...`
    const provisioned = await provisionIsolatedDemoOrganizerSession();
    createdDemoSessionIds.push(provisioned.demoSession.sessionId);
    createdAccountIds.push(provisioned.demoSession.accountId);
    createdSyntheticEventIds.push(provisioned.demoSession.syntheticEventId);
    sessionCookieState.token = provisioned.sessionToken;

    const partsRes = await query<{ id: string }>(
      `SELECT id FROM participations WHERE demo_session_id = $1 ORDER BY presentation_code ASC`,
      [provisioned.demoSession.sessionId]
    );
    expect(partsRes.rows.length).toBeGreaterThanOrEqual(2);

    const resA1 = await issueSyntheticCredentialV21FromOrganizer({
      participationId: partsRes.rows[0].id,
      participationMode: 'solo',
    });
    publicIdA1 = resA1.result.credential.publicId;

    const resA2 = await issueSyntheticCredentialV21FromOrganizer({
      participationId: partsRes.rows[1].id,
      participationMode: 'solo',
    });
    publicIdA2 = resA2.result.credential.publicId;

    const resReplace = await replaceCredentialV21FromOrganizer({
      publicId: publicIdA1,
      presetId: 'preset_solo_pro_category',
      expectedOriginalDigest: resA1.result.credential.payloadDigest,
    });
    publicIdB1 = resReplace.result.successor.publicId;

    const resRevoke = await revokeCredentialV21FromOrganizer({
      publicId: publicIdB1,
      reasonPresetId: 'revocation_attendance_rectification',
      expectedOriginalDigest: resReplace.result.successor.payloadDigest,
    });
    expect(resRevoke.result.credential.status).toBe('revoked');

    // Clear all session cookies & operator secrets for the entire public verification test suite!
    sessionCookieState.token = null;
  });

  afterAll(async () => {
    setCredentialV2GatewayOverrideForTests(null);
    setPublicCredentialV2ReadGatewayOverrideForTests(null);
    setCredentialV21GatewayBundleForTests(null);
    delete process.env.CULTURAGO_DEMO_DAILY_QUOTA_SCOPE;

    if (dbGuardVerified) {
      await query(
        `DELETE FROM rate_budget_windows WHERE actor_id LIKE 'demo_daily_writes:d3-public-suite:%'`
      );
      if (createdDemoSessionIds.length > 0) {
        await query(
          `DELETE FROM stellar_operations
           WHERE (payload->'context'->'issuancePlan'->>'demoSessionId') = ANY($1::text[])
              OR (payload->'context'->'replacementPlan'->>'demoSessionId') = ANY($1::text[])
              OR (payload->'context'->'revocationPlan'->>'demoSessionId') = ANY($1::text[])`,
          [createdDemoSessionIds]
        );
        const demoCreds = await query<{ id: string; public_id: string }>(
          `SELECT id, public_id FROM credentials WHERE demo_session_id = ANY($1::uuid[])`,
          [createdDemoSessionIds]
        );
        const demoCredIds = demoCreds.rows.map((r) => r.id);
        if (demoCredIds.length > 0) {
          await query(
            `UPDATE credentials SET replaced_by_credential_id = NULL, replaces_credential_id = NULL WHERE id = ANY($1::uuid[])`,
            [demoCredIds]
          );
          await query(
            `DELETE FROM credential_evidence WHERE credential_id = ANY($1::uuid[])`,
            [demoCredIds]
          );
          await query(`DELETE FROM credentials WHERE id = ANY($1::uuid[])`, [
            demoCredIds,
          ]);
        }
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
        await query(`DELETE FROM events WHERE entity_id = ANY($1::uuid[])`, [
          createdSyntheticEventIds,
        ]);
        await query(`DELETE FROM entities WHERE id = ANY($1::uuid[])`, [
          createdSyntheticEventIds,
        ]);
      }

      if (v2PublicId) {
        await query(
          `DELETE FROM stellar_operations WHERE idempotency_key = $1`,
          [`issue_v2:${v2PublicId}`]
        );
        await query(
          `DELETE FROM credential_evidence WHERE credential_id IN (SELECT id FROM credentials WHERE public_id = $1)`,
          [v2PublicId]
        );
        await query(`DELETE FROM credentials WHERE public_id = $1`, [
          v2PublicId,
        ]);
      }

      const allAccounts = [v2OperatorAccountId, ...createdAccountIds];
      await query(`DELETE FROM sessions WHERE account_id = ANY($1::uuid[])`, [
        allAccounts,
      ]);
      await query(
        `DELETE FROM issuer_operators WHERE operator_account_id = ANY($1::uuid[])`,
        [allAccounts]
      );
      await query(
        `DELETE FROM account_roles WHERE account_id = ANY($1::uuid[])`,
        [allAccounts]
      );
      await query(`DELETE FROM accounts WHERE id = ANY($1::uuid[])`, [
        allAccounts,
      ]);

      await query(`DELETE FROM participations WHERE id = $1`, [
        v2ParticipationId,
      ]);
      await query(`DELETE FROM events WHERE entity_id = $1`, [v2EventId]);
      await query(`DELETE FROM people WHERE entity_id = $1`, [v2SubjectId]);
      await query(`DELETE FROM entities WHERE id = ANY($1::uuid[])`, [
        [v2IssuerId, v2SubjectId, v2EventId],
      ]);
    }
    await closePool();
  });

  beforeEach(() => {
    cleanup();
    sessionCookieState.token = null;
    routerPushMock.mockReset();
    routerReplaceMock.mockReset();
    v2Transport.nextReadbackError = null;
    v2Transport.readbackErrorsByCredentialHex.clear();
    v21Transport.nextReadbackError = null;
    v21Transport.readbackErrorsByCredentialHex.clear();
    v21Transport.nextReadbackRawOverride = { active: false, value: null };
    setPublicCredentialV2ReadGatewayOverrideForTests({
      gateway: keylessV21Gateway,
      contractId: DECEMBER_V21_CONTRACT,
    });
  });

  it('1. Public QR & Sessionless Active V2.1 (A2) + November V2 Compatibility: renders Activa + Huella íntegra without login, wallet, passkey, or signing keys, and preserves V2 ABI compatibility', async () => {
    // A. QR endpoint works without session for V2.1 and V2 credentials
    const qrRes = await getCredentialQrRoute(
      new Request(`https://dev.culturago.cl/api/credentials/${publicIdA2}/qr`),
      { params: Promise.resolve({ publicId: publicIdA2 }) }
    );
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers.get('content-type')).toContain('image/svg+xml');
    const qrSvg = await qrRes.text();
    expect(qrSvg).toContain('<svg');

    // B. Active V2.1 card (`A2`) shows `Activa` and `Huella íntegra (coincide 32/32 bytes)`
    const a2Jsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdA2 }),
    });
    render(a2Jsx);

    expect(screen.getByTestId('credential-protocol-badge').textContent).toBe(
      'Registro V2.1'
    );
    expect(
      screen.getByTestId('queried-credential-public-id').textContent
    ).toBe(publicIdA2);
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Activa');
    expect(
      screen
        .getByTestId('credential-lifecycle-badge')
        .getAttribute('data-lifecycle-state')
    ).toBe('active');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent
    ).toBe('Huella íntegra (coincide 32/32 bytes)');
    expect(
      screen.queryByTestId('credential-replacement-lineage')
    ).toBeNull();

    // C. November V2 credential against original V2 contract (`CBKX6WIZ...`) verifies cleanly
    // without calling `get_successor` or `get_predecessor` (which would throw V2_ABI_VIOLATION)
    cleanup();
    setPublicCredentialV2ReadGatewayOverrideForTests({
      gateway: keylessV2Gateway,
      contractId: NOVEMBER_V2_CONTRACT,
    });
    const v2Jsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: v2PublicId }),
    });
    render(v2Jsx);

    expect(screen.getByTestId('credential-protocol-badge').textContent).toBe(
      'Registro V2'
    );
    expect(screen.getByTestId('public-verification-status').textContent).toBe(
      'Integridad confirmada en Stellar Testnet'
    );
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Activa');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent
    ).toBe('Huella íntegra (coincide 32/32 bytes)');
  });

  it('2. Orthogonal Integrity & Lifecycle on B1 (Revocada + Huella íntegra) and Full Lineage on A1 (Reemplazada -> B1 Revocada confirmed by own readback)', async () => {
    // A. Open B1 (`Revocada`): proves a revoked credential preserves an intact 32-byte digest,
    // and separately detects content tampering if a covered field is altered!
    const b1Jsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdB1 }),
    });
    render(b1Jsx);

    expect(screen.getByTestId('public-verification-status').textContent).toBe(
      'Credencial revocada'
    );
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Revocada');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent
    ).toBe('Huella íntegra (coincide 32/32 bytes)');
    expect(
      screen.getByTestId('recomputed-digest').textContent
    ).toBe(screen.getByTestId('contract-readback-digest').textContent);

    // Predecessor link back to A1 is visible on B1
    const predLink = screen.getByTestId('predecessor-credential-link');
    expect(predLink.getAttribute('href')).toBe(`/credentials/${publicIdA1}`);

    // Orthogonal check: if B1's visible content is tampered (`?demo=mismatch`), B1 stays `Revocada`
    // while its integrity flips to `La huella no coincide con Stellar`!
    cleanup();
    const b1TamperedJsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdB1 }),
      searchParams: Promise.resolve({ demo: 'mismatch' }),
    });
    render(b1TamperedJsx);
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Revocada');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent
    ).toBe('La huella no coincide con Stellar');

    // B. Open A1's original QR (`/credentials/<A1>`): must show `Reemplazada` for A1,
    // visually distinct card for successor B1 with link to B1, and B1's own `Revocada` status!
    cleanup();
    const a1Jsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdA1 }),
    });
    render(a1Jsx);

    expect(screen.getByTestId('public-verification-status').textContent).toBe(
      'Credencial reemplazada'
    );
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Reemplazada');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent
    ).toBe('Huella íntegra (coincide 32/32 bytes)');

    const origCard = screen.getByTestId('lineage-original-card');
    expect(origCard.textContent).toContain(publicIdA1);
    expect(origCard.textContent).toContain('Reemplazada');

    const succCard = screen.getByTestId('lineage-successor-card');
    expect(succCard.textContent).toContain(publicIdB1);
    expect(screen.getByTestId('successor-public-id').textContent).toBe(
      publicIdB1
    );
    const succBadge = screen.getByTestId('successor-lifecycle-badge');
    expect(succBadge.textContent).toContain('Revocada');
    expect(succBadge.getAttribute('data-successor-state')).toBe('revoked');

    const succLink = screen.getByTestId('successor-credential-link');
    expect(succLink.getAttribute('href')).toBe(`/credentials/${publicIdB1}`);

    // C. Verify JSON endpoint `/api/verify/<A1>` exposes full V2.1 lineage & canonicalPayload without session
    const apiRes = await getVerifyApiRoute(
      new Request(`https://dev.culturago.cl/api/verify/${publicIdA1}`),
      { params: Promise.resolve({ credentialId: publicIdA1 }) }
    );
    expect(apiRes.status).toBe(200);
    const apiBody = await apiRes.json();
    expect(apiBody.protocolVersion).toBe('v2.1');
    expect(apiBody.lifecycle.state).toBe('replaced');
    expect(apiBody.integrity.state).toBe('intact');
    expect(apiBody.lineage.successor.publicId).toBe(publicIdB1);
    expect(apiBody.lineage.successor.verificationState).toBe('revoked');
    expect(apiBody.lineage.successor.forwardLinkMatches).toBe(true);
    expect(apiBody.lineage.successor.reverseLinkMatches).toBe(true);
  });

  it('3. Stellar Unavailable: reports explicit unavailability notice on primary RPC failure (across A2, B1, and A1) AND preserves A1 replacement when A1 succeeds and B1 readback fails', async () => {
    // A. Primary RPC failure across A2 (active), B1 (revoked in DB), and A1 (replaced in DB):
    // must NEVER silently trust local DB status when Soroban RPC cannot be reached!
    for (const targetId of [publicIdA2, publicIdB1, publicIdA1]) {
      cleanup();
      v21Transport.nextReadbackError = new Error(
        'Soroban RPC 503 Service Unavailable'
      );
      const unavailJsx = await CredentialV2PublicPage({
        params: Promise.resolve({ publicId: targetId }),
      });
      render(unavailJsx);

      expect(screen.getByTestId('stellar-unavailable-alert').textContent).toContain(
        'No se pudo confirmar el estado en Stellar en este momento'
      );
      expect(
        screen.getByTestId('credential-lifecycle-badge').textContent
      ).toBe('Sin confirmar en Stellar');
      expect(
        screen.getByTestId('credential-integrity-badge').textContent
      ).toBe('Sin verificar en Stellar');
    }

    // B. Partial RPC Failure: A1 readback succeeds (`get_credential`, `get_v2_scope`, `get_successor`),
    // while B1 readback fails (`readbackErrorsByCredentialHex` on B1)!
    cleanup();
    v21Transport.readbackErrorsByCredentialHex.set(
      computeV2CredentialIdHex(publicIdB1),
      new Error('Soroban RPC gateway timeout reading successor B1')
    );

    const partialFailJsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdA1 }),
    });
    render(partialFailJsx);

    // Primary unavailable banner is NOT shown because A1 itself succeeded and confirmed replacement!
    expect(screen.queryByTestId('stellar-unavailable-alert')).toBeNull();
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Reemplazada');
    expect(
      screen.getByTestId('credential-integrity-badge').textContent
    ).toBe('Huella íntegra (coincide 32/32 bytes)');

    // Successor card preserves B1 link & ID while explicitly reporting pending verification!
    const succBadge = screen.getByTestId('successor-lifecycle-badge');
    expect(succBadge.getAttribute('data-successor-state')).toBe('unavailable');
    expect(succBadge.textContent).toContain(
      'Estado pendiente de verificación (Stellar no disponible)'
    );
    expect(
      screen.getByTestId('successor-unavailable-alert').textContent
    ).toContain(
      'Reemplazo confirmado · estado actual de la sucesora pendiente de verificación'
    );
    expect(
      screen.getByTestId('successor-credential-link').getAttribute('href')
    ).toBe(`/credentials/${publicIdB1}`);

    // C. Reproducible DEV query parameter `?demo=successor-unavailable` on A1 produces the exact same partial-failure notice
    cleanup();
    v21Transport.readbackErrorsByCredentialHex.clear();
    const demoPartialJsx = await CredentialV2PublicPage({
      params: Promise.resolve({ publicId: publicIdA1 }),
      searchParams: Promise.resolve({ demo: 'successor-unavailable' }),
    });
    render(demoPartialJsx);
    expect(
      screen.getByTestId('credential-lifecycle-badge').textContent
    ).toBe('Reemplazada');
    expect(
      screen
        .getByTestId('successor-lifecycle-badge')
        .getAttribute('data-successor-state')
    ).toBe('unavailable');
    expect(
      screen.getByTestId('successor-unavailable-alert')
    ).toBeDefined();
  });

  it('4. Public Validator UI (/verify) and /verify/[credentialId] redirect accept V2, V2.1, and QR URLs without session', async () => {
    render(<PublicVerifyLandingPage />);
    const input = screen.getByTestId('verify-page-input');
    const submit = screen.getByTestId('verify-page-submit');

    fireEvent.change(input, {
      target: { value: `https://dev.culturago.cl/credentials/${publicIdA1}` },
    });
    fireEvent.click(submit);
    expect(routerPushMock).toHaveBeenCalledWith(`/credentials/${publicIdA1}`);

    routerPushMock.mockReset();
    fireEvent.change(input, { target: { value: v2PublicId } });
    fireEvent.click(submit);
    expect(routerPushMock).toHaveBeenCalledWith(`/credentials/${v2PublicId}`);

    await expect(
      VerifyRedirectPage({
        params: Promise.resolve({ credentialId: publicIdA1 }),
      })
    ).rejects.toThrow(`NEXT_REDIRECT:/credentials/${publicIdA1}`);
  });
});
