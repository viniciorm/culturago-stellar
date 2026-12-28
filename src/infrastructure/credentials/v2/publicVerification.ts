import {
  CanonicalPayloadV2,
  CredentialFamily,
  EvidenceSourceType,
  ParticipationMode,
  V2_CONTRACT_HASH_SCHEMA,
  buildCanonicalPayloadV2,
  compareDigests32ByteForByte,
  computePayloadDigestV2,
  computeV2CredentialIdHex,
  computeV2ScopeIdHex,
  credentialFamilyToContractCode,
} from '@/domain/credentials/v2';
import { isDomainError } from '@/domain/errors';
import type { StellarGateway } from '@/ports/StellarGateway';
import { createReadOnlyPublicV2Gateway } from './SorobanCredentialV2Gateway';

export type PublicVerificationStateV2 =
  | 'draft'
  | 'local'
  | 'pending'
  | 'confirmed'
  | 'mismatch'
  | 'absent'
  | 'revoked'
  | 'replaced'
  | 'unavailable';

export type PublicVerificationLabelV2 =
  | 'Borrador — sin confirmación Stellar'
  | 'Registro local — sin confirmación Stellar'
  | 'Anclaje pendiente'
  | 'Integridad confirmada en Stellar Testnet'
  | 'El contenido no coincide con el registro en Stellar'
  | 'No se encontró el registro en Stellar'
  | 'Credencial revocada'
  | 'Credencial reemplazada'
  | 'No fue posible consultar Stellar; intenta nuevamente';

export type PublicLifecycleStateV21 =
  | 'active'
  | 'revoked'
  | 'replaced'
  | 'pending'
  | 'local'
  | 'draft'
  | 'absent'
  | 'unavailable';

export type PublicLifecycleLabelV21 =
  | 'Activa'
  | 'Revocada'
  | 'Reemplazada'
  | 'Anclaje pendiente'
  | 'Solo registro local'
  | 'Borrador local'
  | 'No encontrada en Stellar'
  | 'Sin confirmar en Stellar';

export type PublicIntegrityStateV21 = 'intact' | 'mismatch' | 'unverified';

export type PublicIntegrityLabelV21 =
  | 'Huella íntegra (coincide 32/32 bytes)'
  | 'La huella no coincide con Stellar'
  | 'Sin verificar en Stellar';

export type PublicVerificationFailureKindV2 =
  | 'rpc_error'
  | 'invalid_response'
  | 'config_error'
  | null;

export const SOW_PUBLIC_VERIFICATION_LABELS: Record<
  PublicVerificationStateV2,
  PublicVerificationLabelV2
> = {
  draft: 'Borrador — sin confirmación Stellar',
  local: 'Registro local — sin confirmación Stellar',
  pending: 'Anclaje pendiente',
  confirmed: 'Integridad confirmada en Stellar Testnet',
  mismatch: 'El contenido no coincide con el registro en Stellar',
  absent: 'No se encontró el registro en Stellar',
  revoked: 'Credencial revocada',
  replaced: 'Credencial reemplazada',
  unavailable: 'No fue posible consultar Stellar; intenta nuevamente',
};

export const PUBLIC_LIFECYCLE_LABELS: Record<
  PublicLifecycleStateV21,
  PublicLifecycleLabelV21
> = {
  active: 'Activa',
  revoked: 'Revocada',
  replaced: 'Reemplazada',
  pending: 'Anclaje pendiente',
  local: 'Solo registro local',
  draft: 'Borrador local',
  absent: 'No encontrada en Stellar',
  unavailable: 'Sin confirmar en Stellar',
};

export const PUBLIC_INTEGRITY_LABELS: Record<
  PublicIntegrityStateV21,
  PublicIntegrityLabelV21
> = {
  intact: 'Huella íntegra (coincide 32/32 bytes)',
  mismatch: 'La huella no coincide con Stellar',
  unverified: 'Sin verificar en Stellar',
};

export interface LinkedSuccessorSnapshotV21 extends PresentedCredentialFieldsV2 {
  revokeTxHash?: string | null;
}

export interface LinkedPredecessorRefV21 {
  publicId: string;
  replacedLedger: number | null;
  replacementPresetId: string | null;
  replaceTxHash: string | null;
}

export interface PresentedCredentialFieldsV2 {
  publicId: string;
  status: 'draft' | 'issued' | 'revoked' | 'replaced';
  schemaVersion: 'culturago.credential.v2';
  credentialFamily: CredentialFamily;
  participationMode: ParticipationMode;
  participationId?: string | null;
  displayLabel: string;
  displaySubtitle: string;
  presentationCode?: string | null;
  organizationName?: string | null;
  roles: string[];
  issuedAt: string;
  issuedLedger?: number | null;
  revokedAt?: string | null;
  revokedLedger?: number | null;
  revokedReasonHash?: string | null;
  replacedAt?: string | null;
  replacedLedger?: number | null;
  replacementPresetId?: string | null;
  replacedByPublicId?: string | null;
  replacesPublicId?: string | null;
  registryContractId?: string | null;
  replaceTxHash?: string | null;
  revokeTxHash?: string | null;
  linkedSuccessor?: LinkedSuccessorSnapshotV21 | null;
  linkedPredecessor?: LinkedPredecessorRefV21 | null;
  /** Persisted digest in PostgreSQL (`credentials.payload_digest`) — audit reference only. */
  payloadDigest: string;
  issuer: {
    id: string;
    displayName: string;
    kind: string;
    slug?: string;
  };
  subject: {
    id: string;
    displayName: string;
    kind: string;
    artisticName?: string | null;
    slug?: string;
  };
  event: {
    id: string;
    name: string;
    year?: number | null;
    startDate?: string | null;
    endDate?: string | null;
    location?: string | null;
  };
  evidences: {
    id: string;
    sourceType: EvidenceSourceType;
    sourceId: string;
    evidenceRole: string;
    notes?: string | null;
  }[];
}

export interface HistoricalIssuanceOperationAuditRef {
  phase: string | null;
  txHash: string | null;
  ledger: number | null;
  expectedDigest: string | null;
}

export interface PublicSuccessorVerificationV21 {
  /** 32-byte successor credential_id read from Soroban persistent storage (`get_successor`). */
  credentialIdHex: string;
  /** Public ID (`cg2_...`) resolved in CulturaGO when available. */
  publicId: string | null;
  /** Direct relative verification path (`/credentials/cg2_...`) when publicId is resolved. */
  publicUrl: string | null;
  /** True when `SHA-256("culturago.credential.v2.id\0" + successor.publicId) == get_successor(original)`. */
  forwardLinkMatches: boolean;
  /** True when successor's own `get_predecessor` equals original `credentialIdHex` (32/32 B). */
  reverseLinkMatches: boolean;
  /** Result of the successor's OWN independent Soroban persistent storage readback. */
  verificationState:
    | 'active'
    | 'revoked'
    | 'replaced'
    | 'absent'
    | 'unavailable';
  lifecycleLabel:
    | 'Activa'
    | 'Revocada'
    | 'Reemplazada'
    | 'No encontrada en Stellar'
    | 'Estado pendiente de verificación (Stellar no disponible)';
  integrityState: PublicIntegrityStateV21;
  integrityLabel: PublicIntegrityLabelV21;
  failureKind: PublicVerificationFailureKindV2;
  issuedLedger: number | null;
  revokedOnChain: boolean;
  revokedLedger: number | null;
  revokedReasonHash: string | null;
  revokeTxHash: string | null;
  readbackDigest: string | null;
  recomputedDigest: string | null;
  digestMatches: boolean;
  nextSuccessorIdHex: string | null;
  displaySubtitle: string | null;
}

export interface PublicPredecessorLinkV21 {
  credentialIdHex: string;
  publicId: string | null;
  publicUrl: string | null;
  reverseLinkMatches: boolean;
  replacedLedger: number | null;
  replacementPresetId: string | null;
  replaceTxHash: string | null;
}

export interface PublicCredentialStellarVerificationV2 {
  confirmed: boolean;
  protocolVersion: 'v2' | 'v2.1';
  verificationState: PublicVerificationStateV2;
  publicStatusLabel: PublicVerificationLabelV2;
  /** Orthogonal dimension 1: Current lifecycle / validity status in Soroban persistent storage. */
  lifecycleState: PublicLifecycleStateV21;
  lifecycleLabel: PublicLifecycleLabelV21;
  /** Orthogonal dimension 2: 32-byte content hash & V2 schema/scope integrity check. */
  integrityState: PublicIntegrityStateV21;
  integrityLabel: PublicIntegrityLabelV21;
  /** True ONLY when the credential is currently `active` on Stellar AND its 32-byte digest is `intact`. */
  isCurrentlyValid: boolean;
  failureKind: PublicVerificationFailureKindV2;
  phase: string | null;
  txHash: string | null;
  ledger: number | null;
  historicalLedger: number | null;
  revokedOnChain: boolean;
  revokedLedger: number | null;
  revokedReasonHash: string | null;
  revokeTxHash: string | null;
  replacedLedger: number | null;
  replaceTxHash: string | null;
  replacementPresetId: string | null;
  contractId: string | null;
  credentialIdHex: string;
  scopeIdHex: string | null;
  successorIdHex: string | null;
  predecessorIdHex: string | null;
  successor: PublicSuccessorVerificationV21 | null;
  predecessor: PublicPredecessorLinkV21 | null;
  recomputedDigest: string;
  persistedDigest: string;
  historicalExpectedDigest: string | null;
  readbackDigest: string | null;
  digestMatches: boolean;
  scopeMatches: boolean;
  schemaMatches: boolean;
  familyMatches: boolean;
  presentationMatchesPersistedDigest: boolean;
}

const PENDING_OPERATION_PHASES = new Set([
  'awaiting_signature',
  'signed',
  'submitted',
  'confirming',
  'restoring',
  'unknown',
  'failed_retryable',
]);

/**
 * Projects the exact `CanonicalPayloadV2` from the visible/presented fields of a
 * credential view. Both the public HTML view and the SHA-256 verification digest
 * use this single source for all covered fields, preventing silent divergence.
 */
export function projectPresentedCanonicalPayloadV2(
  view: PresentedCredentialFieldsV2
): CanonicalPayloadV2 {
  return buildCanonicalPayloadV2({
    publicId: view.publicId,
    credentialFamily: view.credentialFamily,
    participationMode: view.participationMode,
    issuer: {
      id: view.issuer.id,
      display_name: view.issuer.displayName,
      kind: view.issuer.kind,
      ...(view.issuer.slug ? { slug: view.issuer.slug } : {}),
    },
    subject: {
      id: view.subject.id,
      display_name: view.subject.displayName,
      kind: view.subject.kind,
      ...(view.subject.artisticName
        ? { artistic_name: view.subject.artisticName }
        : {}),
      ...(view.subject.slug ? { slug: view.subject.slug } : {}),
    },
    event: {
      id: view.event.id,
      name: view.event.name,
      ...(view.event.year != null ? { year: view.event.year } : {}),
      ...(view.event.startDate ? { start_date: view.event.startDate } : {}),
      ...(view.event.endDate ? { end_date: view.event.endDate } : {}),
      ...(view.event.location ? { location: view.event.location } : {}),
    },
    displayLabel: view.displayLabel,
    displaySubtitle: view.displaySubtitle,
    presentationCode: view.presentationCode ?? undefined,
    organizationName: view.organizationName ?? undefined,
    roles: view.roles,
    evidences: view.evidences.map((e) => ({
      source_type: e.sourceType,
      source_id: e.sourceId,
      evidence_role: e.evidenceRole,
    })),
    issuedAt: view.issuedAt,
  });
}

/**
 * Recomputes the 32-byte lowercase hex SHA-256 digest directly from the
 * presented credential content using the documented `culturago.credential.v2`
 * RFC 8785 JCS + domain-separator algorithm.
 */
export function recomputePresentedDigestV2(view: PresentedCredentialFieldsV2): {
  presentedPayload: CanonicalPayloadV2;
  recomputedDigest: string;
} {
  const presentedPayload = projectPresentedCanonicalPayloadV2(view);
  const recomputedDigest = computePayloadDigestV2(presentedPayload);
  return { presentedPayload, recomputedDigest };
}

export function isDevEnvironmentForPublicDemo(): boolean {
  return (
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PUBLIC_ENVIRONMENT === 'development' ||
    process.env.NEXT_PUBLIC_APP_ENV === 'dev' ||
    process.env.CULTURAGO_ENV === 'development'
  );
}

/**
 * Strictly restricts DEV synthetic demo variants
 * (`?demo=mismatch` / `?demo=unavailable` / `?demo=successor-unavailable`)
 * to synthetic test credentials. Never matches real FDVC pilot records.
 */
export function isSyntheticDemoCredentialV2(
  view: Pick<
    PresentedCredentialFieldsV2,
    'presentationCode' | 'issuer' | 'subject' | 'event'
  >
): boolean {
  const code = view.presentationCode?.trim() ?? '';
  if (/^FDVC/i.test(code)) {
    return false;
  }
  if (/^(D[1-4]-SINT-|DEV-|SINT-|DEMO-|DEC26-)/i.test(code)) {
    return true;
  }
  const combinedMarkers = [
    view.issuer.slug,
    view.issuer.displayName,
    view.subject.slug,
    view.subject.displayName,
    view.event.name,
  ]
    .filter(Boolean)
    .join(' ');
  return /(sint[eé]tic|demo)/i.test(combinedMarkers);
}

export type SyntheticDemoMode =
  | 'mismatch'
  | 'unavailable'
  | 'successor-unavailable';

export interface SyntheticDemoResolution<T extends PresentedCredentialFieldsV2> {
  view: T;
  activeDemoMode: SyntheticDemoMode | null;
  alteredField: string | null;
  originalValue: string | null;
  alteredValue: string | null;
}

/**
 * Applies a strictly DEV-gated, synthetic-credential-scoped demo variant in memory
 * without mutating PostgreSQL or the anchored Stellar Testnet record.
 */
export function applySyntheticDevDemoVariant<
  T extends PresentedCredentialFieldsV2,
>(view: T, requestedDemoParam?: string | null): SyntheticDemoResolution<T> {
  const normalized = requestedDemoParam?.trim().toLowerCase();
  if (
    !normalized ||
    (normalized !== 'mismatch' &&
      normalized !== 'unavailable' &&
      normalized !== 'successor-unavailable') ||
    !isDevEnvironmentForPublicDemo() ||
    !isSyntheticDemoCredentialV2(view)
  ) {
    return {
      view,
      activeDemoMode: null,
      alteredField: null,
      originalValue: null,
      alteredValue: null,
    };
  }

  if (normalized === 'mismatch') {
    const originalSubtitle = view.displaySubtitle;
    const alteredSubtitle = `${originalSubtitle} — Variante sintética alterada (D3)`;
    return {
      view: {
        ...view,
        displaySubtitle: alteredSubtitle,
      },
      activeDemoMode: 'mismatch',
      alteredField: 'claim.display_subtitle',
      originalValue: originalSubtitle,
      alteredValue: alteredSubtitle,
    };
  }

  return {
    view,
    activeDemoMode: normalized,
    alteredField: null,
    originalValue: null,
    alteredValue: null,
  };
}

export interface VerifyPresentedCredentialOptions {
  gateway?: StellarGateway;
  /** Optional separate gateway for successor B1 readbacks (e.g. partial RPC outage testing). */
  successorGateway?: StellarGateway;
  contractId?: string | null;
  /** Explicitly force or disable V2.1 `get_successor` / `get_predecessor` reads. */
  enableV21LineageReads?: boolean;
  /** Controlled per-request fault strictly for DEV synthetic Case 3 (`?demo=unavailable`). */
  simulateUnavailableForSyntheticDemo?: boolean;
  /** Controlled per-request partial fault (`?demo=successor-unavailable`): reads A1 normally on Stellar, faults B1 readback. */
  simulateSuccessorUnavailableForSyntheticDemo?: boolean;
}

function defaultLifecycleForState(
  state: PublicVerificationStateV2
): PublicLifecycleStateV21 {
  switch (state) {
    case 'confirmed':
      return 'active';
    case 'revoked':
      return 'revoked';
    case 'replaced':
      return 'replaced';
    case 'pending':
      return 'pending';
    case 'local':
      return 'local';
    case 'draft':
      return 'draft';
    case 'absent':
      return 'absent';
    case 'unavailable':
      return 'unavailable';
    case 'mismatch':
      return 'active';
  }
}

function defaultIntegrityForState(
  state: PublicVerificationStateV2
): PublicIntegrityStateV21 {
  switch (state) {
    case 'confirmed':
      return 'intact';
    case 'mismatch':
      return 'mismatch';
    default:
      return 'unverified';
  }
}

/**
 * D3 Public Verification Orchestrator (V2 & V2.1):
 * - Recalculates the 32-byte canonical digest from the presented content.
 * - Reads Soroban persistent storage (`get_credential`, `get_v2_scope`, and on
 *   V2.1 registries `get_successor` + `get_predecessor`) without session or signing keys.
 * - Evaluates Content Integrity (`intact` vs `mismatch` vs `unverified`)
 *   SEPARATELY from Lifecycle Validity (`active` vs `revoked` vs `replaced` vs `unavailable`).
 * - When `get_successor(A1)` returns a successor `B1`, performs `B1`'s own
 *   independent Soroban readback to confirm `B1`'s current state (`active`,
 *   `revoked`, or `replaced`). If `A1`'s readback succeeds and `B1`'s readback
 *   fails, preserves `A1`'s confirmed replacement while marking `B1`'s current
 *   status as pending verification (`unavailable`).
 */
export async function verifyPresentedCredentialV2(
  view: PresentedCredentialFieldsV2,
  operation: HistoricalIssuanceOperationAuditRef | null,
  options?: VerifyPresentedCredentialOptions
): Promise<{
  presentedPayload: CanonicalPayloadV2;
  stellar: PublicCredentialStellarVerificationV2;
}> {
  const { presentedPayload, recomputedDigest } = recomputePresentedDigestV2(view);
  const credentialIdHex = computeV2CredentialIdHex(view.publicId);
  const scopeIdHex =
    view.credentialFamily === 'staff' || view.participationId
      ? computeV2ScopeIdHex(view.credentialFamily, view.participationId)
      : null;

  const presentationMatchesPersistedDigest = compareDigests32ByteForByte(
    recomputedDigest,
    view.payloadDigest
  );

  const configuredV2ContractId =
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID?.trim() || null;
  const configuredV21ContractId =
    process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID?.trim() || null;

  const configuredContractId =
    options?.contractId ??
    view.registryContractId ??
    configuredV2ContractId;

  const isV21Contract = Boolean(
    options?.enableV21LineageReads ??
      ((configuredContractId &&
        configuredV21ContractId &&
        configuredContractId === configuredV21ContractId) ||
        Boolean(view.registryContractId) ||
        view.status === 'replaced' ||
        Boolean(view.replacedByPublicId) ||
        Boolean(view.replacesPublicId))
  );
  const protocolVersion: 'v2' | 'v2.1' = isV21Contract ? 'v2.1' : 'v2';

  const historicalPhase = operation?.phase ?? null;
  const historicalTxHash = operation?.txHash ?? null;
  const historicalLedger = operation?.ledger ?? view.issuedLedger ?? null;
  const historicalExpectedDigest = operation?.expectedDigest ?? null;

  const buildResult = (
    state: PublicVerificationStateV2,
    overrides: Partial<PublicCredentialStellarVerificationV2> = {}
  ): {
    presentedPayload: CanonicalPayloadV2;
    stellar: PublicCredentialStellarVerificationV2;
  } => {
    const lifecycleState =
      overrides.lifecycleState ?? defaultLifecycleForState(state);
    const integrityState =
      overrides.integrityState ?? defaultIntegrityForState(state);
    const isCurrentlyValid =
      overrides.isCurrentlyValid ??
      (lifecycleState === 'active' && integrityState === 'intact');

    return {
      presentedPayload,
      stellar: {
        confirmed: state === 'confirmed',
        protocolVersion,
        verificationState: state,
        publicStatusLabel: SOW_PUBLIC_VERIFICATION_LABELS[state],
        lifecycleState,
        lifecycleLabel: PUBLIC_LIFECYCLE_LABELS[lifecycleState],
        integrityState,
        integrityLabel: PUBLIC_INTEGRITY_LABELS[integrityState],
        isCurrentlyValid,
        failureKind: null,
        phase: historicalPhase,
        txHash: historicalTxHash,
        ledger:
          state === 'confirmed' || state === 'replaced' || state === 'revoked'
            ? (overrides.ledger ?? historicalLedger)
            : null,
        historicalLedger,
        revokedOnChain: false,
        revokedLedger: null,
        revokedReasonHash: view.revokedReasonHash ?? null,
        revokeTxHash: view.revokeTxHash ?? null,
        replacedLedger: view.replacedLedger ?? null,
        replaceTxHash: view.replaceTxHash ?? null,
        replacementPresetId: view.replacementPresetId ?? null,
        contractId: configuredContractId,
        credentialIdHex,
        scopeIdHex,
        successorIdHex: null,
        predecessorIdHex: null,
        successor: null,
        predecessor: null,
        recomputedDigest,
        persistedDigest: view.payloadDigest,
        historicalExpectedDigest,
        readbackDigest: null,
        digestMatches: false,
        scopeMatches: false,
        schemaMatches: false,
        familyMatches: false,
        presentationMatchesPersistedDigest,
        ...overrides,
      },
    };
  };

  // 1. Draft credential -> "Borrador — sin confirmación Stellar"
  if (view.status === 'draft') {
    return buildResult('draft');
  }

  // 2. No Stellar operation or terminally failed unconfirmed operation
  if (!operation || !historicalPhase || historicalPhase === 'failed_terminal') {
    if (view.status === 'revoked') {
      return buildResult('revoked', {
        lifecycleState: 'revoked',
        integrityState: 'unverified',
        ledger: null,
      });
    }
    return buildResult('local');
  }

  // 3. Operation exists in a non-confirmed phase (or missing tx_hash / ledger) -> "Anclaje pendiente"
  const hasConfirmedOperation =
    historicalPhase === 'confirmed' &&
    Boolean(historicalTxHash) &&
    historicalLedger !== null;

  if (!hasConfirmedOperation) {
    if (view.status === 'revoked') {
      return buildResult('revoked', {
        lifecycleState: 'revoked',
        integrityState: 'unverified',
        ledger: null,
      });
    }
    if (
      PENDING_OPERATION_PHASES.has(historicalPhase) ||
      historicalPhase === 'confirmed'
    ) {
      return buildResult('pending');
    }
    return buildResult('local');
  }

  // 4. Confirmed issuance operation exists -> ALWAYS perform live read-only query on Soroban persistent storage
  let gateway: StellarGateway;
  let resolvedContractId = configuredContractId;

  try {
    if (options?.simulateUnavailableForSyntheticDemo) {
      // Controlled per-request unreachable loopback Soroban RPC (strictly scoped to synthetic DEV demo)
      const faulted = createReadOnlyPublicV2Gateway({
        rpcUrlOverride: 'http://127.0.0.1:1',
        timeoutInSeconds: 2,
        contractIdOverride: configuredContractId ?? undefined,
      });
      gateway = faulted.gateway;
      resolvedContractId = faulted.contractId;
    } else if (options?.gateway) {
      gateway = options.gateway;
    } else {
      const isUnitTestWithoutOverride =
        process.env.VITEST === 'true' &&
        process.env.CULTURAGO_TEST_LIVE_SOROBAN !== 'true';
      const resolved = createReadOnlyPublicV2Gateway({
        contractIdOverride: configuredContractId ?? undefined,
      });
      if (isUnitTestWithoutOverride && !options?.gateway) {
        const {
          getCredentialV2GatewayOverrideForTests,
          getPublicCredentialV2ReadGatewayOverrideForTests,
        } = await import('./SorobanCredentialV2Gateway');
        if (
          !getCredentialV2GatewayOverrideForTests() &&
          !getPublicCredentialV2ReadGatewayOverrideForTests()
        ) {
          return buildResult('unavailable', {
            failureKind: 'config_error',
            contractId: resolved.contractId,
          });
        }
      }
      gateway = resolved.gateway;
      resolvedContractId = resolved.contractId;
    }
  } catch (err) {
    const failureKind: PublicVerificationFailureKindV2 = isDomainError(
      err,
      'INVALID_CHAIN_RESPONSE'
    )
      ? 'invalid_response'
      : 'config_error';
    return buildResult('unavailable', { failureKind });
  }

  const familyCode = credentialFamilyToContractCode(view.credentialFamily);

  let chain;
  try {
    chain = await gateway.verifyCredentialV2({
      publicId: view.publicId,
      payloadDigest: recomputedDigest,
      participationId: view.participationId,
      familyCode,
      issuerEntityId: view.issuer.id,
      subjectEntityId: view.subject.id,
      eventEntityId: view.event.id,
      includeV21Lineage: isV21Contract,
    });
  } catch (err) {
    const failureKind: PublicVerificationFailureKindV2 = isDomainError(
      err,
      'INVALID_CHAIN_RESPONSE'
    )
      ? 'invalid_response'
      : 'rpc_error';
    return buildResult('unavailable', {
      contractId: resolvedContractId,
      failureKind,
    });
  }

  // Valid Option::None absence on-chain -> "No se encontró el registro en Stellar"
  if (!chain.exists) {
    return buildResult('absent', {
      contractId: resolvedContractId,
    });
  }

  // Orthogonal Dimension 1: Content Integrity (independent of whether credential is active, replaced, or revoked!)
  const digestMatches = Boolean(
    chain.readbackDigest &&
      compareDigests32ByteForByte(recomputedDigest, chain.readbackDigest)
  );
  const schemaMatches = chain.hashSchema === V2_CONTRACT_HASH_SCHEMA;
  const familyMatches = chain.familyCode === familyCode;
  const scopeMatches = Boolean(chain.scopeMatches);
  const allContentChecksMatch = Boolean(
    chain.matches &&
      digestMatches &&
      schemaMatches &&
      familyMatches &&
      scopeMatches &&
      chain.ledger !== null &&
      chain.ledger > 0
  );
  const integrityState: PublicIntegrityStateV21 = allContentChecksMatch
    ? 'intact'
    : 'mismatch';

  // Resolve predecessor provenance link if `get_predecessor` returned Some(predIdHex)
  const onChainPredecessorIdHex = chain.predecessorIdHex ?? null;
  let predecessor: PublicPredecessorLinkV21 | null = null;
  if (onChainPredecessorIdHex) {
    const linkedPred = view.linkedPredecessor ?? null;
    const expectedPredHex = linkedPred
      ? computeV2CredentialIdHex(linkedPred.publicId)
      : view.replacesPublicId
        ? computeV2CredentialIdHex(view.replacesPublicId)
        : null;
    const resolvedPredPublicId =
      linkedPred?.publicId ?? view.replacesPublicId ?? null;
    const reverseLinkMatches = Boolean(
      expectedPredHex &&
        compareDigests32ByteForByte(expectedPredHex, onChainPredecessorIdHex)
    );
    predecessor = {
      credentialIdHex: onChainPredecessorIdHex,
      publicId:
        reverseLinkMatches || !expectedPredHex ? resolvedPredPublicId : null,
      publicUrl:
        (reverseLinkMatches || !expectedPredHex) && resolvedPredPublicId
          ? `/credentials/${encodeURIComponent(resolvedPredPublicId)}`
          : null,
      reverseLinkMatches,
      replacedLedger: linkedPred?.replacedLedger ?? null,
      replacementPresetId:
        linkedPred?.replacementPresetId ?? view.replacementPresetId ?? null,
      replaceTxHash: linkedPred?.replaceTxHash ?? null,
    };
  }

  // Orthogonal Dimension 2: Lifecycle Validity on Soroban persistent storage
  const onChainSuccessorIdHex = chain.successorIdHex ?? null;

  // Case 2A: Replaced on Soroban (`get_successor` returned Some(successorIdHex))
  if (onChainSuccessorIdHex) {
    const candidateSuccessor = view.linkedSuccessor ?? null;
    const candidateSuccessorHex = candidateSuccessor
      ? computeV2CredentialIdHex(candidateSuccessor.publicId)
      : view.replacedByPublicId
        ? computeV2CredentialIdHex(view.replacedByPublicId)
        : null;
    const forwardLinkMatches = Boolean(
      candidateSuccessorHex &&
        compareDigests32ByteForByte(
          candidateSuccessorHex,
          onChainSuccessorIdHex
        )
    );
    const matchedSuccessorSnapshot =
      forwardLinkMatches && candidateSuccessor ? candidateSuccessor : null;
    const resolvedSuccessorPublicId = forwardLinkMatches
      ? (candidateSuccessor?.publicId ?? view.replacedByPublicId ?? null)
      : null;
    const resolvedSuccessorUrl = resolvedSuccessorPublicId
      ? `/credentials/${encodeURIComponent(resolvedSuccessorPublicId)}`
      : null;

    const succRecomputed = matchedSuccessorSnapshot
      ? recomputePresentedDigestV2(matchedSuccessorSnapshot).recomputedDigest
      : null;

    let successor: PublicSuccessorVerificationV21;
    try {
      let successorGateway: StellarGateway = options?.successorGateway ?? gateway;
      if (options?.simulateSuccessorUnavailableForSyntheticDemo) {
        const faultedSuccessor = createReadOnlyPublicV2Gateway({
          rpcUrlOverride: 'http://127.0.0.1:1',
          timeoutInSeconds: 2,
          contractIdOverride: resolvedContractId ?? undefined,
        });
        successorGateway = faultedSuccessor.gateway;
      }

      const succChain = await successorGateway.verifyCredentialV2(
        matchedSuccessorSnapshot && succRecomputed
          ? {
              publicId: matchedSuccessorSnapshot.publicId,
              payloadDigest: succRecomputed,
              participationId: matchedSuccessorSnapshot.participationId,
              familyCode: credentialFamilyToContractCode(
                matchedSuccessorSnapshot.credentialFamily
              ),
              issuerEntityId: matchedSuccessorSnapshot.issuer.id,
              subjectEntityId: matchedSuccessorSnapshot.subject.id,
              eventEntityId: matchedSuccessorSnapshot.event.id,
              includeV21Lineage: true,
            }
          : {
              credentialIdHexOverride: onChainSuccessorIdHex,
              includeV21Lineage: true,
            }
      );

      if (!succChain.exists) {
        successor = {
          credentialIdHex: onChainSuccessorIdHex,
          publicId: resolvedSuccessorPublicId,
          publicUrl: resolvedSuccessorUrl,
          forwardLinkMatches,
          reverseLinkMatches: false,
          verificationState: 'absent',
          lifecycleLabel: 'No encontrada en Stellar',
          integrityState: 'unverified',
          integrityLabel: PUBLIC_INTEGRITY_LABELS.unverified,
          failureKind: null,
          issuedLedger: null,
          revokedOnChain: false,
          revokedLedger: null,
          revokedReasonHash: null,
          revokeTxHash: matchedSuccessorSnapshot?.revokeTxHash ?? null,
          readbackDigest: null,
          recomputedDigest: succRecomputed,
          digestMatches: false,
          nextSuccessorIdHex: null,
          displaySubtitle: matchedSuccessorSnapshot?.displaySubtitle ?? null,
        };
      } else {
        const reverseLinkMatches = Boolean(
          succChain.predecessorIdHex &&
            compareDigests32ByteForByte(
              credentialIdHex,
              succChain.predecessorIdHex
            )
        );
        const succDigestMatches = Boolean(
          succRecomputed &&
            succChain.readbackDigest &&
            compareDigests32ByteForByte(succRecomputed, succChain.readbackDigest)
        );
        const succAllChecks = matchedSuccessorSnapshot
          ? Boolean(
              succChain.matches &&
                succDigestMatches &&
                succChain.hashSchema === V2_CONTRACT_HASH_SCHEMA &&
                succChain.scopeMatches
            )
          : false;
        const succIntegrityState: PublicIntegrityStateV21 =
          matchedSuccessorSnapshot
            ? succAllChecks
              ? 'intact'
              : 'mismatch'
            : 'unverified';

        const succLifecycleState: 'active' | 'revoked' | 'replaced' =
          succChain.revoked
            ? 'revoked'
            : succChain.successorIdHex
              ? 'replaced'
              : 'active';
        const succLifecycleLabel: 'Activa' | 'Revocada' | 'Reemplazada' =
          succLifecycleState === 'revoked'
            ? 'Revocada'
            : succLifecycleState === 'replaced'
              ? 'Reemplazada'
              : 'Activa';

        successor = {
          credentialIdHex: onChainSuccessorIdHex,
          publicId: resolvedSuccessorPublicId,
          publicUrl: resolvedSuccessorUrl,
          forwardLinkMatches,
          reverseLinkMatches,
          verificationState: succLifecycleState,
          lifecycleLabel: succLifecycleLabel,
          integrityState: succIntegrityState,
          integrityLabel: PUBLIC_INTEGRITY_LABELS[succIntegrityState],
          failureKind: null,
          issuedLedger: succChain.ledger,
          revokedOnChain: succChain.revoked,
          revokedLedger: succChain.revokedLedger ?? null,
          revokedReasonHash: succChain.revokedReasonHash ?? null,
          revokeTxHash: matchedSuccessorSnapshot?.revokeTxHash ?? null,
          readbackDigest: succChain.readbackDigest,
          recomputedDigest: succRecomputed,
          digestMatches: succDigestMatches,
          nextSuccessorIdHex: succChain.successorIdHex ?? null,
          displaySubtitle: matchedSuccessorSnapshot?.displaySubtitle ?? null,
        };
      }
    } catch (succErr) {
      const succFailureKind: PublicVerificationFailureKindV2 = isDomainError(
        succErr,
        'INVALID_CHAIN_RESPONSE'
      )
        ? 'invalid_response'
        : 'rpc_error';
      successor = {
        credentialIdHex: onChainSuccessorIdHex,
        publicId: resolvedSuccessorPublicId,
        publicUrl: resolvedSuccessorUrl,
        forwardLinkMatches,
        reverseLinkMatches: false,
        verificationState: 'unavailable',
        lifecycleLabel:
          'Estado pendiente de verificación (Stellar no disponible)',
        integrityState: 'unverified',
        integrityLabel: PUBLIC_INTEGRITY_LABELS.unverified,
        failureKind: succFailureKind,
        issuedLedger: null,
        revokedOnChain: false,
        revokedLedger: null,
        revokedReasonHash: null,
        revokeTxHash: matchedSuccessorSnapshot?.revokeTxHash ?? null,
        readbackDigest: null,
        recomputedDigest: succRecomputed,
        digestMatches: false,
        nextSuccessorIdHex: null,
        displaySubtitle: matchedSuccessorSnapshot?.displaySubtitle ?? null,
      };
    }

    return buildResult('replaced', {
      contractId: resolvedContractId,
      ledger: chain.ledger ?? historicalLedger,
      replacedLedger:
        view.replacedLedger ?? successor.issuedLedger ?? null,
      lifecycleState: 'replaced',
      integrityState,
      isCurrentlyValid: false,
      readbackDigest: chain.readbackDigest,
      scopeIdHex: chain.scopeIdHex ?? scopeIdHex,
      successorIdHex: onChainSuccessorIdHex,
      predecessorIdHex: onChainPredecessorIdHex,
      successor,
      predecessor,
      digestMatches,
      scopeMatches,
      schemaMatches,
      familyMatches,
    });
  }

  // Case 2B: Revoked on Soroban (`revoked == true`) or legacy November local-only revocation after confirmed anchor
  if (chain.revoked || view.status === 'revoked') {
    return buildResult('revoked', {
      contractId: resolvedContractId,
      ledger: chain.ledger ?? historicalLedger,
      lifecycleState: 'revoked',
      integrityState,
      isCurrentlyValid: false,
      revokedOnChain: chain.revoked,
      revokedLedger: chain.revokedLedger ?? view.revokedLedger ?? null,
      revokedReasonHash:
        chain.revokedReasonHash ?? view.revokedReasonHash ?? null,
      readbackDigest: chain.readbackDigest,
      scopeIdHex: chain.scopeIdHex ?? scopeIdHex,
      predecessorIdHex: onChainPredecessorIdHex,
      predecessor,
      digestMatches,
      scopeMatches,
      schemaMatches,
      familyMatches,
    });
  }

  // Case 2C: Active on Soroban (`revoked == false` and `get_successor == None`) + 32-byte content match
  if (allContentChecksMatch) {
    return buildResult('confirmed', {
      contractId: resolvedContractId,
      ledger: chain.ledger ?? historicalLedger,
      lifecycleState: 'active',
      integrityState: 'intact',
      isCurrentlyValid: true,
      readbackDigest: chain.readbackDigest,
      scopeIdHex: chain.scopeIdHex ?? scopeIdHex,
      predecessorIdHex: onChainPredecessorIdHex,
      predecessor,
      digestMatches: true,
      scopeMatches: true,
      schemaMatches: true,
      familyMatches: true,
    });
  }

  // Case 2D: Record exists and is active on Soroban, but recomputed digest or V2 attributes do not match
  return buildResult('mismatch', {
    contractId: resolvedContractId,
    ledger: chain.ledger ?? historicalLedger,
    lifecycleState: 'active',
    integrityState: 'mismatch',
    isCurrentlyValid: false,
    readbackDigest: chain.readbackDigest,
    scopeIdHex: chain.scopeIdHex ?? scopeIdHex,
    predecessorIdHex: onChainPredecessorIdHex,
    predecessor,
    digestMatches,
    scopeMatches,
    schemaMatches,
    familyMatches,
  });
}
