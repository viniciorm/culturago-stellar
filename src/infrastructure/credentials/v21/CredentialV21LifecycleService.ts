import 'server-only';
import { randomUUID } from 'node:crypto';
import {
  buildCanonicalPayloadV2,
  compareDigests32ByteForByte,
  computePayloadDigestV2,
  computeV2CredentialIdHex,
  deriveV2OnChainIdentifiers,
  generatePublicIdV2,
  validateCredentialV2Input,
  type CanonicalPayloadV2,
  type ParticipationMode,
} from '@/domain/credentials/v2';
import {
  computeRevocationReasonDigestV21,
  getReplacementPresetById,
  getRevocationPresetById,
} from '@/domain/credentials/v21Presets';
import { domainError } from '@/domain/errors';
import { assertRole, type ActorContext } from '@/infrastructure/auth/actorContext';
import { explorerUrlForTx, isPersistenceConfigured } from '@/infrastructure/config/env';
import { normalizeCalendarDateV2 } from '@/infrastructure/credentials/v2/CredentialV2Service';
import { query, withTransaction } from '@/infrastructure/database/pool';
import { LocalSigner } from '@/infrastructure/stellar/LocalSigner';
import { getStellarNetworkConfig } from '@/infrastructure/stellar/networkConfig';
import { InMemoryOperationStore } from '@/infrastructure/stellar/InMemoryOperationStore';
import { PostgreSQLOperationStore } from '@/infrastructure/stellar/PostgreSQLOperationStore';
import { SdkSorobanTransport } from '@/infrastructure/stellar/SdkSorobanTransport';
import { SorobanStellarGateway } from '@/infrastructure/stellar/SorobanStellarGateway';
import type { OperationStore } from '@/ports/OperationStore';
import type { OperationPhase, StellarGateway } from '@/ports/StellarGateway';
import {
  assertAndConsumeDemoWriteQuota,
  getDedicatedDemoTestnetSignerConfig,
  getDemoWriteQuotaStatus,
  getV21RegistryContractId,
  withSerializedSignerSubmission,
  type DemoOrganizerSessionRecord,
  type DemoWriteQuotaStatus,
} from './DemoControlsService';

export interface SessionParticipationOptionV21 {
  participationId: string;
  issuerEntityId: string;
  issuerDisplayName: string;
  subjectEntityId: string;
  subjectDisplayName: string;
  subjectArtisticName: string | null;
  subjectSlug: string;
  eventEntityId: string;
  eventName: string;
  eventYear: number | null;
  presentationCode: string | null;
  demoSessionId: string | null;
  activeCredentialPublicId: string | null;
  pendingIssuanceOperation: boolean;
}

export interface SessionCredentialOptionV21 {
  id: string;
  publicId: string;
  credentialIdHex: string;
  status: 'issued' | 'replaced' | 'revoked';
  participationId: string;
  presentationCode: string | null;
  participationMode: 'solo' | 'group';
  displayLabel: string;
  displaySubtitle: string;
  roles: string[];
  issuerEntityId: string;
  issuerDisplayName: string;
  subjectEntityId: string;
  subjectDisplayName: string;
  subjectArtisticName: string | null;
  subjectSlug: string;
  eventEntityId: string;
  eventName: string;
  eventYear: number | null;
  payloadDigest: string;
  issuedAt: string;
  issuedLedger: number | null;
  revokedAt: string | null;
  revokedLedger: number | null;
  revokedReasonHash: string | null;
  replacedAt: string | null;
  replacedLedger: number | null;
  replacementPresetId: string | null;
  replacedByPublicId: string | null;
  replacesPublicId: string | null;
  registryContractId: string;
  demoSessionId: string | null;
  pendingOperation: {
    kind: 'replace' | 'revoke';
    phase: string;
    txHash: string | null;
    presetId: string;
  } | null;
}

export interface V21GatewayBundle {
  gateway: StellarGateway;
  store: OperationStore;
  contractId: string;
  operatorAddress: string;
}

let testV21BundleOverride: V21GatewayBundle | null = null;
let failNextDbReconciliationKind: 'issue' | 'replace' | 'revoke' | null = null;

export function setCredentialV21GatewayBundleForTests(
  bundle: V21GatewayBundle | null
): void {
  testV21BundleOverride = bundle;
}

/**
 * Fault injection strictly for integration tests: causes a one-shot interruption
 * right AFTER Stellar transaction confirmation & matching contract readback,
 * and BEFORE PostgreSQL updates `credentials`.
 */
export function armV21InterruptionBeforeLocalDbUpdateForTests(
  kind: 'issue' | 'replace' | 'revoke' | null
): void {
  failNextDbReconciliationKind = kind;
}

const fallbackStore = new InMemoryOperationStore();

export function resolveV21GatewayBundle(): V21GatewayBundle {
  if (testV21BundleOverride) {
    return testV21BundleOverride;
  }

  const baseNetworkConfig = getStellarNetworkConfig();
  const v21ContractId = getV21RegistryContractId();
  const signerConfig = getDedicatedDemoTestnetSignerConfig();

  const v21NetworkConfig = {
    ...baseNetworkConfig,
    credentialRegistryContractId: v21ContractId,
  };

  const transport = new SdkSorobanTransport(v21NetworkConfig);
  const store = isPersistenceConfigured()
    ? new PostgreSQLOperationStore()
    : fallbackStore;
  const signer = new LocalSigner(
    signerConfig.signerSecret,
    v21NetworkConfig.networkPassphrase
  );
  const gateway = new SorobanStellarGateway(
    v21NetworkConfig,
    transport,
    store,
    signer
  );

  return {
    gateway,
    store,
    contractId: v21ContractId,
    operatorAddress: signerConfig.signerAddress,
  };
}

interface StoredIssuancePlanV21 {
  credentialUuid: string;
  publicId: string;
  participationId: string;
  issuerEntityId: string;
  subjectEntityId: string;
  eventEntityId: string;
  participationMode: 'solo' | 'group';
  displayLabel: string;
  displaySubtitle: string;
  presentationCode: string | null;
  organizationName: string;
  roles: string[];
  evidenceRole: string;
  issuedAt: string;
  canonicalPayload: CanonicalPayloadV2;
  payloadDigest: string;
  registryContractId: string;
  demoSessionId: string | null;
}

interface StoredReplacementPlanV21 {
  originalCredentialUuid: string;
  originalPublicId: string;
  originalPayloadDigest: string;
  presetId: string;
  presetLabel: string;
  successorCredentialUuid: string;
  successorPublicId: string;
  participationId: string;
  issuerEntityId: string;
  subjectEntityId: string;
  eventEntityId: string;
  participationMode: 'solo' | 'group';
  displayLabel: string;
  displaySubtitle: string;
  presentationCode: string | null;
  organizationName: string;
  roles: string[];
  evidenceRole: string;
  successorIssuedAt: string;
  successorCanonicalPayload: CanonicalPayloadV2;
  successorPayloadDigest: string;
  registryContractId: string;
  demoSessionId: string | null;
}

interface StoredRevocationPlanV21 {
  credentialUuid: string;
  publicId: string;
  reasonPresetId: string;
  reasonLabel: string;
  reasonHash: string;
  revokedAtIso: string;
  actorAccountId: string;
  registryContractId: string;
  demoSessionId: string | null;
}

export interface V21IssueOperationResult {
  action: 'issue';
  operationId: string;
  idempotencyKey: string;
  phase: OperationPhase;
  txHash: string | null;
  explorerUrl: string | null;
  ledger: number;
  contractId: string;
  operatorAddress: string;
  reconciledFromExistingOperation: boolean;
  credential: {
    id: string;
    publicId: string;
    credentialIdHex: string;
    status: 'issued';
    displayLabel: string;
    displaySubtitle: string;
    participationMode: 'solo' | 'group';
    presentationCode: string | null;
    payloadDigest: string;
    readbackDigest: string;
    digestMatches: true;
    issuedLedger: number;
  };
  quota: DemoWriteQuotaStatus;
}

export interface V21ReplaceOperationResult {
  action: 'replace';
  operationId: string;
  idempotencyKey: string;
  phase: OperationPhase;
  txHash: string | null;
  explorerUrl: string | null;
  ledger: number;
  contractId: string;
  operatorAddress: string;
  presetId: string;
  presetLabel: string;
  reconciledFromExistingOperation: boolean;
  original: {
    id: string;
    publicId: string;
    credentialIdHex: string;
    status: 'replaced';
    payloadDigest: string;
    readbackDigest: string;
    successorIdHex: string;
    forwardLinkMatches: true;
  };
  successor: {
    id: string;
    publicId: string;
    credentialIdHex: string;
    status: 'issued';
    displayLabel: string;
    displaySubtitle: string;
    participationMode: 'solo' | 'group';
    payloadDigest: string;
    readbackDigest: string;
    predecessorIdHex: string;
    reverseLinkMatches: true;
    digestMatches: true;
    issuedLedger: number;
  };
  quota: DemoWriteQuotaStatus;
}

export interface V21RevokeOperationResult {
  action: 'revoke';
  operationId: string;
  idempotencyKey: string;
  phase: OperationPhase;
  txHash: string | null;
  explorerUrl: string | null;
  ledger: number;
  contractId: string;
  operatorAddress: string;
  reasonPresetId: string;
  reasonLabel: string;
  reasonHash: string;
  reconciledFromExistingOperation: boolean;
  credential: {
    id: string;
    publicId: string;
    credentialIdHex: string;
    status: 'revoked';
    payloadDigest: string;
    readbackDigest: string;
    revokedOnChain: true;
    revokedLedger: number;
  };
  quota: DemoWriteQuotaStatus;
}

function assertActorIssuerLink(actor: ActorContext, issuerEntityId: string): void {
  assertRole(actor, 'admin', 'organizer', 'operator');
  if (actor.role !== 'admin' && !actor.issuerEntityIds.includes(issuerEntityId)) {
    throw domainError(
      'UNAUTHORIZED',
      'El operador de la sesión no está vinculado a la organización emisora'
    );
  }
}

function assertSessionOwnership(
  recordDemoSessionId: string | null,
  callerDemoSession: DemoOrganizerSessionRecord | null
): void {
  if (callerDemoSession) {
    if (!recordDemoSessionId || recordDemoSessionId !== callerDemoSession.sessionId) {
      throw domainError(
        'UNAUTHORIZED',
        'Operación rechazada: solo podés operar sobre credenciales sintéticas propias de tu sesión'
      );
    }
    return;
  }

  if (recordDemoSessionId !== null) {
    throw domainError(
      'UNAUTHORIZED',
      'Operación rechazada: esta credencial pertenece a una sesión de demostración aislada'
    );
  }
}

function maybeTriggerInterruptionForTests(kind: 'issue' | 'replace' | 'revoke'): void {
  if (failNextDbReconciliationKind === kind) {
    failNextDbReconciliationKind = null;
    throw domainError(
      'INTERNAL',
      `SIMULATED_INTERRUPTION_AFTER_STELLAR_CONFIRMATION:${kind}`
    );
  }
}

export class CredentialV21LifecycleService {
  async listParticipationsForSession(params: {
    actor: ActorContext;
    demoSession: DemoOrganizerSessionRecord | null;
  }): Promise<SessionParticipationOptionV21[]> {
    assertRole(params.actor, 'admin', 'organizer', 'operator');
    if (!isPersistenceConfigured()) return [];

    const issuerIds = params.demoSession
      ? [params.demoSession.issuerEntityId]
      : [...params.actor.issuerEntityIds];
    if (issuerIds.length === 0) return [];

    const demoSessionId = params.demoSession?.sessionId ?? null;

    const res = await query<{
      participation_id: string;
      issuer_entity_id: string;
      issuer_display_name: string;
      subject_entity_id: string;
      subject_display_name: string;
      subject_artistic_name: string | null;
      subject_slug: string;
      event_entity_id: string;
      event_name: string;
      event_year: number | null;
      presentation_code: string | null;
      demo_session_id: string | null;
      active_public_id: string | null;
      pending_issue_phase: string | null;
    }>(
      `SELECT
         p.id AS participation_id,
         iss.id AS issuer_entity_id,
         iss.display_name AS issuer_display_name,
         se.id AS subject_entity_id,
         se.display_name AS subject_display_name,
         pe.artistic_name AS subject_artistic_name,
         se.slug AS subject_slug,
         ev.entity_id AS event_entity_id,
         ev.name AS event_name,
         ev.year AS event_year,
         p.presentation_code,
         p.demo_session_id,
         active_cred.public_id AS active_public_id,
         pending_op.phase::text AS pending_issue_phase
       FROM participations p
       JOIN entities se ON se.id = p.subject_entity_id
       LEFT JOIN people pe ON pe.entity_id = se.id
       JOIN events ev ON ev.entity_id = p.event_id
       JOIN entities iss ON iss.id = ev.organizer_entity_id
       LEFT JOIN LATERAL (
         SELECT c.public_id
         FROM credentials c
         WHERE c.participation_id = p.id
           AND c.schema_version = 'culturago.credential.v2'
           AND c.status = 'issued'
           AND c.replaced_at IS NULL
         ORDER BY c.created_at DESC
         LIMIT 1
       ) active_cred ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS revoked_count
         FROM credentials c_rev
         WHERE c_rev.participation_id = p.id
           AND c_rev.schema_version = 'culturago.credential.v2'
           AND c_rev.status = 'revoked'
       ) rev_stats ON true
       LEFT JOIN LATERAL (
         SELECT so.phase
         FROM stellar_operations so
         WHERE so.idempotency_key = CASE
           WHEN COALESCE(rev_stats.revoked_count, 0) = 0
             THEN 'issue_v21:' || p.id::text
           ELSE 'issue_v21:' || p.id::text || ':r' || rev_stats.revoked_count::text
         END
           AND so.phase != 'failed_terminal'
         LIMIT 1
       ) pending_op ON true
       WHERE p.state IN ('participation_confirmed', 'credential_issued')
         AND ev.organizer_entity_id = ANY($1::uuid[])
         AND se.active = true
         AND (
           ($2::uuid IS NOT NULL AND p.demo_session_id = $2::uuid)
           OR ($2::uuid IS NULL AND p.demo_session_id IS NULL)
         )
       ORDER BY COALESCE(p.presentation_code, se.display_name) ASC, p.created_at ASC`,
      [issuerIds, demoSessionId]
    );

    return res.rows.map((r) => ({
      participationId: r.participation_id,
      issuerEntityId: r.issuer_entity_id,
      issuerDisplayName: r.issuer_display_name,
      subjectEntityId: r.subject_entity_id,
      subjectDisplayName: r.subject_display_name,
      subjectArtisticName: r.subject_artistic_name,
      subjectSlug: r.subject_slug,
      eventEntityId: r.event_entity_id,
      eventName: r.event_name,
      eventYear: r.event_year,
      presentationCode: r.presentation_code,
      demoSessionId: r.demo_session_id,
      activeCredentialPublicId: r.active_public_id,
      pendingIssuanceOperation: Boolean(!r.active_public_id && r.pending_issue_phase),
    }));
  }

  async listCredentialsForSession(params: {
    actor: ActorContext;
    demoSession: DemoOrganizerSessionRecord | null;
  }): Promise<SessionCredentialOptionV21[]> {
    assertRole(params.actor, 'admin', 'organizer', 'operator');
    if (!isPersistenceConfigured()) return [];

    const issuerIds = params.demoSession
      ? [params.demoSession.issuerEntityId]
      : [...params.actor.issuerEntityIds];
    if (issuerIds.length === 0) return [];

    const demoSessionId = params.demoSession?.sessionId ?? null;
    let configuredV21ContractId: string | null = null;
    try {
      configuredV21ContractId = testV21BundleOverride
        ? testV21BundleOverride.contractId
        : getV21RegistryContractId();
    } catch {
      configuredV21ContractId = null;
    }

    const res = await query<{
      id: string;
      public_id: string;
      status: 'issued' | 'replaced' | 'revoked';
      participation_id: string;
      participation_mode: 'solo' | 'group';
      display_label: string;
      display_subtitle: string;
      canonical_payload: CanonicalPayloadV2 | string;
      payload_digest: string;
      issued_at: string;
      issued_ledger: number | null;
      revoked_at: string | null;
      revoked_ledger: number | null;
      revoked_reason_hash: string | null;
      replaced_at: string | null;
      replaced_ledger: number | null;
      replacement_preset_id: string | null;
      registry_contract_id: string | null;
      demo_session_id: string | null;
      presentation_code: string | null;
      issuer_entity_id: string;
      issuer_display_name: string;
      subject_entity_id: string;
      subject_display_name: string;
      subject_artistic_name: string | null;
      subject_slug: string;
      event_entity_id: string;
      event_name: string;
      event_year: number | null;
      replaced_by_public_id: string | null;
      replaces_public_id: string | null;
      replace_op_phase: string | null;
      replace_op_tx_hash: string | null;
      replace_op_payload: Record<string, unknown> | null;
      revoke_op_phase: string | null;
      revoke_op_tx_hash: string | null;
      revoke_op_payload: Record<string, unknown> | null;
    }>(
      `SELECT
         c.id,
         c.public_id,
         c.status::text AS status,
         c.participation_id,
         c.participation_mode,
         c.display_label,
         c.display_subtitle,
         c.canonical_payload,
         c.payload_digest,
         c.issued_at::text AS issued_at,
         c.issued_ledger,
         c.revoked_at::text AS revoked_at,
         c.revoked_ledger,
         c.revoked_reason_hash,
         c.replaced_at::text AS replaced_at,
         c.replaced_ledger,
         c.replacement_preset_id,
         c.registry_contract_id,
         c.demo_session_id,
         p.presentation_code,
         iss.id AS issuer_entity_id,
         iss.display_name AS issuer_display_name,
         sub.id AS subject_entity_id,
         sub.display_name AS subject_display_name,
         pe.artistic_name AS subject_artistic_name,
         sub.slug AS subject_slug,
         ev.entity_id AS event_entity_id,
         ev.name AS event_name,
         ev.year AS event_year,
         succ.public_id AS replaced_by_public_id,
         pred.public_id AS replaces_public_id,
         rep_op.phase::text AS replace_op_phase,
         rep_op.tx_hash AS replace_op_tx_hash,
         rep_op.payload AS replace_op_payload,
         rev_op.phase::text AS revoke_op_phase,
         rev_op.tx_hash AS revoke_op_tx_hash,
         rev_op.payload AS revoke_op_payload
       FROM credentials c
       JOIN participations p ON p.id = c.participation_id
       JOIN entities iss ON iss.id = c.issuer_entity_id
       JOIN entities sub ON sub.id = c.subject_entity_id
       LEFT JOIN people pe ON pe.entity_id = sub.id
       JOIN events ev ON ev.entity_id = c.event_id
       LEFT JOIN credentials succ ON succ.id = c.replaced_by_credential_id
       LEFT JOIN credentials pred ON pred.id = c.replaces_credential_id
       LEFT JOIN stellar_operations rep_op
         ON rep_op.idempotency_key = 'replace_v21:' || c.public_id
       LEFT JOIN stellar_operations rev_op
         ON rev_op.idempotency_key = 'revoke_v21:' || c.public_id
       WHERE c.schema_version = 'culturago.credential.v2'
         AND c.credential_family = 'participant'
         AND c.issuer_entity_id = ANY($1::uuid[])
         AND (
           ($2::uuid IS NOT NULL AND c.demo_session_id = $2::uuid)
           OR (
             $2::uuid IS NULL
             AND c.demo_session_id IS NULL
             AND c.registry_contract_id IS NOT NULL
             AND ($3::text IS NULL OR c.registry_contract_id = $3::text)
           )
         )
       ORDER BY
         CASE c.status::text WHEN 'issued' THEN 0 WHEN 'replaced' THEN 1 ELSE 2 END,
         c.created_at DESC`,
      [issuerIds, demoSessionId, configuredV21ContractId]
    );

    return res.rows.map((r) => {
      const payload: CanonicalPayloadV2 =
        typeof r.canonical_payload === 'string'
          ? JSON.parse(r.canonical_payload)
          : r.canonical_payload;

      let pendingOperation: SessionCredentialOptionV21['pendingOperation'] = null;
      if (r.status === 'issued') {
        if (r.replace_op_phase && r.replace_op_phase !== 'failed_terminal') {
          const ctx = (r.replace_op_payload?.context ?? {}) as {
            replacementPlan?: StoredReplacementPlanV21;
          };
          pendingOperation = {
            kind: 'replace',
            phase: r.replace_op_phase,
            txHash: r.replace_op_tx_hash,
            presetId:
              ctx.replacementPlan?.presetId ?? 'preset_solo_pro_category',
          };
        } else if (r.revoke_op_phase && r.revoke_op_phase !== 'failed_terminal') {
          const ctx = (r.revoke_op_payload?.context ?? {}) as {
            revocationPlan?: StoredRevocationPlanV21;
          };
          pendingOperation = {
            kind: 'revoke',
            phase: r.revoke_op_phase,
            txHash: r.revoke_op_tx_hash,
            presetId:
              ctx.revocationPlan?.reasonPresetId ??
              'revocation_duplicate_registration',
          };
        }
      }

      return {
        id: r.id,
        publicId: r.public_id,
        credentialIdHex: computeV2CredentialIdHex(r.public_id),
        status: r.status,
        participationId: r.participation_id,
        presentationCode: r.presentation_code,
        participationMode: r.participation_mode,
        displayLabel: r.display_label,
        displaySubtitle: r.display_subtitle,
        roles: payload?.claim?.roles ?? ['dancer'],
        issuerEntityId: r.issuer_entity_id,
        issuerDisplayName: r.issuer_display_name,
        subjectEntityId: r.subject_entity_id,
        subjectDisplayName: r.subject_display_name,
        subjectArtisticName: r.subject_artistic_name,
        subjectSlug: r.subject_slug,
        eventEntityId: r.event_entity_id,
        eventName: r.event_name,
        eventYear: r.event_year,
        payloadDigest: r.payload_digest,
        issuedAt: r.issued_at,
        issuedLedger: r.issued_ledger,
        revokedAt: r.revoked_at,
        revokedLedger: r.revoked_ledger,
        revokedReasonHash: r.revoked_reason_hash,
        replacedAt: r.replaced_at,
        replacedLedger: r.replaced_ledger,
        replacementPresetId: r.replacement_preset_id,
        replacedByPublicId: r.replaced_by_public_id,
        replacesPublicId: r.replaces_public_id,
        registryContractId: r.registry_contract_id ?? configuredV21ContractId ?? '',
        demoSessionId: r.demo_session_id,
        pendingOperation,
      };
    });
  }

  /**
   * Issues (or reconciles on retry) a V2.1 synthetic `participant` credential onto
   * the isolated V2.1 registry contract (`CCHDHMNF...`).
   * Records the operation in `stellar_operations` BEFORE sending to Stellar, and
   * writes the confirmed credential to `credentials` ONLY after ledger confirmation
   * AND 32-byte contract readback match.
   */
  async issueSyntheticCredentialV21(params: {
    actor: ActorContext;
    demoSession: DemoOrganizerSessionRecord | null;
    participationId: string;
    participationMode?: 'solo' | 'group';
  }): Promise<V21IssueOperationResult> {
    const { actor, demoSession } = params;
    assertRole(actor, 'admin', 'organizer', 'operator');

    const partRes = await query<{
      id: string;
      subject_entity_id: string;
      event_id: string;
      state: string;
      presentation_code: string | null;
      demo_session_id: string | null;
      organizer_entity_id: string | null;
      issuer_id: string;
      issuer_display_name: string;
      issuer_kind: string;
      issuer_slug: string | null;
      subject_display_name: string;
      subject_kind: string;
      subject_slug: string | null;
      subject_artistic_name: string | null;
      event_name: string;
      event_year: number | null;
      event_start_date: string | Date;
      event_end_date: string | Date | null;
      event_location: string | null;
    }>(
      `SELECT
         p.id,
         p.subject_entity_id,
         p.event_id,
         p.state::text AS state,
         p.presentation_code,
         p.demo_session_id,
         ev.organizer_entity_id,
         iss.id AS issuer_id,
         iss.display_name AS issuer_display_name,
         iss.kind::text AS issuer_kind,
         iss.slug AS issuer_slug,
         sub.display_name AS subject_display_name,
         sub.kind::text AS subject_kind,
         sub.slug AS subject_slug,
         pe.artistic_name AS subject_artistic_name,
         ev.name AS event_name,
         ev.year AS event_year,
         ev.start_date::text AS event_start_date,
         ev.end_date::text AS event_end_date,
         ev.location AS event_location
       FROM participations p
       JOIN events ev ON ev.entity_id = p.event_id
       JOIN entities iss ON iss.id = ev.organizer_entity_id
       JOIN entities sub ON sub.id = p.subject_entity_id
       LEFT JOIN people pe ON pe.entity_id = sub.id
       WHERE p.id = $1`,
      [params.participationId]
    );

    if (partRes.rows.length === 0) {
      throw domainError(
        'NOT_FOUND',
        `Participación '${params.participationId}' no encontrada`
      );
    }

    const part = partRes.rows[0];
    assertActorIssuerLink(actor, part.issuer_id);
    assertSessionOwnership(part.demo_session_id, demoSession);

    if (
      part.state !== 'participation_confirmed' &&
      part.state !== 'credential_issued'
    ) {
      throw domainError(
        'INVALID_STATE_TRANSITION',
        `La participación debe estar confirmada antes de emitir (estado actual: ${part.state})`
      );
    }

    const bundle = resolveV21GatewayBundle();
    const revokedCountRes = await query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM credentials
       WHERE participation_id = $1
         AND schema_version = 'culturago.credential.v2'
         AND status = 'revoked'`,
      [part.id]
    );
    const revokedCount = Number(revokedCountRes.rows[0]?.cnt ?? '0');
    const idempotencyKey =
      revokedCount > 0
        ? `issue_v21:${part.id}:r${revokedCount}`
        : `issue_v21:${part.id}`;
    const existingOp = await bundle.store.findByIdempotencyKey(idempotencyKey);

    // Check if already persisted and confirmed
    const activeCredRes = await query<{
      id: string;
      public_id: string;
      display_label: string;
      display_subtitle: string;
      participation_mode: 'solo' | 'group';
      payload_digest: string;
      issued_ledger: number | null;
    }>(
      `SELECT id, public_id, display_label, display_subtitle, participation_mode, payload_digest, issued_ledger
       FROM credentials
       WHERE participation_id = $1
         AND schema_version = 'culturago.credential.v2'
         AND status = 'issued'
         AND replaced_at IS NULL
       LIMIT 1`,
      [part.id]
    );

    if (
      activeCredRes.rows.length > 0 &&
      activeCredRes.rows[0].issued_ledger !== null &&
      existingOp?.state.phase === 'confirmed'
    ) {
      const active = activeCredRes.rows[0];
      const quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);
      return {
        action: 'issue',
        operationId: existingOp.state.operationId,
        idempotencyKey,
        phase: 'confirmed',
        txHash: existingOp.state.txHash,
        explorerUrl: existingOp.state.txHash
          ? explorerUrlForTx(existingOp.state.txHash)
          : null,
        ledger: active.issued_ledger!,
        contractId: bundle.contractId,
        operatorAddress: bundle.operatorAddress,
        reconciledFromExistingOperation: true,
        credential: {
          id: active.id,
          publicId: active.public_id,
          credentialIdHex: computeV2CredentialIdHex(active.public_id),
          status: 'issued',
          displayLabel: active.display_label,
          displaySubtitle: active.display_subtitle,
          participationMode: active.participation_mode,
          presentationCode: part.presentation_code,
          payloadDigest: active.payload_digest,
          readbackDigest: active.payload_digest,
          digestMatches: true,
          issuedLedger: active.issued_ledger!,
        },
        quota,
      };
    }

    if (activeCredRes.rows.length > 0 && !existingOp) {
      throw domainError(
        'ALREADY_EXISTS',
        `Ya existe una credencial activa (${activeCredRes.rows[0].public_id}) para esta participación`
      );
    }

    let plan: StoredIssuancePlanV21;
    const storedPlan = (existingOp?.intent.context as { issuancePlan?: StoredIssuancePlanV21 } | undefined)
      ?.issuancePlan;

    if (storedPlan) {
      plan = storedPlan;
    } else {
      const mode: ParticipationMode =
        params.participationMode === 'group' ? 'group' : 'solo';
      const displayLabel = 'Participante';
      const displaySubtitle =
        mode === 'group'
          ? 'Participación Grupal — Emisión inicial'
          : 'Solista — Categoría inicial';
      const evidenceRole =
        mode === 'group'
          ? 'confirmed_group_performance'
          : 'confirmed_solo_performance';
      const publicId = generatePublicIdV2();
      const issuedAt = new Date().toISOString();
      const startDate = normalizeCalendarDateV2(part.event_start_date);
      const endDate = normalizeCalendarDateV2(part.event_end_date);

      const canonicalPayload = buildCanonicalPayloadV2({
        publicId,
        credentialFamily: 'participant',
        participationMode: mode,
        issuer: {
          id: part.issuer_id,
          display_name: part.issuer_display_name,
          kind: part.issuer_kind,
          ...(part.issuer_slug ? { slug: part.issuer_slug } : {}),
        },
        subject: {
          id: part.subject_entity_id,
          display_name: part.subject_display_name,
          kind: part.subject_kind,
          ...(part.subject_artistic_name
            ? { artistic_name: part.subject_artistic_name }
            : {}),
          ...(part.subject_slug ? { slug: part.subject_slug } : {}),
        },
        event: {
          id: part.event_id,
          name: part.event_name,
          ...(part.event_year != null ? { year: part.event_year } : {}),
          ...(startDate ? { start_date: startDate } : {}),
          ...(endDate ? { end_date: endDate } : {}),
          ...(part.event_location ? { location: part.event_location } : {}),
        },
        displayLabel,
        displaySubtitle,
        presentationCode: part.presentation_code,
        organizationName: part.issuer_display_name,
        roles: ['dancer'],
        evidences: [
          {
            source_type: 'participation',
            source_id: part.id,
            evidence_role: evidenceRole,
          },
        ],
        issuedAt,
      });

      const payloadDigest = computePayloadDigestV2(canonicalPayload);
      validateCredentialV2Input({
        publicId,
        issuerEntityId: part.issuer_id,
        subjectEntityId: part.subject_entity_id,
        eventEntityId: part.event_id,
        credentialFamily: 'participant',
        participationMode: mode,
        participationId: part.id,
        schemaVersion: 'culturago.credential.v2',
        displayLabel,
        displaySubtitle,
        canonicalPayload,
        payloadDigest,
        issuedAt,
      });

      // Enforce per-session and daily write quotas BEFORE recording/submitting new write
      await assertAndConsumeDemoWriteQuota(demoSession?.sessionId ?? null);

      plan = {
        credentialUuid: randomUUID(),
        publicId,
        participationId: part.id,
        issuerEntityId: part.issuer_id,
        subjectEntityId: part.subject_entity_id,
        eventEntityId: part.event_id,
        participationMode: mode,
        displayLabel,
        displaySubtitle,
        presentationCode: part.presentation_code,
        organizationName: part.issuer_display_name,
        roles: ['dancer'],
        evidenceRole,
        issuedAt,
        canonicalPayload,
        payloadDigest,
        registryContractId: bundle.contractId,
        demoSessionId: demoSession?.sessionId ?? null,
      };
    }

    const reconciledFromExistingOperation = Boolean(existingOp);

    const { opState, verification } = await withSerializedSignerSubmission(
      bundle.operatorAddress,
      async () => {
        const state = await bundle.gateway.issueCredentialV2({
          idempotencyKey,
          actorAddress: bundle.operatorAddress,
          publicId: plan.publicId,
          issuerEntityId: plan.issuerEntityId,
          subjectEntityId: plan.subjectEntityId,
          eventEntityId: plan.eventEntityId,
          familyCode: 101,
          participationId: plan.participationId,
          payloadDigest: plan.payloadDigest,
          context: { issuancePlan: plan },
        });

        if (state.phase !== 'confirmed' || state.ledger === null) {
          throw domainError(
            'INVALID_STATE_TRANSITION',
            `La emisión V2.1 no quedó confirmada en Stellar (fase: ${state.phase}, código: ${state.errorCode ?? 'n/a'})`
          );
        }

        const chainCheck = await bundle.gateway.verifyCredentialV2({
          publicId: plan.publicId,
          payloadDigest: plan.payloadDigest,
          participationId: plan.participationId,
          familyCode: 101,
          issuerEntityId: plan.issuerEntityId,
          subjectEntityId: plan.subjectEntityId,
          eventEntityId: plan.eventEntityId,
          actorAddress: bundle.operatorAddress,
        });

        if (
          !chainCheck.exists ||
          chainCheck.revoked ||
          !chainCheck.matches ||
          !chainCheck.readbackDigest ||
          !compareDigests32ByteForByte(plan.payloadDigest, chainCheck.readbackDigest)
        ) {
          throw domainError(
            'INVALID_CHAIN_RESPONSE',
            'La lectura posterior del contrato V2.1 no coincidió con el digest esperado'
          );
        }

        return { opState: state, verification: chainCheck };
      }
    );

    maybeTriggerInterruptionForTests('issue');

    const persisted = await withTransaction(async (client) => {
      const credRes = await client.query<{ id: string; public_id: string }>(
        `INSERT INTO credentials (
           id,
           public_id,
           issuer_entity_id,
           subject_entity_id,
           event_id,
           credential_family,
           participation_mode,
           participation_id,
           schema_version,
           display_label,
           display_subtitle,
           canonical_payload,
           payload_digest,
           status,
           issued_at,
           issued_ledger,
           registry_contract_id,
           demo_session_id
         ) VALUES (
           $1, $2, $3, $4, $5, 'participant', $6, $7, 'culturago.credential.v2',
           $8, $9, $10, $11, 'issued', $12, $13, $14, $15
         )
         ON CONFLICT (public_id) DO UPDATE
         SET issued_ledger = EXCLUDED.issued_ledger,
             registry_contract_id = EXCLUDED.registry_contract_id,
             updated_at = NOW()
         RETURNING id, public_id`,
        [
          plan.credentialUuid,
          plan.publicId,
          plan.issuerEntityId,
          plan.subjectEntityId,
          plan.eventEntityId,
          plan.participationMode,
          plan.participationId,
          plan.displayLabel,
          plan.displaySubtitle,
          JSON.stringify(plan.canonicalPayload),
          plan.payloadDigest,
          plan.issuedAt,
          opState.ledger,
          plan.registryContractId,
          plan.demoSessionId,
        ]
      );

      await client.query(
        `INSERT INTO credential_evidence (
           credential_id,
           source_type,
           source_id,
           evidence_role
         ) VALUES ($1, 'participation', $2, $3)
         ON CONFLICT (credential_id, source_type, source_id) DO NOTHING`,
        [credRes.rows[0].id, plan.participationId, plan.evidenceRole]
      );

      return credRes.rows[0];
    });

    const quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);

    return {
      action: 'issue',
      operationId: opState.operationId,
      idempotencyKey: opState.idempotencyKey,
      phase: opState.phase,
      txHash: opState.txHash,
      explorerUrl: opState.txHash ? explorerUrlForTx(opState.txHash) : null,
      ledger: opState.ledger!,
      contractId: bundle.contractId,
      operatorAddress: bundle.operatorAddress,
      reconciledFromExistingOperation,
      credential: {
        id: persisted.id,
        publicId: persisted.public_id,
        credentialIdHex: verification.credentialIdHex,
        status: 'issued',
        displayLabel: plan.displayLabel,
        displaySubtitle: plan.displaySubtitle,
        participationMode: plan.participationMode,
        presentationCode: plan.presentationCode,
        payloadDigest: plan.payloadDigest,
        readbackDigest: verification.readbackDigest!,
        digestMatches: true,
        issuedLedger: opState.ledger!,
      },
      quota,
    };
  }

  /**
   * Replaces an active V2.1 `participant` credential atomically on Soroban using
   * a predefined preset:
   *   1. Verifies actor & session ownership + selector digest match.
   *   2. Records `replace_v21:${originalPublicId}` in `stellar_operations` BEFORE sending
   *      (keeping `credentials` unchanged until confirmation + readback).
   *   3. Submits serialized `replace_credential` transaction via dedicated Testnet signer.
   *   4. Verifies bidirectional contract readback (`get_credential` for A & B,
   *      `get_successor(A) == B`, `get_predecessor(B) == A`, 32-byte digest match).
   *   5. Atomically transitions A -> `replaced` and persists single successor B -> `issued`.
   */
  async replaceSyntheticCredentialV21(params: {
    actor: ActorContext;
    demoSession: DemoOrganizerSessionRecord | null;
    publicId: string;
    presetId: string;
    expectedOriginalDigest?: string;
  }): Promise<V21ReplaceOperationResult> {
    const { actor, demoSession } = params;
    assertRole(actor, 'admin', 'organizer', 'operator');

    const preset = getReplacementPresetById(params.presetId);

    const credRes = await query<{
      id: string;
      public_id: string;
      issuer_entity_id: string;
      subject_entity_id: string;
      event_id: string;
      credential_family: string;
      participation_mode: 'solo' | 'group';
      participation_id: string | null;
      display_label: string;
      display_subtitle: string;
      canonical_payload: CanonicalPayloadV2 | string;
      payload_digest: string;
      status: 'issued' | 'replaced' | 'revoked';
      issued_ledger: number | null;
      replaced_by_credential_id: string | null;
      replacement_preset_id: string | null;
      registry_contract_id: string | null;
      demo_session_id: string | null;
      presentation_code: string | null;
    }>(
      `SELECT
         c.id,
         c.public_id,
         c.issuer_entity_id,
         c.subject_entity_id,
         c.event_id,
         c.credential_family,
         c.participation_mode,
         c.participation_id,
         c.display_label,
         c.display_subtitle,
         c.canonical_payload,
         c.payload_digest,
         c.status::text AS status,
         c.issued_ledger,
         c.replaced_by_credential_id,
         c.replacement_preset_id,
         c.registry_contract_id,
         c.demo_session_id,
         p.presentation_code
       FROM credentials c
       LEFT JOIN participations p ON p.id = c.participation_id
       WHERE c.public_id = $1
         AND c.schema_version = 'culturago.credential.v2'
       LIMIT 1`,
      [params.publicId]
    );

    if (credRes.rows.length === 0) {
      throw domainError(
        'NOT_FOUND',
        `Credencial '${params.publicId}' no encontrada`
      );
    }

    const orig = credRes.rows[0];
    assertActorIssuerLink(actor, orig.issuer_entity_id);
    assertSessionOwnership(orig.demo_session_id, demoSession);

    if (orig.credential_family !== 'participant' || !orig.participation_id) {
      throw domainError(
        'INVALID_INPUT',
        'El reemplazo V2.1 solo aplica a credenciales de la familia participant'
      );
    }

    if (
      params.expectedOriginalDigest &&
      !compareDigests32ByteForByte(params.expectedOriginalDigest, orig.payload_digest)
    ) {
      throw domainError(
        'INVALID_INPUT',
        'La credencial recibida no coincide con la selección visible del formulario'
      );
    }

    const bundle = resolveV21GatewayBundle();
    if (!bundle.gateway.replaceCredentialV21 || !bundle.gateway.verifyReplacementV21) {
      throw domainError(
        'INTERNAL',
        'El gateway Soroban configurado no soporta operaciones V2.1 de reemplazo'
      );
    }

    const idempotencyKey = `replace_v21:${orig.public_id}`;
    const existingOp = await bundle.store.findByIdempotencyKey(idempotencyKey);

    if (orig.status === 'revoked') {
      throw domainError(
        'INVALID_STATE_TRANSITION',
        'No se puede reemplazar una credencial que ya fue revocada'
      );
    }

    // Idempotent return if already reconciled in PostgreSQL with the exact same preset
    if (
      orig.status === 'replaced' &&
      orig.replaced_by_credential_id &&
      existingOp?.state.phase === 'confirmed'
    ) {
      if (orig.replacement_preset_id && orig.replacement_preset_id !== preset.id) {
        throw domainError(
          'ALREADY_EXISTS',
          'Esta credencial ya fue reemplazada con otro preajuste'
        );
      }

      const succRes = await query<{
        id: string;
        public_id: string;
        display_label: string;
        display_subtitle: string;
        participation_mode: 'solo' | 'group';
        payload_digest: string;
        issued_ledger: number | null;
      }>(
        `SELECT id, public_id, display_label, display_subtitle, participation_mode, payload_digest, issued_ledger
         FROM credentials
         WHERE id = $1`,
        [orig.replaced_by_credential_id]
      );
      if (succRes.rows.length > 0) {
        const succ = succRes.rows[0];
        const origIdHex = computeV2CredentialIdHex(orig.public_id);
        const succIdHex = computeV2CredentialIdHex(succ.public_id);
        const quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);
        return {
          action: 'replace',
          operationId: existingOp.state.operationId,
          idempotencyKey,
          phase: 'confirmed',
          txHash: existingOp.state.txHash,
          explorerUrl: existingOp.state.txHash
            ? explorerUrlForTx(existingOp.state.txHash)
            : null,
          ledger: existingOp.state.ledger ?? succ.issued_ledger ?? 0,
          contractId: bundle.contractId,
          operatorAddress: bundle.operatorAddress,
          presetId: preset.id,
          presetLabel: preset.label,
          reconciledFromExistingOperation: true,
          original: {
            id: orig.id,
            publicId: orig.public_id,
            credentialIdHex: origIdHex,
            status: 'replaced',
            payloadDigest: orig.payload_digest,
            readbackDigest: orig.payload_digest,
            successorIdHex: succIdHex,
            forwardLinkMatches: true,
          },
          successor: {
            id: succ.id,
            publicId: succ.public_id,
            credentialIdHex: succIdHex,
            status: 'issued',
            displayLabel: succ.display_label,
            displaySubtitle: succ.display_subtitle,
            participationMode: succ.participation_mode,
            payloadDigest: succ.payload_digest,
            readbackDigest: succ.payload_digest,
            predecessorIdHex: origIdHex,
            reverseLinkMatches: true,
            digestMatches: true,
            issuedLedger: succ.issued_ledger ?? existingOp.state.ledger ?? 0,
          },
          quota,
        };
      }
    }

    if (orig.status === 'replaced' && !existingOp) {
      throw domainError(
        'INVALID_STATE_TRANSITION',
        'Esta credencial ya figura como reemplazada'
      );
    }

    let plan: StoredReplacementPlanV21;
    const storedPlan = (
      existingOp?.intent.context as { replacementPlan?: StoredReplacementPlanV21 } | undefined
    )?.replacementPlan;

    if (storedPlan) {
      if (storedPlan.presetId !== preset.id) {
        throw domainError(
          'ALREADY_EXISTS',
          `Ya existe una operación de reemplazo registrada para '${orig.public_id}' con el preajuste '${storedPlan.presetLabel}'. Reintentá con ese mismo preajuste para reconciliar un único sucesor.`
        );
      }
      plan = storedPlan;
    } else {
      if (
        orig.display_subtitle === preset.displaySubtitle &&
        orig.participation_mode === preset.participationMode
      ) {
        throw domainError(
          'INVALID_INPUT',
          'La credencial seleccionada ya posee los datos de ese preajuste; elegí un preajuste de corrección distinto'
        );
      }

      const origPayload: CanonicalPayloadV2 =
        typeof orig.canonical_payload === 'string'
          ? JSON.parse(orig.canonical_payload)
          : orig.canonical_payload;

      const successorPublicId = generatePublicIdV2();
      const successorIssuedAt = new Date().toISOString();

      const successorCanonicalPayload = buildCanonicalPayloadV2({
        publicId: successorPublicId,
        credentialFamily: 'participant',
        participationMode: preset.participationMode,
        issuer: origPayload.issuer,
        subject: origPayload.subject,
        event: origPayload.event,
        displayLabel: preset.displayLabel,
        displaySubtitle: preset.displaySubtitle,
        presentationCode:
          origPayload.claim.presentation_code ?? orig.presentation_code,
        organizationName:
          origPayload.claim.organization_name ?? origPayload.issuer.display_name,
        roles: [...preset.roles],
        evidences: [
          {
            source_type: 'participation',
            source_id: orig.participation_id,
            evidence_role: preset.evidenceRole,
          },
        ],
        issuedAt: successorIssuedAt,
      });

      const successorPayloadDigest = computePayloadDigestV2(
        successorCanonicalPayload
      );

      if (
        compareDigests32ByteForByte(orig.payload_digest, successorPayloadDigest)
      ) {
        throw domainError(
          'INVALID_INPUT',
          'El digest de la credencial sucesora debe diferir del digest original'
        );
      }

      validateCredentialV2Input({
        publicId: successorPublicId,
        issuerEntityId: orig.issuer_entity_id,
        subjectEntityId: orig.subject_entity_id,
        eventEntityId: orig.event_id,
        credentialFamily: 'participant',
        participationMode: preset.participationMode,
        participationId: orig.participation_id,
        schemaVersion: 'culturago.credential.v2',
        displayLabel: preset.displayLabel,
        displaySubtitle: preset.displaySubtitle,
        canonicalPayload: successorCanonicalPayload,
        payloadDigest: successorPayloadDigest,
        issuedAt: successorIssuedAt,
      });

      // Enforce per-session and daily write quotas ONLY on brand-new operation
      await assertAndConsumeDemoWriteQuota(demoSession?.sessionId ?? null);

      plan = {
        originalCredentialUuid: orig.id,
        originalPublicId: orig.public_id,
        originalPayloadDigest: orig.payload_digest,
        presetId: preset.id,
        presetLabel: preset.label,
        successorCredentialUuid: randomUUID(),
        successorPublicId,
        participationId: orig.participation_id,
        issuerEntityId: orig.issuer_entity_id,
        subjectEntityId: orig.subject_entity_id,
        eventEntityId: orig.event_id,
        participationMode: preset.participationMode,
        displayLabel: preset.displayLabel,
        displaySubtitle: preset.displaySubtitle,
        presentationCode:
          origPayload.claim.presentation_code ?? orig.presentation_code,
        organizationName:
          origPayload.claim.organization_name ?? origPayload.issuer.display_name,
        roles: [...preset.roles],
        evidenceRole: preset.evidenceRole,
        successorIssuedAt,
        successorCanonicalPayload,
        successorPayloadDigest,
        registryContractId: orig.registry_contract_id ?? bundle.contractId,
        demoSessionId: orig.demo_session_id,
      };
    }

    const reconciledFromExistingOperation = Boolean(existingOp);

    const { opState, replacementReadback } = await withSerializedSignerSubmission(
      bundle.operatorAddress,
      async () => {
        const state = await bundle.gateway.replaceCredentialV21!({
          idempotencyKey,
          actorAddress: bundle.operatorAddress,
          originalPublicId: plan.originalPublicId,
          successorPublicId: plan.successorPublicId,
          issuerEntityId: plan.issuerEntityId,
          subjectEntityId: plan.subjectEntityId,
          eventEntityId: plan.eventEntityId,
          familyCode: 101,
          participationId: plan.participationId,
          originalPayloadDigest: plan.originalPayloadDigest,
          successorPayloadDigest: plan.successorPayloadDigest,
          context: { replacementPlan: plan },
        });

        if (state.phase !== 'confirmed' || state.ledger === null) {
          throw domainError(
            'INVALID_STATE_TRANSITION',
            `El reemplazo V2.1 no quedó confirmado en Stellar (fase: ${state.phase}, código: ${state.errorCode ?? 'n/a'})`
          );
        }

        const readback = await bundle.gateway.verifyReplacementV21!({
          originalPublicId: plan.originalPublicId,
          successorPublicId: plan.successorPublicId,
          originalPayloadDigest: plan.originalPayloadDigest,
          successorPayloadDigest: plan.successorPayloadDigest,
          participationId: plan.participationId,
          issuerEntityId: plan.issuerEntityId,
          subjectEntityId: plan.subjectEntityId,
          eventEntityId: plan.eventEntityId,
          actorAddress: bundle.operatorAddress,
        });

        if (
          !readback.matches ||
          !readback.forwardLinkMatches ||
          !readback.reverseLinkMatches ||
          !readback.original.readbackDigest ||
          !readback.successor.readbackDigest
        ) {
          throw domainError(
            'INVALID_CHAIN_RESPONSE',
            'La lectura bidireccional en Soroban V2.1 no coincidió con el reemplazo esperado'
          );
        }

        return { opState: state, replacementReadback: readback };
      }
    );

    maybeTriggerInterruptionForTests('replace');

    const persistedSuccessor = await withTransaction(async (client) => {
      await client.query(
        `SELECT id FROM credentials WHERE id = $1 FOR UPDATE`,
        [plan.originalCredentialUuid]
      );

      // Step 1: Mark original credential as `replaced` (sets replaced_at so
      // `uq_credentials_participant_guest_non_revoked` releases the active slot)
      await client.query(
        `UPDATE credentials
         SET status = 'replaced',
             replaced_at = COALESCE(replaced_at, $2::timestamptz),
             replaced_ledger = $3,
             replacement_preset_id = $4,
             updated_at = NOW()
         WHERE id = $1`,
        [
          plan.originalCredentialUuid,
          plan.successorIssuedAt,
          opState.ledger,
          plan.presetId,
        ]
      );

      // Step 2: Upsert the single successor credential B (`uq_credentials_replaces_single_successor`
      // guarantees at schema level that at most one successor references original A)
      const succInsert = await client.query<{ id: string; public_id: string }>(
        `INSERT INTO credentials (
           id,
           public_id,
           issuer_entity_id,
           subject_entity_id,
           event_id,
           credential_family,
           participation_mode,
           participation_id,
           schema_version,
           display_label,
           display_subtitle,
           canonical_payload,
           payload_digest,
           status,
           issued_at,
           issued_ledger,
           registry_contract_id,
           replaces_credential_id,
           replacement_preset_id,
           demo_session_id
         ) VALUES (
           $1, $2, $3, $4, $5, 'participant', $6, $7, 'culturago.credential.v2',
           $8, $9, $10, $11, 'issued', $12, $13, $14, $15, $16, $17
         )
         ON CONFLICT (public_id) DO UPDATE
         SET issued_ledger = EXCLUDED.issued_ledger,
             replaces_credential_id = EXCLUDED.replaces_credential_id,
             registry_contract_id = EXCLUDED.registry_contract_id,
             updated_at = NOW()
         RETURNING id, public_id`,
        [
          plan.successorCredentialUuid,
          plan.successorPublicId,
          plan.issuerEntityId,
          plan.subjectEntityId,
          plan.eventEntityId,
          plan.participationMode,
          plan.participationId,
          plan.displayLabel,
          plan.displaySubtitle,
          JSON.stringify(plan.successorCanonicalPayload),
          plan.successorPayloadDigest,
          plan.successorIssuedAt,
          opState.ledger,
          plan.registryContractId,
          plan.originalCredentialUuid,
          plan.presetId,
          plan.demoSessionId,
        ]
      );

      const succRow = succInsert.rows[0];

      // Step 3: Ensure evidence row for successor B
      await client.query(
        `INSERT INTO credential_evidence (
           credential_id,
           source_type,
           source_id,
           evidence_role
         ) VALUES ($1, 'participation', $2, $3)
         ON CONFLICT (credential_id, source_type, source_id) DO NOTHING`,
        [succRow.id, plan.participationId, plan.evidenceRole]
      );

      // Step 4: Link original A -> successor B
      await client.query(
        `UPDATE credentials
         SET replaced_by_credential_id = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [plan.originalCredentialUuid, succRow.id]
      );

      return succRow;
    });

    const quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);
    const idsOrig = deriveV2OnChainIdentifiers({
      publicId: plan.originalPublicId,
      issuerEntityId: plan.issuerEntityId,
      subjectEntityId: plan.subjectEntityId,
      eventEntityId: plan.eventEntityId,
      credentialFamily: 'participant',
      participationId: plan.participationId,
    });
    const idsSucc = deriveV2OnChainIdentifiers({
      publicId: plan.successorPublicId,
      issuerEntityId: plan.issuerEntityId,
      subjectEntityId: plan.subjectEntityId,
      eventEntityId: plan.eventEntityId,
      credentialFamily: 'participant',
      participationId: plan.participationId,
    });

    return {
      action: 'replace',
      operationId: opState.operationId,
      idempotencyKey: opState.idempotencyKey,
      phase: opState.phase,
      txHash: opState.txHash,
      explorerUrl: opState.txHash ? explorerUrlForTx(opState.txHash) : null,
      ledger: opState.ledger!,
      contractId: bundle.contractId,
      operatorAddress: bundle.operatorAddress,
      presetId: plan.presetId,
      presetLabel: plan.presetLabel,
      reconciledFromExistingOperation,
      original: {
        id: plan.originalCredentialUuid,
        publicId: plan.originalPublicId,
        credentialIdHex: idsOrig.credentialIdHex,
        status: 'replaced',
        payloadDigest: plan.originalPayloadDigest,
        readbackDigest: replacementReadback.original.readbackDigest!,
        successorIdHex: idsSucc.credentialIdHex,
        forwardLinkMatches: true,
      },
      successor: {
        id: persistedSuccessor.id,
        publicId: persistedSuccessor.public_id,
        credentialIdHex: idsSucc.credentialIdHex,
        status: 'issued',
        displayLabel: plan.displayLabel,
        displaySubtitle: plan.displaySubtitle,
        participationMode: plan.participationMode,
        payloadDigest: plan.successorPayloadDigest,
        readbackDigest: replacementReadback.successor.readbackDigest!,
        predecessorIdHex: idsOrig.credentialIdHex,
        reverseLinkMatches: true,
        digestMatches: true,
        issuedLedger: opState.ledger!,
      },
      quota,
    };
  }

  /**
   * Revokes an active V2.1 `participant` credential on Soroban using a predefined
   * revocation reason:
   *   1. Verifies actor & session ownership + selector digest match.
   *   2. Records `revoke_v21:${publicId}` in `stellar_operations` BEFORE sending
   *      (keeping `credentials.status = 'issued'` until confirmation + readback).
   *   3. Submits serialized `revoke_credential` transaction via dedicated Testnet signer.
   *   4. Verifies contract readback (`revoked == true`, matching `reason_hash` and `metadata_hash`).
   *   5. Updates PostgreSQL `credentials.status = 'revoked'` only after confirmation + readback.
   */
  async revokeSyntheticCredentialV21(params: {
    actor: ActorContext;
    demoSession: DemoOrganizerSessionRecord | null;
    publicId: string;
    reasonPresetId: string;
    expectedOriginalDigest?: string;
  }): Promise<V21RevokeOperationResult> {
    const { actor, demoSession } = params;
    assertRole(actor, 'admin', 'organizer', 'operator');

    const reasonPreset = getRevocationPresetById(params.reasonPresetId);
    const computedReasonHash = computeRevocationReasonDigestV21(reasonPreset.id);

    const credRes = await query<{
      id: string;
      public_id: string;
      issuer_entity_id: string;
      subject_entity_id: string;
      event_id: string;
      credential_family: string;
      participation_id: string | null;
      payload_digest: string;
      status: 'issued' | 'replaced' | 'revoked';
      revoked_ledger: number | null;
      revoked_reason_hash: string | null;
      registry_contract_id: string | null;
      demo_session_id: string | null;
    }>(
      `SELECT
         id,
         public_id,
         issuer_entity_id,
         subject_entity_id,
         event_id,
         credential_family,
         participation_id,
         payload_digest,
         status::text AS status,
         revoked_ledger,
         revoked_reason_hash,
         registry_contract_id,
         demo_session_id
       FROM credentials
       WHERE public_id = $1
         AND schema_version = 'culturago.credential.v2'
       LIMIT 1`,
      [params.publicId]
    );

    if (credRes.rows.length === 0) {
      throw domainError(
        'NOT_FOUND',
        `Credencial '${params.publicId}' no encontrada`
      );
    }

    const cred = credRes.rows[0];
    assertActorIssuerLink(actor, cred.issuer_entity_id);
    assertSessionOwnership(cred.demo_session_id, demoSession);

    if (
      params.expectedOriginalDigest &&
      !compareDigests32ByteForByte(params.expectedOriginalDigest, cred.payload_digest)
    ) {
      throw domainError(
        'INVALID_INPUT',
        'La credencial recibida no coincide con la selección visible del formulario'
      );
    }

    if (cred.status === 'replaced') {
      throw domainError(
        'INVALID_STATE_TRANSITION',
        'No se puede revocar una credencial ya reemplazada; seleccioná su credencial sucesora activa'
      );
    }

    const bundle = resolveV21GatewayBundle();
    if (!bundle.gateway.revokeCredentialV2) {
      throw domainError(
        'INTERNAL',
        'El gateway Soroban configurado no soporta revocación V2/V2.1'
      );
    }

    const idempotencyKey = `revoke_v21:${cred.public_id}`;
    const existingOp = await bundle.store.findByIdempotencyKey(idempotencyKey);

    if (cred.status === 'revoked' && existingOp?.state.phase === 'confirmed') {
      if (
        cred.revoked_reason_hash &&
        cred.revoked_reason_hash !== computedReasonHash
      ) {
        throw domainError(
          'ALREADY_EXISTS',
          'Esta credencial ya fue revocada con otro motivo predefinido'
        );
      }
      const quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);
      return {
        action: 'revoke',
        operationId: existingOp.state.operationId,
        idempotencyKey,
        phase: 'confirmed',
        txHash: existingOp.state.txHash,
        explorerUrl: existingOp.state.txHash
          ? explorerUrlForTx(existingOp.state.txHash)
          : null,
        ledger: cred.revoked_ledger ?? existingOp.state.ledger ?? 0,
        contractId: bundle.contractId,
        operatorAddress: bundle.operatorAddress,
        reasonPresetId: reasonPreset.id,
        reasonLabel: reasonPreset.label,
        reasonHash: computedReasonHash,
        reconciledFromExistingOperation: true,
        credential: {
          id: cred.id,
          publicId: cred.public_id,
          credentialIdHex: computeV2CredentialIdHex(cred.public_id),
          status: 'revoked',
          payloadDigest: cred.payload_digest,
          readbackDigest: cred.payload_digest,
          revokedOnChain: true,
          revokedLedger: cred.revoked_ledger ?? existingOp.state.ledger ?? 0,
        },
        quota,
      };
    }

    if (cred.status === 'revoked' && !existingOp) {
      throw domainError(
        'INVALID_STATE_TRANSITION',
        'Esta credencial ya figura como revocada'
      );
    }

    let plan: StoredRevocationPlanV21;
    const storedPlan = (
      existingOp?.intent.context as { revocationPlan?: StoredRevocationPlanV21 } | undefined
    )?.revocationPlan;

    if (storedPlan) {
      if (storedPlan.reasonPresetId !== reasonPreset.id) {
        throw domainError(
          'ALREADY_EXISTS',
          `Ya existe una operación de revocación registrada para '${cred.public_id}' con el motivo '${storedPlan.reasonLabel}'. Reintentá con ese mismo motivo para reconciliar la operación.`
        );
      }
      plan = storedPlan;
    } else {
      await assertAndConsumeDemoWriteQuota(demoSession?.sessionId ?? null);

      plan = {
        credentialUuid: cred.id,
        publicId: cred.public_id,
        reasonPresetId: reasonPreset.id,
        reasonLabel: reasonPreset.label,
        reasonHash: computedReasonHash,
        revokedAtIso: new Date().toISOString(),
        actorAccountId: actor.accountId,
        registryContractId: cred.registry_contract_id ?? bundle.contractId,
        demoSessionId: cred.demo_session_id,
      };
    }

    const reconciledFromExistingOperation = Boolean(existingOp);

    const { opState, verification } = await withSerializedSignerSubmission(
      bundle.operatorAddress,
      async () => {
        const state = await bundle.gateway.revokeCredentialV2!({
          idempotencyKey,
          actorAddress: bundle.operatorAddress,
          publicId: plan.publicId,
          reasonHash: plan.reasonHash,
          context: { revocationPlan: plan },
        });

        if (state.phase !== 'confirmed' || state.ledger === null) {
          throw domainError(
            'INVALID_STATE_TRANSITION',
            `La revocación V2.1 no quedó confirmada en Stellar (fase: ${state.phase}, código: ${state.errorCode ?? 'n/a'})`
          );
        }

        const chainCheck = await bundle.gateway.verifyCredentialV2({
          publicId: plan.publicId,
          payloadDigest: cred.payload_digest,
          participationId: cred.participation_id,
          familyCode: 101,
          issuerEntityId: cred.issuer_entity_id,
          subjectEntityId: cred.subject_entity_id,
          eventEntityId: cred.event_id,
          actorAddress: bundle.operatorAddress,
        });

        if (
          !chainCheck.exists ||
          !chainCheck.revoked ||
          !chainCheck.readbackDigest ||
          !compareDigests32ByteForByte(cred.payload_digest, chainCheck.readbackDigest) ||
          (chainCheck.revokedReasonHash !== null &&
            chainCheck.revokedReasonHash !== undefined &&
            !compareDigests32ByteForByte(plan.reasonHash, chainCheck.revokedReasonHash))
        ) {
          throw domainError(
            'INVALID_CHAIN_RESPONSE',
            'La lectura posterior del contrato V2.1 no confirmó el estado revocado esperado'
          );
        }

        return { opState: state, verification: chainCheck };
      }
    );

    maybeTriggerInterruptionForTests('revoke');

    const actorUuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const revokedByAccountId = actorUuidRegex.test(plan.actorAccountId)
      ? plan.actorAccountId
      : null;

    await query(
      `UPDATE credentials
       SET status = 'revoked',
           revoked_at = COALESCE(revoked_at, $2::timestamptz),
           revoked_ledger = $3,
           revoked_reason_hash = $4,
           revoked_by = COALESCE(revoked_by, $5::uuid),
           updated_at = NOW()
       WHERE id = $1`,
      [
        plan.credentialUuid,
        plan.revokedAtIso,
        verification.revokedLedger ?? opState.ledger,
        plan.reasonHash,
        revokedByAccountId,
      ]
    );

    const quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);

    return {
      action: 'revoke',
      operationId: opState.operationId,
      idempotencyKey: opState.idempotencyKey,
      phase: opState.phase,
      txHash: opState.txHash,
      explorerUrl: opState.txHash ? explorerUrlForTx(opState.txHash) : null,
      ledger: verification.revokedLedger ?? opState.ledger!,
      contractId: bundle.contractId,
      operatorAddress: bundle.operatorAddress,
      reasonPresetId: plan.reasonPresetId,
      reasonLabel: plan.reasonLabel,
      reasonHash: plan.reasonHash,
      reconciledFromExistingOperation,
      credential: {
        id: cred.id,
        publicId: cred.public_id,
        credentialIdHex: verification.credentialIdHex,
        status: 'revoked',
        payloadDigest: cred.payload_digest,
        readbackDigest: verification.readbackDigest!,
        revokedOnChain: true,
        revokedLedger: verification.revokedLedger ?? opState.ledger!,
      },
      quota,
    };
  }
}
