import 'server-only';
import { PoolClient } from 'pg';
import { ActorContext, assertRole } from '../../auth/actorContext';
import { query, translatePgError, withTransaction } from '../../database/pool';
import { domainError } from '../../../domain/errors';
import {
  CanonicalPayloadV2,
  CredentialFamily,
  EvidenceSourceType,
  ParticipationMode,
  buildCanonicalPayloadV2,
  computePayloadDigestV2,
  computeV2CredentialIdHex,
  generatePublicIdV2,
  validateCredentialV2Input,
} from '../../../domain/credentials/v2';
import {
  HistoricalIssuanceOperationAuditRef,
  LinkedPredecessorRefV21,
  LinkedSuccessorSnapshotV21,
  PublicCredentialStellarVerificationV2,
  verifyPresentedCredentialV2,
} from './publicVerification';

export interface EvidenceInputParam {
  sourceType: EvidenceSourceType;
  sourceId: string;
  evidenceRole: string;
  notes?: string | null;
}

export interface IssueCredentialV2Params {
  /** Trusted server session context, never deserialized from a form. */
  actor: ActorContext;
  issuerEntityId: string;
  subjectEntityId: string;
  eventEntityId: string;
  credentialFamily: CredentialFamily;
  participationMode: ParticipationMode;
  participationId?: string | null;
  displayLabel: string;
  displaySubtitle: string;
  presentationCode?: string | null;
  organizationName?: string | null;
  roles: string[];
  evidences: EvidenceInputParam[];
  issuedAt?: string;
  publicId?: string;
}

export interface CredentialEvidenceRecord {
  id: string;
  credentialId: string;
  sourceType: EvidenceSourceType;
  sourceId: string;
  evidenceRole: string;
  notes: string | null;
  createdAt: string;
}

export interface CredentialV2Record {
  id: string;
  publicId: string;
  issuerEntityId: string;
  subjectEntityId: string;
  eventEntityId: string;
  credentialFamily: CredentialFamily;
  participationMode: ParticipationMode;
  participationId: string | null;
  schemaVersion: 'culturago.credential.v2';
  displayLabel: string;
  displaySubtitle: string;
  canonicalPayload: CanonicalPayloadV2;
  payloadDigest: string;
  status: 'draft' | 'issued' | 'revoked' | 'replaced';
  issuedAt: string;
  issuedLedger?: number | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
  evidences: CredentialEvidenceRecord[];
}

export type PublicCredentialStellarView = PublicCredentialStellarVerificationV2;

export interface PublicCredentialView {
  id: string;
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
  payloadDigest: string;
  canonicalPayload: CanonicalPayloadV2;
  historicalOperation?: HistoricalIssuanceOperationAuditRef | null;
  stellar?: PublicCredentialStellarView;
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

/**
 * Deterministically normalizes a calendar date (DATE column without time) to
 * `YYYY-MM-DD`, preventing server timezone shifts or localized
 * `Date.prototype.toString()` strings.
 */
export function normalizeCalendarDateV2(val: unknown): string | null {
  if (val == null || val === '') return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (match) return match[1];
    throw domainError(
      'INVALID_CREDENTIAL',
      `Invalid calendar date format '${trimmed}'; expected YYYY-MM-DD`
    );
  }
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) {
      throw domainError('INVALID_CREDENTIAL', 'Invalid Date instance for calendar date');
    }
    const isLocalMidnight =
      val.getHours() === 0 &&
      val.getMinutes() === 0 &&
      val.getSeconds() === 0 &&
      val.getMilliseconds() === 0;
    const year = isLocalMidnight ? val.getFullYear() : val.getUTCFullYear();
    const month = (isLocalMidnight ? val.getMonth() : val.getUTCMonth()) + 1;
    const day = isLocalMidnight ? val.getDate() : val.getUTCDate();
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  throw domainError(
    'INVALID_CREDENTIAL',
    `Unsupported calendar date value type '${typeof val}'`
  );
}

export class CredentialV2Service {
  /**
   * Issues a new Credential V2 transactionally.
   * Ensures deterministic canonical payload generation, SHA-256 payload_digest calculation,
   * database constraints, and polymorphic evidence persistence.
   */
  async issueCredential(
    params: IssueCredentialV2Params,
    existingClient?: PoolClient
  ): Promise<CredentialV2Record> {
    this.assertOperator(params.actor, params.issuerEntityId);
    const execute = async (client: PoolClient): Promise<CredentialV2Record> => {
      // 1. Fetch and validate Issuer
      const issuerRes = await client.query<{
        id: string;
        display_name: string;
        kind: string;
        slug: string | null;
      }>(
        `SELECT id, display_name, kind, slug FROM entities WHERE id = $1`,
        [params.issuerEntityId]
      );
      if (issuerRes.rows.length === 0) {
        throw domainError('INVALID_CREDENTIAL', `Issuer entity '${params.issuerEntityId}' not found`);
      }
      const issuer = issuerRes.rows[0];

      // 2. Fetch and validate Subject
      const subjectRes = await client.query<{
        id: string;
        display_name: string;
        kind: string;
        slug: string | null;
        artistic_name: string | null;
      }>(
        `SELECT e.id, e.display_name, e.kind, e.slug, p.artistic_name
         FROM entities e
         LEFT JOIN people p ON p.entity_id = e.id
         WHERE e.id = $1`,
        [params.subjectEntityId]
      );
      if (subjectRes.rows.length === 0) {
        throw domainError('INVALID_CREDENTIAL', `Subject entity '${params.subjectEntityId}' not found`);
      }
      const subject = subjectRes.rows[0];

      // 3. Fetch and validate Event
      const eventRes = await client.query<{
        id: string;
        name: string;
        year: number;
        start_date: string | Date;
        end_date: string | Date | null;
        location: string | null;
      }>(
        `SELECT e.id, ev.name, ev.year, ev.start_date::text AS start_date, ev.end_date::text AS end_date, ev.location
         FROM entities e
         JOIN events ev ON ev.entity_id = e.id
         WHERE e.id = $1`,
        [params.eventEntityId]
      );
      if (eventRes.rows.length === 0) {
        throw domainError('INVALID_CREDENTIAL', `Event entity '${params.eventEntityId}' not found`);
      }
      const event = eventRes.rows[0];

      // 4. Validate Evidences polymorphic existence
      if (!params.evidences || params.evidences.length === 0) {
        throw domainError('INVALID_EVIDENCE', 'Credential V2 requires at least one evidence item');
      }

      for (const ev of params.evidences) {
        if (ev.sourceType === 'participation') {
          const partRes = await client.query(
            `SELECT id FROM participations WHERE id = $1
             AND subject_entity_id = $2 AND event_id = $3
             AND state IN ('participation_confirmed', 'credential_issued') FOR SHARE`,
            [ev.sourceId, params.subjectEntityId, params.eventEntityId]
          );
          if (partRes.rows.length === 0) {
            throw domainError('INVALID_EVIDENCE', `Participation '${ev.sourceId}' must belong to this subject/event and be confirmed`);
          }
        } else if (ev.sourceType === 'relationship') {
          const relRes = await client.query(
            `SELECT id FROM relationships WHERE id = $1
             AND from_entity_id = $2 AND context_event_id = $3
             AND to_entity_id IN ($3, $4) AND status = 'active'
             AND relationship_type IN ('producer_of', 'organizer_of', 'provider_of',
                 'technical_partner_of', 'official_photographer_of', 'official_videographer_of',
                 'venue_of', 'media_partner_of', 'food_partner_of', 'sponsor_of') FOR SHARE`,
            [ev.sourceId, params.subjectEntityId, params.eventEntityId, params.issuerEntityId]
          );
          if (relRes.rows.length === 0) {
            throw domainError('INVALID_EVIDENCE', `Relationship '${ev.sourceId}' must be active, allowed, and linked to this subject/event`);
          }
        } else {
          throw domainError('INVALID_EVIDENCE', `Invalid evidence source_type '${ev.sourceType}'`);
        }
      }

      // 5. Check family & mode coherence
      if (params.credentialFamily === 'participant' || params.credentialFamily === 'guest') {
        if (!params.participationId) {
          throw domainError(
            'INVALID_CREDENTIAL',
            `Family '${params.credentialFamily}' requires a valid participationId`
          );
        }
        if (params.participationMode !== 'solo' && params.participationMode !== 'group') {
          throw domainError(
            'INVALID_CREDENTIAL',
            `Family '${params.credentialFamily}' requires mode 'solo' or 'group'`
          );
        }
        const hasParticipationEvidence = params.evidences.some(
          (e) => e.sourceType === 'participation' && e.sourceId === params.participationId
        );
        if (!hasParticipationEvidence) {
          throw domainError(
            'INVALID_EVIDENCE',
            `Evidence list must include the main participation '${params.participationId}'`
          );
        }
      } else if (params.credentialFamily === 'staff') {
        if (params.participationMode !== 'not_applicable') {
          throw domainError(
            'INVALID_CREDENTIAL',
            `Family 'staff' requires mode 'not_applicable'`
          );
        }
        if (params.participationId != null) {
          throw domainError(
            'INVALID_CREDENTIAL',
            `Family 'staff' must have participationId as null`
          );
        }
        const hasRelationshipEvidence = params.evidences.some(
          (e) => e.sourceType === 'relationship'
        );
        if (!hasRelationshipEvidence) {
          throw domainError(
            'INVALID_EVIDENCE',
            `Staff credential requires at least one relationship evidence`
          );
        }
      }

      // 6. Generate public_id and timestamps
      const publicId = params.publicId || generatePublicIdV2();
      const issuedAt = params.issuedAt || new Date().toISOString();

      // Normalize calendar dates deterministically (YYYY-MM-DD, timezone-independent)
      const normalizedStartDate = normalizeCalendarDateV2(event.start_date);
      const normalizedEndDate = normalizeCalendarDateV2(event.end_date);

      // 7. Build Canonical Payload V2
      const canonicalPayload = buildCanonicalPayloadV2({
        publicId,
        credentialFamily: params.credentialFamily,
        participationMode: params.participationMode,
        issuer: {
          id: issuer.id,
          display_name: issuer.display_name,
          kind: issuer.kind,
          ...(issuer.slug ? { slug: issuer.slug } : {}),
        },
        subject: {
          id: subject.id,
          display_name: subject.display_name,
          kind: subject.kind,
          ...(subject.artistic_name ? { artistic_name: subject.artistic_name } : {}),
          ...(subject.slug ? { slug: subject.slug } : {}),
        },
        event: {
          id: event.id,
          name: event.name,
          ...(event.year != null ? { year: event.year } : {}),
          ...(normalizedStartDate ? { start_date: normalizedStartDate } : {}),
          ...(normalizedEndDate ? { end_date: normalizedEndDate } : {}),
          ...(event.location ? { location: event.location } : {}),
        },
        displayLabel: params.displayLabel,
        displaySubtitle: params.displaySubtitle,
        presentationCode: params.presentationCode,
        organizationName: params.organizationName,
        roles: params.roles,
        evidences: params.evidences.map((e) => ({
          source_type: e.sourceType,
          source_id: e.sourceId,
          evidence_role: e.evidenceRole,
        })),
        issuedAt,
      });

      // 8. Compute payload digest
      const payloadDigest = computePayloadDigestV2(canonicalPayload);

      // 9. Domain validation
      validateCredentialV2Input({
        publicId,
        issuerEntityId: params.issuerEntityId,
        subjectEntityId: params.subjectEntityId,
        eventEntityId: params.eventEntityId,
        credentialFamily: params.credentialFamily,
        participationMode: params.participationMode,
        participationId: params.participationId,
        schemaVersion: 'culturago.credential.v2',
        displayLabel: params.displayLabel,
        displaySubtitle: params.displaySubtitle,
        canonicalPayload,
        payloadDigest,
        issuedAt,
      });

      // 10. Persist credential into database
      try {
        const credRes = await client.query<{
          id: string;
          public_id: string;
          issuer_entity_id: string;
          subject_entity_id: string;
          event_id: string;
          credential_family: CredentialFamily;
          participation_mode: ParticipationMode;
          participation_id: string | null;
          schema_version: 'culturago.credential.v2';
          display_label: string;
          display_subtitle: string;
          canonical_payload: CanonicalPayloadV2;
          payload_digest: string;
          status: 'draft' | 'issued' | 'revoked';
          issued_at: string;
          revoked_at: string | null;
          created_at: string;
          updated_at: string;
        }>(
          `INSERT INTO credentials (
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
            issued_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'issued', $13
          ) RETURNING *`,
          [
            publicId,
            params.issuerEntityId,
            params.subjectEntityId,
            params.eventEntityId,
            params.credentialFamily,
            params.participationMode,
            params.participationId || null,
            'culturago.credential.v2',
            params.displayLabel,
            params.displaySubtitle,
            JSON.stringify(canonicalPayload),
            payloadDigest,
            issuedAt,
          ]
        );

        const createdCred = credRes.rows[0];

        // 11. Persist credential_evidence
        const insertedEvidences: CredentialEvidenceRecord[] = [];
        for (const ev of params.evidences) {
          const evRes = await client.query<{
            id: string;
            credential_id: string;
            source_type: EvidenceSourceType;
            source_id: string;
            evidence_role: string;
            notes: string | null;
            created_at: string;
          }>(
            `INSERT INTO credential_evidence (
              credential_id,
              source_type,
              source_id,
              evidence_role,
              notes
            ) VALUES ($1, $2, $3, $4, $5)
            RETURNING *`,
            [createdCred.id, ev.sourceType, ev.sourceId, ev.evidenceRole, ev.notes || null]
          );
          insertedEvidences.push({
            id: evRes.rows[0].id,
            credentialId: evRes.rows[0].credential_id,
            sourceType: evRes.rows[0].source_type,
            sourceId: evRes.rows[0].source_id,
            evidenceRole: evRes.rows[0].evidence_role,
            notes: evRes.rows[0].notes,
            createdAt: evRes.rows[0].created_at,
          });
        }

        return {
          id: createdCred.id,
          publicId: createdCred.public_id,
          issuerEntityId: createdCred.issuer_entity_id,
          subjectEntityId: createdCred.subject_entity_id,
          eventEntityId: createdCred.event_id,
          credentialFamily: createdCred.credential_family,
          participationMode: createdCred.participation_mode,
          participationId: createdCred.participation_id,
          schemaVersion: createdCred.schema_version,
          displayLabel: createdCred.display_label,
          displaySubtitle: createdCred.display_subtitle,
          canonicalPayload: createdCred.canonical_payload,
          payloadDigest: createdCred.payload_digest,
          status: createdCred.status,
          issuedAt: createdCred.issued_at,
          revokedAt: createdCred.revoked_at,
          createdAt: createdCred.created_at,
          updatedAt: createdCred.updated_at,
          evidences: insertedEvidences,
        };
      } catch (err: any) {
        if (err.code === '23505') {
          // Unique violation
          if (err.constraint === 'uq_credentials_public_id') {
            throw domainError('ALREADY_EXISTS', `Public ID '${publicId}' already exists`);
          }
          if (err.constraint === 'uq_credentials_participant_guest_non_revoked') {
            throw domainError(
              'ALREADY_EXISTS',
              `An active credential already exists for subject '${params.subjectEntityId}' and participation '${params.participationId}' in this event`
            );
          }
          if (err.constraint === 'uq_credentials_staff_non_revoked') {
            throw domainError(
              'ALREADY_EXISTS',
              `An active staff credential already exists for subject '${params.subjectEntityId}' in this event`
            );
          }
        }
        translatePgError(err);
      }
    };

    if (existingClient) {
      return execute(existingClient);
    }
    return withTransaction(execute);
  }

  /**
   * Finds an existing non-revoked V2 credential for a given participation so
   * that retrying `/organizer` issuance after an uncertain or failed Stellar
   * transaction reuses the persisted credential rather than duplicating it.
   */
  async findActiveCredentialForParticipation(params: {
    actor: ActorContext;
    issuerEntityId: string;
    subjectEntityId: string;
    eventEntityId: string;
    credentialFamily: 'participant' | 'guest';
    participationId: string;
  }): Promise<CredentialV2Record | null> {
    this.assertOperator(params.actor, params.issuerEntityId);
    const credRes = await query<{
      id: string;
      public_id: string;
      issuer_entity_id: string;
      subject_entity_id: string;
      event_id: string;
      credential_family: CredentialFamily;
      participation_mode: ParticipationMode;
      participation_id: string | null;
      schema_version: 'culturago.credential.v2';
      display_label: string;
      display_subtitle: string;
      canonical_payload: CanonicalPayloadV2;
      payload_digest: string;
      status: 'draft' | 'issued' | 'revoked' | 'replaced';
      issued_at: string;
      issued_ledger: number | null;
      revoked_at: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT *
       FROM credentials
       WHERE subject_entity_id = $1
         AND event_id = $2
         AND credential_family = $3
         AND participation_id = $4
         AND schema_version = 'culturago.credential.v2'
         AND status != 'revoked'
         AND replaced_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [
        params.subjectEntityId,
        params.eventEntityId,
        params.credentialFamily,
        params.participationId,
      ]
    );

    if (credRes.rows.length === 0) {
      return null;
    }

    const row = credRes.rows[0];
    if (row.issuer_entity_id !== params.issuerEntityId) {
      throw domainError(
        'UNAUTHORIZED',
        'Active credential for this participation belongs to a different issuer'
      );
    }

    const evRes = await query<{
      id: string;
      credential_id: string;
      source_type: EvidenceSourceType;
      source_id: string;
      evidence_role: string;
      notes: string | null;
      created_at: string;
    }>(
      `SELECT id, credential_id, source_type, source_id, evidence_role, notes, created_at
       FROM credential_evidence
       WHERE credential_id = $1
       ORDER BY created_at ASC`,
      [row.id]
    );

    return {
      id: row.id,
      publicId: row.public_id,
      issuerEntityId: row.issuer_entity_id,
      subjectEntityId: row.subject_entity_id,
      eventEntityId: row.event_id,
      credentialFamily: row.credential_family,
      participationMode: row.participation_mode,
      participationId: row.participation_id,
      schemaVersion: row.schema_version,
      displayLabel: row.display_label,
      displaySubtitle: row.display_subtitle,
      canonicalPayload:
        typeof row.canonical_payload === 'string'
          ? JSON.parse(row.canonical_payload)
          : row.canonical_payload,
      payloadDigest: row.payload_digest,
      status: row.status,
      issuedAt: row.issued_at,
      issuedLedger: row.issued_ledger,
      revokedAt: row.revoked_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      evidences: evRes.rows.map((e) => ({
        id: e.id,
        credentialId: e.credential_id,
        sourceType: e.source_type,
        sourceId: e.source_id,
        evidenceRole: e.evidence_role,
        notes: e.notes,
        createdAt: e.created_at,
      })),
    };
  }

  /**
   * Lightweight existence check for QR endpoint without blocking on Soroban RPC.
   */
  async credentialExistsByPublicId(publicId: string): Promise<boolean> {
    const res = await query<{ id: string }>(
      `SELECT id
       FROM credentials
       WHERE public_id = $1
         AND schema_version = 'culturago.credential.v2'
       LIMIT 1`,
      [publicId]
    );
    return res.rows.length > 0;
  }

  /**
   * Loads the presented fields and historical Stellar operation references for a
   * credential without performing live Soroban RPC readbacks (used both as the
   * base snapshot for public verification and for resolving a single-hop V2.1
   * successor snapshot without recursion).
   */
  private async loadCredentialSnapshotByPublicId(
    publicId: string,
    options?: { includeLinkedLineage?: boolean }
  ): Promise<{
    baseView: Omit<PublicCredentialView, 'canonicalPayload' | 'historicalOperation' | 'stellar'>;
    storedPayload: CanonicalPayloadV2;
    historicalOperation: HistoricalIssuanceOperationAuditRef | null;
  } | null> {
    const credRes = await query<{
      id: string;
      public_id: string;
      status: 'draft' | 'issued' | 'revoked' | 'replaced';
      schema_version: 'culturago.credential.v2';
      credential_family: CredentialFamily;
      participation_mode: ParticipationMode;
      participation_id: string | null;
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
      replaced_by_public_id: string | null;
      replaces_public_id: string | null;
      pred_replaced_ledger: number | null;
      pred_replacement_preset_id: string | null;
      issuer_id: string;
      issuer_name: string;
      issuer_kind: string;
      issuer_slug: string | null;
      subject_id: string;
      subject_name: string;
      subject_kind: string;
      subject_slug: string | null;
      subject_artistic_name: string | null;
      event_id: string;
      event_name: string;
      event_year: number | null;
      event_start_date: string | null;
      event_end_date: string | null;
      event_location: string | null;
    }>(
      `SELECT
        c.id,
        c.public_id,
        c.status,
        c.schema_version,
        c.credential_family,
        c.participation_mode,
        c.participation_id,
        c.display_label,
        c.display_subtitle,
        c.canonical_payload,
        c.payload_digest,
        c.issued_at,
        c.issued_ledger,
        c.revoked_at,
        c.revoked_ledger,
        c.revoked_reason_hash,
        c.replaced_at,
        c.replaced_ledger,
        c.replacement_preset_id,
        c.registry_contract_id,
        succ.public_id AS replaced_by_public_id,
        pred.public_id AS replaces_public_id,
        pred.replaced_ledger AS pred_replaced_ledger,
        pred.replacement_preset_id AS pred_replacement_preset_id,
        iss.id AS issuer_id,
        iss.display_name AS issuer_name,
        iss.kind AS issuer_kind,
        iss.slug AS issuer_slug,
        sub.id AS subject_id,
        sub.display_name AS subject_name,
        sub.kind AS subject_kind,
        sub.slug AS subject_slug,
        p.artistic_name AS subject_artistic_name,
        ev.entity_id AS event_id,
        ev.name AS event_name,
        ev.year AS event_year,
        ev.start_date::text AS event_start_date,
        ev.end_date::text AS event_end_date,
        ev.location AS event_location
      FROM credentials c
      LEFT JOIN credentials succ ON succ.id = c.replaced_by_credential_id
      LEFT JOIN credentials pred ON pred.id = c.replaces_credential_id
      JOIN entities iss ON iss.id = c.issuer_entity_id
      JOIN entities sub ON sub.id = c.subject_entity_id
      LEFT JOIN people p ON p.entity_id = sub.id
      JOIN events ev ON ev.entity_id = c.event_id
      WHERE c.public_id = $1 AND c.schema_version = 'culturago.credential.v2'`,
      [publicId]
    );

    if (credRes.rows.length === 0) {
      return null;
    }

    const row = credRes.rows[0];

    const evidenceRes = await query<{
      id: string;
      source_type: EvidenceSourceType;
      source_id: string;
      evidence_role: string;
      notes: string | null;
    }>(
      `SELECT id, source_type, source_id, evidence_role, notes
       FROM credential_evidence
       WHERE credential_id = $1
       ORDER BY created_at ASC`,
      [row.id]
    );

    const storedPayload: CanonicalPayloadV2 =
      typeof row.canonical_payload === 'string'
        ? JSON.parse(row.canonical_payload)
        : row.canonical_payload;

    const credentialIdHex = computeV2CredentialIdHex(row.public_id);

    const [opRes, replaceOpRes, revokeOpRes] = await Promise.all([
      query<{
        phase: string;
        tx_hash: string | null;
        ledger: number | null;
        operation_type: string;
        payload: {
          expected?: {
            metadataHash?: string;
            successorMetadataHash?: string;
          };
        } | null;
      }>(
        `SELECT phase, tx_hash, ledger, operation_type::text AS operation_type, payload
         FROM stellar_operations
         WHERE idempotency_key = $1
            OR (subject_key = $2 AND operation_type IN ('issue_credential', 'replace_credential'))
         ORDER BY
           CASE phase WHEN 'confirmed' THEN 0 ELSE 1 END,
           created_at DESC
         LIMIT 1`,
        [`issue_v2:${row.public_id}`, credentialIdHex]
      ),
      query<{
        phase: string;
        tx_hash: string | null;
        ledger: number | null;
        payload: {
          context?: {
            replacementPlan?: {
              successorCredentialUuid?: string;
              successorPublicId: string;
              presetId: string;
              displayLabel: string;
              displaySubtitle: string;
              participationMode: ParticipationMode;
              presentationCode: string | null;
              organizationName: string;
              roles: string[];
              evidenceRole: string;
              successorIssuedAt: string;
              successorCanonicalPayload: CanonicalPayloadV2;
              successorPayloadDigest: string;
              registryContractId: string;
            };
          };
        } | null;
      }>(
        `SELECT phase, tx_hash, ledger, payload
         FROM stellar_operations
         WHERE idempotency_key = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [`replace_v21:${row.public_id}`]
      ),
      query<{
        phase: string;
        tx_hash: string | null;
        ledger: number | null;
      }>(
        `SELECT phase, tx_hash, ledger
         FROM stellar_operations
         WHERE idempotency_key = $1
            OR (subject_key = $2 AND operation_type = 'revoke_credential')
         ORDER BY
           CASE phase WHEN 'confirmed' THEN 0 ELSE 1 END,
           created_at DESC
         LIMIT 1`,
        [`revoke_v21:${row.public_id}`, credentialIdHex]
      ),
    ]);

    const opRow = opRes.rows[0] ?? null;
    const replaceOpRow = replaceOpRes.rows[0] ?? null;
    const revokeOpRow = revokeOpRes.rows[0] ?? null;

    const historicalOperation: HistoricalIssuanceOperationAuditRef | null = opRow
      ? {
          phase: opRow.phase,
          txHash: opRow.tx_hash,
          ledger: opRow.ledger,
          expectedDigest:
            opRow.operation_type === 'replace_credential'
              ? (opRow.payload?.expected?.successorMetadataHash ??
                opRow.payload?.expected?.metadataHash ??
                null)
              : (opRow.payload?.expected?.metadataHash ?? null),
        }
      : null;

    const toIsoOrNull = (val: unknown): string | null =>
      val == null
        ? null
        : val instanceof Date
          ? val.toISOString()
          : String(val);

    const rowIssuedIso = toIsoOrNull(row.issued_at) ?? '';
    const payloadIssuedIso = storedPayload?.issued_at ?? rowIssuedIso;
    const resolvedIssuedAt =
      payloadIssuedIso &&
      !Number.isNaN(Date.parse(payloadIssuedIso)) &&
      !Number.isNaN(Date.parse(rowIssuedIso)) &&
      Date.parse(payloadIssuedIso) === Date.parse(rowIssuedIso)
        ? payloadIssuedIso
        : rowIssuedIso || payloadIssuedIso;

    const resolvedRevokedAt = toIsoOrNull(row.revoked_at);
    const resolvedReplacedAt = toIsoOrNull(row.replaced_at);

    const canonicalIssuer = storedPayload?.issuer;
    const canonicalSubject = storedPayload?.subject;
    const canonicalEvent = storedPayload?.event;
    const canonicalClaim = storedPayload?.claim;

    const evidencesView =
      evidenceRes.rows.length > 0
        ? evidenceRes.rows.map((ev) => ({
            id: ev.id,
            sourceType: ev.source_type,
            sourceId: ev.source_id,
            evidenceRole: ev.evidence_role,
            notes: ev.notes,
          }))
        : (canonicalClaim?.evidences ?? []).map((ev, idx) => ({
            id: `canonical-ev-${idx}`,
            sourceType: ev.source_type,
            sourceId: ev.source_id,
            evidenceRole: ev.evidence_role,
            notes: null,
          }));

    let linkedSuccessor: LinkedSuccessorSnapshotV21 | null = null;
    let linkedPredecessor: LinkedPredecessorRefV21 | null = null;

    if (options?.includeLinkedLineage) {
      if (row.replaced_by_public_id) {
        const succSnap = await this.loadCredentialSnapshotByPublicId(
          row.replaced_by_public_id,
          { includeLinkedLineage: false }
        );
        if (succSnap) {
          linkedSuccessor = {
            ...succSnap.baseView,
            revokeTxHash: succSnap.baseView.revokeTxHash ?? null,
          };
        }
      } else if (
        replaceOpRow?.phase === 'confirmed' &&
        replaceOpRow.payload?.context?.replacementPlan
      ) {
        const plan = replaceOpRow.payload.context.replacementPlan;
        const planPayload = plan.successorCanonicalPayload;
        linkedSuccessor = {
          publicId: plan.successorPublicId,
          status: 'issued',
          schemaVersion: 'culturago.credential.v2',
          credentialFamily: 'participant',
          participationMode: plan.participationMode,
          participationId: row.participation_id,
          displayLabel: plan.displayLabel,
          displaySubtitle: plan.displaySubtitle,
          presentationCode: plan.presentationCode,
          organizationName: plan.organizationName,
          roles: [...plan.roles],
          issuedAt: plan.successorIssuedAt,
          issuedLedger: replaceOpRow.ledger,
          registryContractId: plan.registryContractId,
          payloadDigest: plan.successorPayloadDigest,
          issuer: {
            id: planPayload.issuer.id,
            displayName: planPayload.issuer.display_name,
            kind: planPayload.issuer.kind,
            ...(planPayload.issuer.slug ? { slug: planPayload.issuer.slug } : {}),
          },
          subject: {
            id: planPayload.subject.id,
            displayName: planPayload.subject.display_name,
            kind: planPayload.subject.kind,
            artisticName: planPayload.subject.artistic_name ?? null,
            ...(planPayload.subject.slug
              ? { slug: planPayload.subject.slug }
              : {}),
          },
          event: {
            id: planPayload.event.id,
            name: planPayload.event.name,
            year: planPayload.event.year ?? null,
            startDate: planPayload.event.start_date ?? null,
            endDate: planPayload.event.end_date ?? null,
            location: planPayload.event.location ?? null,
          },
          evidences: planPayload.claim.evidences.map((ev, idx) => ({
            id: `plan-ev-${idx}`,
            sourceType: ev.source_type,
            sourceId: ev.source_id,
            evidenceRole: ev.evidence_role,
            notes: null,
          })),
        };
      }

      if (row.replaces_public_id) {
        const predRepOp = await query<{ tx_hash: string | null }>(
          `SELECT tx_hash
           FROM stellar_operations
           WHERE idempotency_key = $1 AND phase = 'confirmed'
           LIMIT 1`,
          [`replace_v21:${row.replaces_public_id}`]
        );
        linkedPredecessor = {
          publicId: row.replaces_public_id,
          replacedLedger: row.pred_replaced_ledger ?? row.issued_ledger ?? null,
          replacementPresetId:
            row.pred_replacement_preset_id ?? row.replacement_preset_id ?? null,
          replaceTxHash: predRepOp.rows[0]?.tx_hash ?? null,
        };
      }
    }

    const replaceTxHash =
      replaceOpRow?.phase === 'confirmed' ? replaceOpRow.tx_hash : null;
    const revokeTxHash =
      revokeOpRow?.phase === 'confirmed' ? revokeOpRow.tx_hash : null;

    const baseView = {
      id: row.id,
      publicId: row.public_id,
      status: row.status,
      schemaVersion: row.schema_version,
      credentialFamily: row.credential_family,
      participationMode: row.participation_mode,
      participationId: row.participation_id,
      displayLabel:
        row.display_label !== canonicalClaim?.display_label
          ? row.display_label
          : (canonicalClaim?.display_label ?? row.display_label),
      displaySubtitle:
        row.display_subtitle !== canonicalClaim?.display_subtitle
          ? row.display_subtitle
          : (canonicalClaim?.display_subtitle ?? row.display_subtitle),
      presentationCode: canonicalClaim?.presentation_code ?? null,
      organizationName: canonicalClaim?.organization_name ?? null,
      roles: [...(canonicalClaim?.roles ?? [])],
      issuedAt: resolvedIssuedAt,
      issuedLedger: row.issued_ledger,
      revokedAt: resolvedRevokedAt,
      revokedLedger: row.revoked_ledger,
      revokedReasonHash: row.revoked_reason_hash,
      replacedAt: resolvedReplacedAt,
      replacedLedger:
        row.replaced_ledger ??
        (replaceOpRow?.phase === 'confirmed' ? replaceOpRow.ledger : null),
      replacementPresetId: row.replacement_preset_id,
      replacedByPublicId:
        row.replaced_by_public_id ?? linkedSuccessor?.publicId ?? null,
      replacesPublicId: row.replaces_public_id,
      registryContractId: row.registry_contract_id,
      replaceTxHash,
      revokeTxHash,
      linkedSuccessor,
      linkedPredecessor,
      payloadDigest: row.payload_digest,
      issuer: {
        id: canonicalIssuer?.id ?? row.issuer_id,
        displayName: canonicalIssuer?.display_name ?? row.issuer_name,
        kind: canonicalIssuer?.kind ?? row.issuer_kind,
        ...(canonicalIssuer?.slug
          ? { slug: canonicalIssuer.slug }
          : row.issuer_slug
            ? { slug: row.issuer_slug }
            : {}),
      },
      subject: {
        id: canonicalSubject?.id ?? row.subject_id,
        displayName: canonicalSubject?.display_name ?? row.subject_name,
        kind: canonicalSubject?.kind ?? row.subject_kind,
        artisticName:
          canonicalSubject !== undefined
            ? (canonicalSubject.artistic_name ?? null)
            : row.subject_artistic_name,
        ...(canonicalSubject?.slug
          ? { slug: canonicalSubject.slug }
          : row.subject_slug
            ? { slug: row.subject_slug }
            : {}),
      },
      event: {
        id: canonicalEvent?.id ?? row.event_id,
        name: canonicalEvent?.name ?? row.event_name,
        year:
          canonicalEvent !== undefined
            ? (canonicalEvent.year ?? null)
            : row.event_year,
        startDate:
          canonicalEvent !== undefined
            ? (canonicalEvent.start_date ?? null)
            : normalizeCalendarDateV2(row.event_start_date),
        endDate:
          canonicalEvent !== undefined
            ? (canonicalEvent.end_date ?? null)
            : normalizeCalendarDateV2(row.event_end_date),
        location:
          canonicalEvent !== undefined
            ? (canonicalEvent.location ?? null)
            : row.event_location,
      },
      evidences: evidencesView,
    };

    return {
      baseView,
      storedPayload,
      historicalOperation,
    };
  }

  /**
   * Retrieves a credential by its public_id for public verification.
   * Returns null if not found.
   */
  async getCredentialByPublicId(
    publicId: string,
    options?: { skipStellarReadback?: boolean }
  ): Promise<PublicCredentialView | null> {
    const snapshot = await this.loadCredentialSnapshotByPublicId(publicId, {
      includeLinkedLineage: true,
    });
    if (!snapshot) {
      return null;
    }

    const { baseView, storedPayload, historicalOperation } = snapshot;

    if (options?.skipStellarReadback) {
      return {
        ...baseView,
        canonicalPayload: storedPayload,
        historicalOperation,
      };
    }

    const { stellar } = await verifyPresentedCredentialV2(
      baseView,
      historicalOperation,
      baseView.registryContractId
        ? { contractId: baseView.registryContractId }
        : undefined
    );

    return {
      ...baseView,
      issuedLedger: stellar.ledger ?? baseView.issuedLedger,
      canonicalPayload: storedPayload,
      historicalOperation,
      stellar,
    };
  }

  /**
   * Revokes a credential by its public_id.
   * STRICT IMMUTABILITY: `canonical_payload` and `payload_digest` are NOT modified.
   * Only `status` is transitioned to 'revoked' and `revoked_at` is populated.
   */
  private assertOperator(actor: ActorContext, issuerId: string): void {
    if (!actor) throw domainError('UNAUTHORIZED', 'Authenticated operator context is required');
    assertRole(actor, 'admin', 'organizer', 'operator');
    if (!actor.issuerEntityIds.includes(issuerId)) {
      throw domainError('UNAUTHORIZED', 'Operator is not linked to the credential issuer');
    }
  }

  async revokeCredential(publicId: string, actor: ActorContext): Promise<PublicCredentialView> {
    if (!actor) throw domainError('UNAUTHORIZED', 'Authenticated operator context is required');
    const owner = await query<{ issuer_entity_id: string }>(
      'SELECT issuer_entity_id FROM credentials WHERE public_id = $1', [publicId]);
    if (!owner.rows[0]) throw domainError('NOT_FOUND', 'Credential not found');
    this.assertOperator(actor, owner.rows[0].issuer_entity_id);
    const res = await query<{
      id: string;
      status: 'draft' | 'issued' | 'revoked';
    }>(
      `UPDATE credentials
       SET status = 'revoked',
           revoked_at = NOW(),
           updated_at = NOW()
       WHERE public_id = $1
       RETURNING id, status`,
      [publicId]
    );

    if (res.rows.length === 0) {
      // Check if it exists at all
      const check = await query(`SELECT id FROM credentials WHERE public_id = $1`, [publicId]);
      if (check.rows.length === 0) {
        throw domainError('NOT_FOUND', `Credential '${publicId}' not found`);
      }
    }

    const updated = await this.getCredentialByPublicId(publicId);
    if (!updated) {
      throw domainError('NOT_FOUND', `Credential '${publicId}' not found after update`);
    }
    return updated;
  }
}
