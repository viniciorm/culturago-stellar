import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computePayloadDigestV2,
  computeV2CredentialIdHex,
  type CanonicalPayloadV2,
} from '@/domain/credentials/v2';
import {
  isV2OrV21PublicId,
  parsePublicValidatorInput,
  resolvePublicValidatorTarget,
} from '@/domain/credentials/publicValidator';
import {
  deriveFromCanonicalPayload,
  verifyCredentialIndependently,
} from '../../scripts/verify-credential-stellar-cli.mjs';

describe('D3 Public Validator & Independent Keyless Verifier CLI', () => {
  it('accepts V2 and V2.1 public IDs, full QR URLs, and legacy V1 codes cleanly', () => {
    expect(isV2OrV21PublicId('cg2_-5piGh6w7-LrIjGr')).toBe(true);
    expect(isV2OrV21PublicId('cg2_5bjYVuqiWWw0JEWP')).toBe(true);
    expect(isV2OrV21PublicId('CRED-FDVC26-DCR-DEMO')).toBe(false);

    // Direct V2.1 & V2 codes
    expect(resolvePublicValidatorTarget('  cg2_-5piGh6w7-LrIjGr  ')).toBe(
      '/credentials/cg2_-5piGh6w7-LrIjGr'
    );
    expect(resolvePublicValidatorTarget('cg2_5bjYVuqiWWw0JEWP')).toBe(
      '/credentials/cg2_5bjYVuqiWWw0JEWP'
    );

    // Full QR destination URLs (including DEV demo query parameters)
    expect(
      resolvePublicValidatorTarget(
        'https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr'
      )
    ).toBe('/credentials/cg2_-5piGh6w7-LrIjGr');

    expect(
      parsePublicValidatorInput(
        'https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr?demo=successor-unavailable&utm=ignored'
      )
    ).toEqual({
      code: 'cg2_-5piGh6w7-LrIjGr',
      kind: 'v2_or_v21',
      targetPath:
        '/credentials/cg2_-5piGh6w7-LrIjGr?demo=successor-unavailable',
      demoParam: 'successor-unavailable',
    });

    // Legacy V1 code
    expect(resolvePublicValidatorTarget('CRED-FDVC26-DCR-DEMO')).toBe(
      '/credencial/CRED-FDVC26-DCR-DEMO'
    );

    expect(resolvePublicValidatorTarget('   ')).toBeNull();
  });

  it('recomputes exact 32-byte credential_id and RFC 8785 JCS SHA-256 digests in CLI matching domain v2.ts across A2, A1, B1, and November V2', () => {
    const bundleRaw = readFileSync(
      resolve(
        process.cwd(),
        'docs/evidence/2026-12/v21-d3-canonical-payloads.json'
      ),
      'utf8'
    );
    const bundle = JSON.parse(bundleRaw) as {
      credentials: Record<
        string,
        {
          credentialIdHex: string;
          expectedDigestHex: string;
          canonicalPayload: CanonicalPayloadV2;
        }
      >;
    };

    const ids = Object.keys(bundle.credentials);
    expect(ids).toEqual([
      'cg2_z19XOEQQXDwR-SRu',
      'cg2_-5piGh6w7-LrIjGr',
      'cg2_t92YVjjT6w6HK56U',
      'cg2_5bjYVuqiWWw0JEWP',
      'cg2_qrxLiD7HACX_RFd7',
      'cg2_bcNUtw-vqL9a_htS',
    ]);

    for (const [publicId, item] of Object.entries(bundle.credentials)) {
      const cliDerived = deriveFromCanonicalPayload(item.canonicalPayload);
      const domainDigest = computePayloadDigestV2(item.canonicalPayload);
      const domainIdHex = computeV2CredentialIdHex(publicId);

      expect(cliDerived.credentialIdHex).toBe(domainIdHex);
      expect(cliDerived.credentialIdHex).toBe(item.credentialIdHex);
      expect(cliDerived.recomputedDigest).toBe(domainDigest);
      expect(cliDerived.recomputedDigest).toBe(item.expectedDigestHex);
    }
  });

  it('reports unavailable cleanly in CLI when Soroban RPC fails without leaking or requiring secrets', async () => {
    const bundleRaw = readFileSync(
      resolve(
        process.cwd(),
        'docs/evidence/2026-12/v21-d3-canonical-payloads.json'
      ),
      'utf8'
    );
    const bundle = JSON.parse(bundleRaw);

    const failingFetch = async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:1');
    };

    const report = await verifyCredentialIndependently(
      'cg2_z19XOEQQXDwR-SRu',
      {
        payloadBundle: bundle,
        rpcUrl: 'http://127.0.0.1:1',
        fetchImpl: failingFetch as unknown as typeof fetch,
      }
    );

    expect(report.lifecycleState).toBe('unavailable');
    expect(report.integrityState).toBe('unverified');
    expect(report.isCurrentlyValid).toBe(false);
    expect(report.recomputedDigest).toBe(
      '5efb878d7328ee4165586ec40e9cab50ed7153b6d55052a04805f849e3182943'
    );
    expect(report.error).toContain('Soroban RPC unreachable');
  });
});
