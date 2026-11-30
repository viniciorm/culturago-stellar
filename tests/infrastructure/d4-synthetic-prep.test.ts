import { describe, it, expect, afterAll } from 'vitest';
import { closePool, query } from '@/infrastructure/database/pool';
import { CredentialV2Service } from '@/infrastructure/credentials/v2/CredentialV2Service';
import {
  validateTestDatabaseUrl,
  assertIsolatedTestDatabase,
} from '../fixtures/assertIsolatedTestDatabase';
import {
  D4_SYNTHETIC_FIXTURES,
  deriveD4PreparedOnChainIdentifiers,
  prepareD4SyntheticIssuance,
  validateD4PrepDatabaseUrl,
} from '../../scripts/prepare-d4-synthetic-issuance.mjs';

const testDbUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:test@127.0.0.1:5433/culturago_test';
validateTestDatabaseUrl(testDbUrl);
process.env.DATABASE_URL = testDbUrl;

describe('D4 Synthetic Credential Preparation (D4-SINT-001)', () => {
  afterAll(async () => {
    await query(
      `DELETE FROM credential_evidence WHERE credential_id IN (
         SELECT id FROM credentials WHERE participation_id = $1
       )`,
      [D4_SYNTHETIC_FIXTURES.participationId]
    );
    await query(`DELETE FROM credentials WHERE participation_id = $1`, [
      D4_SYNTHETIC_FIXTURES.participationId,
    ]);
    await closePool();
  });

  it('rejects production, FDVC pilot, and non-authorized databases in validateD4PrepDatabaseUrl', () => {
    expect(() =>
      validateD4PrepDatabaseUrl('postgresql://user:pass@127.0.0.1:5432/culturago')
    ).toThrow(/Production\/Festival databases are strictly prohibited/);

    expect(() =>
      validateD4PrepDatabaseUrl('postgresql://user:pass@127.0.0.1:5432/fdvc2026_test')
    ).toThrow(/Production\/Festival databases are strictly prohibited/);

    expect(() =>
      validateD4PrepDatabaseUrl(
        'postgresql://user:pass@culturago-postgres-dev:5432/culturago_dev',
        false
      )
    ).toThrow(/Only local '\*_test'/);

    expect(
      validateD4PrepDatabaseUrl(
        'postgresql://user:pass@culturago-postgres-dev:5432/culturago_dev',
        true
      )
    ).toBe('culturago_dev');
  });

  it('idempotently seeds D4-SINT-001 in PostgreSQL without issuing on-chain or altering historical records, and supports authorized V2 issuance', async () => {
    await assertIsolatedTestDatabase(testDbUrl, query);

    const firstRun = await prepareD4SyntheticIssuance(testDbUrl);
    const secondRun = await prepareD4SyntheticIssuance(testDbUrl);

    expect(firstRun.alreadyIssuedCredential).toBeNull();
    expect(secondRun.alreadyIssuedCredential).toBeNull();

    const ids = deriveD4PreparedOnChainIdentifiers();
    expect(ids.familyCode).toBe(101);
    expect(ids.hashSchema).toBe(2);
    expect(ids.issuerIdHex).toBe(
      '52e41ff0dbdf47573f9743c586363426126b458ee8471cf32069abd87c9bb96f'
    );
    expect(ids.subjectIdHex).toBe(
      '4f07bd3e09d21c13371c9b98a9b17b0dc1fb315e7debe9d4b256ef673929b21b'
    );
    expect(ids.eventIdHex).toMatch(/^[0-9a-f]{64}$/);
    expect(ids.scopeIdHex).toMatch(/^[0-9a-f]{64}$/);
    expect(ids.businessKeyHex).toMatch(/^[0-9a-f]{64}$/);

    // Verify D4-SINT-001 satisfies all CredentialV2Service operator + evidence rules
    const service = new CredentialV2Service();
    const issued = await service.issueCredential({
      actor: {
        accountId: D4_SYNTHETIC_FIXTURES.operatorAccountId,
        role: 'operator',
        issuerEntityIds: [D4_SYNTHETIC_FIXTURES.issuerId],
        personEntityId: null,
        walletAddress: 'GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL',
        isServiceIdentity: false,
      },
      issuerEntityId: D4_SYNTHETIC_FIXTURES.issuerId,
      subjectEntityId: D4_SYNTHETIC_FIXTURES.subjectId,
      eventEntityId: D4_SYNTHETIC_FIXTURES.eventId,
      credentialFamily: 'participant',
      participationMode: 'solo',
      participationId: D4_SYNTHETIC_FIXTURES.participationId,
      displayLabel: 'Participante',
      displaySubtitle: 'Solista',
      presentationCode: D4_SYNTHETIC_FIXTURES.presentationCode,
      organizationName: D4_SYNTHETIC_FIXTURES.issuerName,
      roles: ['dancer'],
      evidences: [
        {
          sourceType: 'participation',
          sourceId: D4_SYNTHETIC_FIXTURES.participationId,
          evidenceRole: 'confirmed_solo_performance',
        },
      ],
    });

    expect(issued.publicId).toMatch(/^cg2_/);
    expect(issued.credentialFamily).toBe('participant');
    expect(issued.payloadDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(issued.canonicalPayload.claim.presentation_code).toBe('D4-SINT-001');
  });
});
