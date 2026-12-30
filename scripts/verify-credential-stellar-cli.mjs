#!/usr/bin/env node
/**
 * CulturaGO · Independent Read-Only Stellar Credential Verifier (V2 & V2.1)
 *
 * Reproduces from a clean environment — with ZERO signing keys, ZERO login/session,
 * and ZERO database connection:
 *   1. RFC 8785 (JCS) canonicalization + domain-separated SHA-256 digest recomputation
 *      (`SHA-256("CULTURAGO\0culturago.credential.v2\0" || canonicalJsonUtf8)`).
 *   2. Keyless Soroban persistent storage readbacks (`simulateTransaction` using the
 *      all-zero read-only simulation account `GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF`):
 *        - V2 & V2.1: `get_credential`, `get_v2_scope`, `verify_credential`
 *        - V2.1 only: `get_successor`, `get_predecessor`
 *   3. Orthogonal evaluation of Content Integrity (32/32-byte hash match) vs.
 *      Lifecycle Validity (`active`, `revoked`, `replaced`, `absent`, `unavailable`).
 *   4. Automatic successor chain verification (`A1 -> B1`): verifies forward link
 *      `get_successor(A1) == id(B1)`, reverse link `get_predecessor(B1) == id(A1)`,
 *      B1's own 32-byte digest integrity, and B1's own confirmed lifecycle state
 *      (including partial-RPC-failure resilience if A1 succeeds and B1 fails).
 *
 * Usage examples:
 *   node scripts/verify-credential-stellar-cli.mjs cg2_z19XOEQQXDwR-SRu
 *   node scripts/verify-credential-stellar-cli.mjs cg2_-5piGh6w7-LrIjGr
 *   node scripts/verify-credential-stellar-cli.mjs cg2_t92YVjjT6w6HK56U
 *   node scripts/verify-credential-stellar-cli.mjs --suite d3
 *   node scripts/verify-credential-stellar-cli.mjs --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --suite d3
 *   node scripts/verify-credential-stellar-cli.mjs cg2_z19XOEQQXDwR-SRu --rpc-url http://127.0.0.1:1
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Account,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

export const DEFAULT_BASE_URL = 'https://dev.culturago.cl';
export const DEFAULT_RPC_URL = 'https://soroban-testnet.stellar.org';
export const DEFAULT_V2_CONTRACT_ID =
  'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6';
export const DEFAULT_V21_CONTRACT_ID =
  'CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y';

export const D3_REFERENCE_SUITE = [
  {
    label: 'D2/D3 Caso Activa (A2 · V2.1)',
    publicId: 'cg2_z19XOEQQXDwR-SRu',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'D2/D3 Caso Reemplazada con Sucesora Revocada (A1 -> B1 · V2.1)',
    publicId: 'cg2_-5piGh6w7-LrIjGr',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'replaced',
    expectedIntegrity: 'intact',
    expectedSuccessorPublicId: 'cg2_t92YVjjT6w6HK56U',
    expectedSuccessorLifecycle: 'revoked',
  },
  {
    label: 'D2/D3 Caso Revocada con Huella Íntegra (B1 · V2.1)',
    publicId: 'cg2_t92YVjjT6w6HK56U',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'revoked',
    expectedIntegrity: 'intact',
  },
  {
    label: 'Noviembre D2 Compatibilidad V2',
    publicId: 'cg2_5bjYVuqiWWw0JEWP',
    contractId: DEFAULT_V2_CONTRACT_ID,
    protocolVersion: 'v2',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'Noviembre D3 Compatibilidad V2',
    publicId: 'cg2_qrxLiD7HACX_RFd7',
    contractId: DEFAULT_V2_CONTRACT_ID,
    protocolVersion: 'v2',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'Noviembre D4 Compatibilidad V2',
    publicId: 'cg2_bcNUtw-vqL9a_htS',
    contractId: DEFAULT_V2_CONTRACT_ID,
    protocolVersion: 'v2',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
];

export const D4_REFERENCE_SUITE = [
  {
    label: 'D4 Demo Autoservicio · QR Original A Reemplazada con Sucesora B Revocada (A -> B · V2.1)',
    publicId: 'cg2__aM_RPMxuPg0q8Q8',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'replaced',
    expectedIntegrity: 'intact',
    expectedSuccessorPublicId: 'cg2_P1iYa8ja2hxctE0s',
    expectedSuccessorLifecycle: 'revoked',
  },
  {
    label: 'D4 Demo Autoservicio · Sucesora B Revocada con Huella Íntegra (B · V2.1)',
    publicId: 'cg2_P1iYa8ja2hxctE0s',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'revoked',
    expectedIntegrity: 'intact',
  },
  {
    label: 'D4 Demo Autoservicio · Credencial Activa de Control C (Intacta tras rechazo UNAUTHORIZED · V2.1)',
    publicId: 'cg2_DQgs39w2x47ugtkZ',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'D4 Demo Autoservicio · Credencial Activa D (5ta escritura 5/5, intacta tras rechazo RATE_LIMITED · V2.1)',
    publicId: 'cg2_BE-aDowgJhgHgl-W',
    contractId: DEFAULT_V21_CONTRACT_ID,
    protocolVersion: 'v2.1',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'Noviembre D2 Compatibilidad V2',
    publicId: 'cg2_5bjYVuqiWWw0JEWP',
    contractId: DEFAULT_V2_CONTRACT_ID,
    protocolVersion: 'v2',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'Noviembre D3 Compatibilidad V2',
    publicId: 'cg2_qrxLiD7HACX_RFd7',
    contractId: DEFAULT_V2_CONTRACT_ID,
    protocolVersion: 'v2',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
  {
    label: 'Noviembre D4 Compatibilidad V2',
    publicId: 'cg2_bcNUtw-vqL9a_htS',
    contractId: DEFAULT_V2_CONTRACT_ID,
    protocolVersion: 'v2',
    expectedLifecycle: 'active',
    expectedIntegrity: 'intact',
  },
];

const FAMILY_TO_CODE = {
  participant: 101,
  guest: 102,
  staff: 103,
};

const READONLY_SIMULATION_PUBLIC_KEY = StrKey.encodeEd25519PublicKey(
  Buffer.alloc(32, 0)
);

export function assertNoSecrets(text) {
  if (/S[A-Z2-7]{55}/.test(text)) {
    throw new Error(
      'SECURITY VIOLATION: Stellar secret seed detected; this verifier is strictly keyless.'
    );
  }
}

/**
 * RFC 8785 (JSON Canonicalization Scheme - JCS) deterministic serializer.
 */
export function canonicalizeJcs(value, seen = new Set()) {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new Error('Non-finite numbers cannot be canonicalized');
      }
      return JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (seen.has(value)) {
        throw new Error('Cyclic structures cannot be canonicalized');
      }
      seen.add(value);
      try {
        if (Array.isArray(value)) {
          return `[${value.map((item) => canonicalizeJcs(item, seen)).join(',')}]`;
        }
        const keys = Object.keys(value).sort();
        const entries = keys.map(
          (k) => `${JSON.stringify(k)}:${canonicalizeJcs(value[k], seen)}`
        );
        return `{${entries.join(',')}}`;
      } finally {
        seen.delete(value);
      }
    }
    default:
      throw new Error(`Unsupported type in JCS canonicalizer: ${typeof value}`);
  }
}

export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

export function compareHex32(hexA, hexB) {
  if (
    typeof hexA !== 'string' ||
    typeof hexB !== 'string' ||
    !/^[0-9a-fA-F]{64}$/.test(hexA) ||
    !/^[0-9a-fA-F]{64}$/.test(hexB)
  ) {
    return false;
  }
  const bufA = Buffer.from(hexA.toLowerCase(), 'hex');
  const bufB = Buffer.from(hexB.toLowerCase(), 'hex');
  return Buffer.compare(bufA, bufB) === 0 && timingSafeEqual(bufA, bufB);
}

export function deriveFromCanonicalPayload(canonicalPayload) {
  if (!canonicalPayload || typeof canonicalPayload !== 'object') {
    throw new Error('Missing or invalid canonicalPayload object');
  }
  if (canonicalPayload.schema_version !== 'culturago.credential.v2') {
    throw new Error(
      `Unsupported schema_version '${canonicalPayload.schema_version}'`
    );
  }
  const publicId = canonicalPayload.public_id;
  const familyCode = FAMILY_TO_CODE[canonicalPayload.credential_family];
  if (!publicId || !familyCode) {
    throw new Error('Invalid public_id or credential_family in canonicalPayload');
  }

  const canonicalJson = canonicalizeJcs(canonicalPayload);
  const recomputedDigest = sha256Hex(
    Buffer.from(`CULTURAGO\0culturago.credential.v2\0${canonicalJson}`, 'utf8')
  );
  const credentialIdHex = sha256Hex(
    Buffer.from(`culturago.credential.v2.id\0${publicId}`, 'utf8')
  );
  const issuerIdHex = sha256Hex(
    Buffer.from(`culturago.entity.v1\0${canonicalPayload.issuer.id}`, 'utf8')
  );
  const subjectIdHex = sha256Hex(
    Buffer.from(`culturago.entity.v1\0${canonicalPayload.subject.id}`, 'utf8')
  );
  const eventIdHex = sha256Hex(
    Buffer.from(`culturago.entity.v1\0${canonicalPayload.event.id}`, 'utf8')
  );

  let scopeIdHex = '0'.repeat(64);
  if (canonicalPayload.credential_family !== 'staff') {
    const partEvidence = (canonicalPayload.claim?.evidences ?? []).find(
      (ev) => ev.source_type === 'participation' && ev.source_id
    );
    if (!partEvidence) {
      throw new Error(
        `Missing participation evidence in canonicalPayload for ${publicId}`
      );
    }
    scopeIdHex = sha256Hex(
      Buffer.from(
        `culturago.participation.v2\0${partEvidence.source_id}`,
        'utf8'
      )
    );
  }

  return {
    publicId,
    familyCode,
    hashSchema: 2,
    canonicalJson,
    recomputedDigest,
    credentialIdHex,
    issuerIdHex,
    subjectIdHex,
    eventIdHex,
    scopeIdHex,
  };
}

export function extractPublicIdFromArg(rawArg) {
  const trimmed = String(rawArg ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    try {
      const url = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(trimmed, 'https://culturago.local');
      const m = /^\/(?:credentials|verify|credencial)\/([^/?#]+)/i.exec(
        url.pathname
      );
      if (m?.[1]) return decodeURIComponent(m[1]).trim();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function decodeHtmlEntities(html) {
  return html
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Resolves a credential's public canonical payload and metadata from either:
 *   1. A local JSON file (`--payload-file`, single payload or `{ credentials: { [publicId]: ... } }` bundle), or
 *   2. The public sessionless endpoint `<baseUrl>/api/verify/<publicId>` (with automatic
 *      fallback to parsing the public `<pre>` block on `<baseUrl>/credentials/<publicId>`).
 */
export async function fetchPublicCredentialDescriptor(
  publicId,
  {
    baseUrl = DEFAULT_BASE_URL,
    payloadBundle = null,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  if (payloadBundle) {
    if (payloadBundle.public_id === publicId) {
      return {
        publicId,
        canonicalPayload: payloadBundle,
        contractId: null,
        protocolVersion: null,
        successorPublicId: null,
        predecessorPublicId: null,
        source: 'payload-file',
      };
    }
    const entry =
      payloadBundle.credentials?.[publicId] ?? payloadBundle[publicId] ?? null;
    if (entry) {
      return {
        publicId,
        canonicalPayload: entry.canonicalPayload ?? entry,
        contractId: entry.contractId ?? null,
        protocolVersion: entry.protocolVersion ?? null,
        successorPublicId: entry.successorPublicId ?? null,
        predecessorPublicId: entry.predecessorPublicId ?? null,
        source: 'payload-file',
      };
    }
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const apiUrl = `${normalizedBase}/api/verify/${encodeURIComponent(publicId)}`;
  try {
    const apiRes = await fetchImpl(apiUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (apiRes.ok) {
      const data = await apiRes.json();
      if (data?.canonicalPayload?.public_id === publicId) {
        return {
          publicId,
          canonicalPayload: data.canonicalPayload,
          contractId: data.contractId ?? null,
          protocolVersion: data.protocolVersion ?? null,
          successorPublicId: data.lineage?.successor?.publicId ?? null,
          predecessorPublicId: data.lineage?.predecessor?.publicId ?? null,
          source: apiUrl,
        };
      }
    }
  } catch {
    // Fall back to public HTML card extraction
  }

  const pageUrl = `${normalizedBase}/credentials/${encodeURIComponent(publicId)}`;
  const pageRes = await fetchImpl(pageUrl, {
    headers: { accept: 'text/html' },
    signal: AbortSignal.timeout(20000),
  });
  if (!pageRes.ok) {
    throw new Error(
      `Unable to fetch public credential '${publicId}' from ${pageUrl} (HTTP ${pageRes.status})`
    );
  }
  const html = await pageRes.text();
  const preMatch = /<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html);
  if (!preMatch?.[1]) {
    throw new Error(
      `Could not locate Canonical Payload JSON block on ${pageUrl}`
    );
  }
  const canonicalPayload = JSON.parse(decodeHtmlEntities(preMatch[1].trim()));
  const contractMatch = /Contrato(?:[^C]*)(C[A-Z2-7]{55})/i.exec(html);
  const detectedContractId = contractMatch?.[1] ?? null;
  const succMatch = new RegExp(
    `/credentials/(cg2_[A-Za-z0-9_-]{6,64})`,
    'g'
  );
  let relatedPublicId = null;
  for (const m of html.matchAll(succMatch)) {
    if (m[1] !== publicId) {
      relatedPublicId = m[1];
      break;
    }
  }

  return {
    publicId,
    canonicalPayload,
    contractId: detectedContractId,
    protocolVersion:
      detectedContractId === DEFAULT_V21_CONTRACT_ID ? 'v2.1' : null,
    successorPublicId: relatedPublicId,
    predecessorPublicId: null,
    source: pageUrl,
  };
}

export async function simulateSorobanReadOnly({
  rpcUrl = DEFAULT_RPC_URL,
  networkPassphrase = Networks.TESTNET,
  contractId,
  method,
  scValArgs,
  timeoutMs = 15000,
  fetchImpl = globalThis.fetch,
}) {
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(
    new Account(READONLY_SIMULATION_PUBLIC_KEY, '0'),
    {
      fee: '100',
      networkPassphrase,
    }
  )
    .addOperation(contract.call(method, ...scValArgs))
    .setTimeout(60)
    .build();

  let res;
  try {
    res = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'simulateTransaction',
        params: { transaction: tx.toXDR() },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const error = new Error(
      `Soroban RPC unreachable at ${rpcUrl}: ${err instanceof Error ? err.message : String(err)}`
    );
    error.code = 'RPC_UNAVAILABLE';
    throw error;
  }

  if (!res.ok) {
    const error = new Error(`Soroban RPC returned HTTP ${res.status} on ${method}`);
    error.code = 'RPC_UNAVAILABLE';
    throw error;
  }

  const rawJsonRpc = await res.json();
  if (rawJsonRpc.error || rawJsonRpc.result?.error) {
    const detail = JSON.stringify(rawJsonRpc.error ?? rawJsonRpc.result?.error);
    const error = new Error(`Soroban simulation error on ${method}: ${detail}`);
    error.code = 'RPC_SIMULATION_ERROR';
    throw error;
  }

  const retvalXdrBase64 = rawJsonRpc.result?.results?.[0]?.xdr;
  if (!retvalXdrBase64) {
    const error = new Error(`Missing retval XDR in Soroban response for ${method}`);
    error.code = 'INVALID_CHAIN_RESPONSE';
    throw error;
  }

  const decoded = scValToNative(xdr.ScVal.fromXDR(retvalXdrBase64, 'base64'));
  return {
    method,
    contractId,
    latestLedger: Number(rawJsonRpc.result.latestLedger ?? 0),
    retvalXdrBase64,
    native: decoded === undefined ? null : decoded,
    rawJsonRpc,
  };
}

function toHexOrNull(val) {
  if (val == null) return null;
  if (typeof val === 'string') return val.toLowerCase();
  if (Buffer.isBuffer(val) || ArrayBuffer.isView(val)) {
    return Buffer.from(val).toString('hex');
  }
  return null;
}

export async function readSorobanCredentialState({
  rpcUrl = DEFAULT_RPC_URL,
  contractId,
  protocolVersion = 'v2.1',
  credentialIdHex,
  expectedDigestHex,
  timeoutMs = 15000,
  fetchImpl = globalThis.fetch,
}) {
  const idBytes = Buffer.from(credentialIdHex, 'hex');
  const isV21 = protocolVersion === 'v2.1';

  const baseCalls = [
    simulateSorobanReadOnly({
      rpcUrl,
      contractId,
      method: 'get_credential',
      scValArgs: [xdr.ScVal.scvBytes(idBytes)],
      timeoutMs,
      fetchImpl,
    }),
    simulateSorobanReadOnly({
      rpcUrl,
      contractId,
      method: 'get_v2_scope',
      scValArgs: [xdr.ScVal.scvBytes(idBytes)],
      timeoutMs,
      fetchImpl,
    }),
  ];

  if (expectedDigestHex) {
    baseCalls.push(
      simulateSorobanReadOnly({
        rpcUrl,
        contractId,
        method: 'verify_credential',
        scValArgs: [
          xdr.ScVal.scvBytes(idBytes),
          xdr.ScVal.scvBytes(Buffer.from(expectedDigestHex, 'hex')),
          nativeToScVal(2, { type: 'u32' }),
        ],
        timeoutMs,
        fetchImpl,
      })
    );
  }

  if (isV21) {
    baseCalls.push(
      simulateSorobanReadOnly({
        rpcUrl,
        contractId,
        method: 'get_successor',
        scValArgs: [xdr.ScVal.scvBytes(idBytes)],
        timeoutMs,
        fetchImpl,
      }),
      simulateSorobanReadOnly({
        rpcUrl,
        contractId,
        method: 'get_predecessor',
        scValArgs: [xdr.ScVal.scvBytes(idBytes)],
        timeoutMs,
        fetchImpl,
      })
    );
  }

  const results = await Promise.all(baseCalls);
  const credSim = results[0];
  const scopeSim = results[1];
  let idx = 2;
  const verifySim = expectedDigestHex ? results[idx++] : null;
  const succSim = isV21 ? results[idx++] : null;
  const predSim = isV21 ? results[idx++] : null;

  const rawRecord = credSim.native;
  if (!rawRecord) {
    return {
      exists: false,
      latestLedger: credSim.latestLedger,
      record: null,
      scopeIdHex: null,
      successorIdHex: null,
      predecessorIdHex: null,
      verifyCredentialActive: false,
    };
  }

  const record = {
    credentialIdHex: toHexOrNull(rawRecord.credential_id),
    tokenId: String(rawRecord.token_id),
    issuerIdHex: toHexOrNull(rawRecord.issuer_id),
    issuedBy: String(rawRecord.issued_by),
    subjectIdHex: toHexOrNull(rawRecord.subject_id),
    eventIdHex: toHexOrNull(rawRecord.event_id),
    credentialType: Number(rawRecord.credential_type),
    metadataHashHex: toHexOrNull(rawRecord.metadata_hash),
    hashSchema: Number(rawRecord.hash_schema),
    issuedLedger: Number(rawRecord.issued_ledger),
    revoked: Boolean(rawRecord.revoked),
    revokedLedger:
      rawRecord.revoked_ledger == null
        ? null
        : Number(rawRecord.revoked_ledger),
    revokedReasonHashHex: toHexOrNull(rawRecord.revoked_reason_hash),
  };

  return {
    exists: true,
    latestLedger: credSim.latestLedger,
    record,
    scopeIdHex: toHexOrNull(scopeSim.native),
    successorIdHex: succSim ? toHexOrNull(succSim.native) : null,
    predecessorIdHex: predSim ? toHexOrNull(predSim.native) : null,
    verifyCredentialActive: verifySim ? Boolean(verifySim.native) : null,
  };
}

function resolveSuccessorPublicIdCandidate(
  successorIdHex,
  descriptor,
  payloadBundle,
  explicitSuccessorPublicId = null
) {
  for (const candidate of [
    explicitSuccessorPublicId,
    descriptor.successorPublicId,
  ]) {
    if (!candidate) continue;
    const h = sha256Hex(
      Buffer.from(`culturago.credential.v2.id\0${candidate}`, 'utf8')
    );
    if (compareHex32(h, successorIdHex)) {
      return candidate;
    }
  }
  const bundleMap = payloadBundle?.credentials ?? payloadBundle ?? null;
  if (bundleMap && typeof bundleMap === 'object') {
    for (const candidateId of Object.keys(bundleMap)) {
      if (!candidateId.startsWith('cg2_')) continue;
      const h = sha256Hex(
        Buffer.from(`culturago.credential.v2.id\0${candidateId}`, 'utf8')
      );
      if (compareHex32(h, successorIdHex)) {
        return candidateId;
      }
    }
  }
  return null;
}

/**
 * End-to-end keyless verification of a single V2 or V2.1 credential (including
 * automatic follow of `get_successor` when replaced).
 */
export async function verifyCredentialIndependently(
  publicId,
  {
    baseUrl = DEFAULT_BASE_URL,
    rpcUrl = DEFAULT_RPC_URL,
    successorRpcUrl = null,
    successorPublicId = null,
    contractId = null,
    protocolVersion = null,
    payloadBundle = null,
    timeoutMs = 15000,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  const descriptor = await fetchPublicCredentialDescriptor(publicId, {
    baseUrl,
    payloadBundle,
    fetchImpl,
  });
  const derived = deriveFromCanonicalPayload(descriptor.canonicalPayload);

  const resolvedContractId =
    contractId ||
    descriptor.contractId ||
    (protocolVersion === 'v2'
      ? DEFAULT_V2_CONTRACT_ID
      : DEFAULT_V21_CONTRACT_ID);
  const resolvedProtocol =
    protocolVersion ||
    descriptor.protocolVersion ||
    (resolvedContractId === DEFAULT_V2_CONTRACT_ID ? 'v2' : 'v2.1');

  let chain;
  try {
    chain = await readSorobanCredentialState({
      rpcUrl,
      contractId: resolvedContractId,
      protocolVersion: resolvedProtocol,
      credentialIdHex: derived.credentialIdHex,
      expectedDigestHex: derived.recomputedDigest,
      timeoutMs,
      fetchImpl,
    });
  } catch (err) {
    return {
      publicId,
      protocolVersion: resolvedProtocol,
      contractId: resolvedContractId,
      rpcUrl,
      source: descriptor.source,
      lifecycleState: 'unavailable',
      integrityState: 'unverified',
      isCurrentlyValid: false,
      recomputedDigest: derived.recomputedDigest,
      onChainMetadataHash: null,
      digestMatches32Bytes: false,
      error: err instanceof Error ? err.message : String(err),
      successor: null,
      predecessorIdHex: null,
    };
  }

  if (!chain.exists || !chain.record) {
    return {
      publicId,
      protocolVersion: resolvedProtocol,
      contractId: resolvedContractId,
      rpcUrl,
      source: descriptor.source,
      lifecycleState: 'absent',
      integrityState: 'unverified',
      isCurrentlyValid: false,
      recomputedDigest: derived.recomputedDigest,
      onChainMetadataHash: null,
      digestMatches32Bytes: false,
      successor: null,
      predecessorIdHex: null,
    };
  }

  const digestMatches = compareHex32(
    derived.recomputedDigest,
    chain.record.metadataHashHex
  );
  const scopeMatches = Boolean(
    chain.scopeIdHex && compareHex32(derived.scopeIdHex, chain.scopeIdHex)
  );
  const issuerMatches = compareHex32(
    derived.issuerIdHex,
    chain.record.issuerIdHex
  );
  const subjectMatches = compareHex32(
    derived.subjectIdHex,
    chain.record.subjectIdHex
  );
  const eventMatches = compareHex32(
    derived.eventIdHex,
    chain.record.eventIdHex
  );
  const schemaMatches = chain.record.hashSchema === 2;
  const familyMatches = chain.record.credentialType === derived.familyCode;

  const integrityIntact =
    digestMatches &&
    scopeMatches &&
    issuerMatches &&
    subjectMatches &&
    eventMatches &&
    schemaMatches &&
    familyMatches;
  const integrityState = integrityIntact ? 'intact' : 'mismatch';

  let lifecycleState = 'active';
  if (chain.successorIdHex) {
    lifecycleState = 'replaced';
  } else if (chain.record.revoked) {
    lifecycleState = 'revoked';
  }

  let successorReport = null;
  if (chain.successorIdHex) {
    const succPublicId = resolveSuccessorPublicIdCandidate(
      chain.successorIdHex,
      descriptor,
      payloadBundle,
      successorPublicId
    );
    let succDescriptor = null;
    let succDerived = null;
    if (succPublicId) {
      try {
        succDescriptor = await fetchPublicCredentialDescriptor(succPublicId, {
          baseUrl,
          payloadBundle,
          fetchImpl,
        });
        succDerived = deriveFromCanonicalPayload(
          succDescriptor.canonicalPayload
        );
      } catch {
        succDescriptor = null;
        succDerived = null;
      }
    }

    const forwardLinkMatches = succDerived
      ? compareHex32(succDerived.credentialIdHex, chain.successorIdHex)
      : false;

    try {
      const succChain = await readSorobanCredentialState({
        rpcUrl: successorRpcUrl || rpcUrl,
        contractId: resolvedContractId,
        protocolVersion: 'v2.1',
        credentialIdHex: chain.successorIdHex,
        expectedDigestHex: succDerived?.recomputedDigest ?? null,
        timeoutMs,
        fetchImpl,
      });

      if (!succChain.exists || !succChain.record) {
        successorReport = {
          publicId: succPublicId,
          credentialIdHex: chain.successorIdHex,
          forwardLinkMatches,
          reverseLinkMatches: false,
          lifecycleState: 'absent',
          integrityState: 'unverified',
          recomputedDigest: succDerived?.recomputedDigest ?? null,
          onChainMetadataHash: null,
          digestMatches32Bytes: false,
        };
      } else {
        const reverseLinkMatches = Boolean(
          succChain.predecessorIdHex &&
            compareHex32(derived.credentialIdHex, succChain.predecessorIdHex)
        );
        const succDigestMatches = succDerived
          ? compareHex32(
              succDerived.recomputedDigest,
              succChain.record.metadataHashHex
            )
          : false;
        const succLifecycle = succChain.successorIdHex
          ? 'replaced'
          : succChain.record.revoked
            ? 'revoked'
            : 'active';

        successorReport = {
          publicId: succPublicId,
          credentialIdHex: chain.successorIdHex,
          forwardLinkMatches,
          reverseLinkMatches,
          lifecycleState: succLifecycle,
          integrityState: succDerived
            ? succDigestMatches
              ? 'intact'
              : 'mismatch'
            : 'unverified',
          issuedLedger: succChain.record.issuedLedger,
          revoked: succChain.record.revoked,
          revokedLedger: succChain.record.revokedLedger,
          revokedReasonHashHex: succChain.record.revokedReasonHashHex,
          recomputedDigest: succDerived?.recomputedDigest ?? null,
          onChainMetadataHash: succChain.record.metadataHashHex,
          digestMatches32Bytes: succDigestMatches,
          verifyCredentialActive: succChain.verifyCredentialActive,
        };
      }
    } catch (succErr) {
      successorReport = {
        publicId: succPublicId,
        credentialIdHex: chain.successorIdHex,
        forwardLinkMatches,
        reverseLinkMatches: false,
        lifecycleState: 'unavailable',
        integrityState: 'unverified',
        recomputedDigest: succDerived?.recomputedDigest ?? null,
        onChainMetadataHash: null,
        digestMatches32Bytes: false,
        error: succErr instanceof Error ? succErr.message : String(succErr),
      };
    }
  }

  return {
    publicId,
    protocolVersion: resolvedProtocol,
    contractId: resolvedContractId,
    rpcUrl,
    source: descriptor.source,
    latestLedger: chain.latestLedger,
    tokenId: chain.record.tokenId,
    issuedLedger: chain.record.issuedLedger,
    lifecycleState,
    integrityState,
    isCurrentlyValid:
      lifecycleState === 'active' && integrityState === 'intact',
    verifyCredentialActive: chain.verifyCredentialActive,
    credentialIdHex: derived.credentialIdHex,
    scopeIdHex: chain.scopeIdHex,
    recomputedDigest: derived.recomputedDigest,
    onChainMetadataHash: chain.record.metadataHashHex,
    digestMatches32Bytes: digestMatches,
    scopeMatches32Bytes: scopeMatches,
    revoked: chain.record.revoked,
    revokedLedger: chain.record.revokedLedger,
    revokedReasonHashHex: chain.record.revokedReasonHashHex,
    successorIdHex: chain.successorIdHex,
    predecessorIdHex: chain.predecessorIdHex,
    successor: successorReport,
  };
}

function formatHumanReport(report, heading = null) {
  const lines = [];
  if (heading) {
    lines.push(`=== ${heading} ===`);
  }
  lines.push(
    `Credencial:          ${report.publicId} (${report.protocolVersion.toUpperCase()})`
  );
  lines.push(`Contrato Soroban:    ${report.contractId}`);
  lines.push(`credential_id (32B): ${report.credentialIdHex ?? 'n/a'}`);
  lines.push(`Vigencia Stellar:    ${report.lifecycleState.toUpperCase()}`);
  lines.push(`Integridad Huella:   ${report.integrityState.toUpperCase()}`);
  lines.push(
    `Vigente actualmente: ${report.isCurrentlyValid ? 'SÍ (Activa + Huella íntegra)' : 'NO'}`
  );
  lines.push(`Digest recalculado:  ${report.recomputedDigest}`);
  lines.push(`Digest en Soroban:   ${report.onChainMetadataHash ?? 'N/D'}`);
  lines.push(
    `Coincidencia 32/32B: ${report.digestMatches32Bytes ? 'EXACTA (32/32 bytes)' : 'NO CONFIRMADA'}`
  );

  if (report.issuedLedger != null) {
    lines.push(
      `Emisión on-chain:    token_id=${report.tokenId} · ledger=${report.issuedLedger}`
    );
  }
  if (report.revoked) {
    lines.push(
      `Revocación on-chain: revoked=true · ledger=${report.revokedLedger} · reason_hash=${report.revokedReasonHashHex ?? 'none'}`
    );
  }
  if (report.predecessorIdHex) {
    lines.push(`get_predecessor:     ${report.predecessorIdHex}`);
  }
  if (report.error) {
    lines.push(
      `Aviso Stellar RPC:   No se pudo confirmar el estado en Stellar (${report.error})`
    );
  }

  if (report.successor) {
    const s = report.successor;
    lines.push(`--- Vínculo de reemplazo A1 -> B1 (lectura propia en Soroban) ---`);
    lines.push(
      `  Sucesora:            ${s.publicId ?? '(solo hash 32B)'} (${s.credentialIdHex})`
    );
    lines.push(
      `  Vínculo directo:     get_successor(original) == id(sucesora) -> ${s.forwardLinkMatches ? 'CONFIRMADO (32/32 B)' : 'SIN RESOLVER PUBLIC_ID'}`
    );
    lines.push(
      `  Vínculo inverso:     get_predecessor(sucesora) == id(original) -> ${s.reverseLinkMatches ? 'CONFIRMADO (32/32 B)' : 'PENDIENTE / NO CONFIRMADO'}`
    );
    lines.push(
      `  Estado de sucesora:  ${s.lifecycleState.toUpperCase()}${
        s.revokedLedger ? ` (revocada en ledger ${s.revokedLedger})` : s.issuedLedger ? ` (emitida en ledger ${s.issuedLedger})` : ''
      }`
    );
    lines.push(
      `  Integridad sucesora: ${s.integrityState.toUpperCase()} (${s.digestMatches32Bytes ? '32/32 bytes' : 'sin confirmar'})`
    );
    if (s.recomputedDigest) {
      lines.push(`  Digest sucesora:     ${s.recomputedDigest}`);
    }
    if (s.onChainMetadataHash) {
      lines.push(`  Soroban sucesora:    ${s.onChainMetadataHash}`);
    }
    if (s.error) {
      lines.push(
        `  Aviso RPC sucesora:  Reemplazo confirmado, pero estado actual de la sucesora pendiente de verificación (${s.error})`
      );
    }
  }
  return lines.join('\n');
}

function parseCliArgs(argv) {
  const opts = {
    publicId: null,
    successorPublicId: null,
    baseUrl: DEFAULT_BASE_URL,
    rpcUrl: DEFAULT_RPC_URL,
    successorRpcUrl: null,
    contractId: null,
    protocolVersion: null,
    payloadFile: null,
    suite: null,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--public-id' || arg === '--url') {
      opts.publicId = extractPublicIdFromArg(argv[++i]);
    } else if (arg === '--base-url') {
      opts.baseUrl = argv[++i];
    } else if (arg === '--rpc-url') {
      opts.rpcUrl = argv[++i];
    } else if (arg === '--successor-rpc-url') {
      opts.successorRpcUrl = argv[++i];
    } else if (arg === '--successor-public-id') {
      opts.successorPublicId = extractPublicIdFromArg(argv[++i]);
    } else if (arg === '--contract-id') {
      opts.contractId = argv[++i];
    } else if (arg === '--protocol') {
      opts.protocolVersion = argv[++i];
    } else if (arg === '--payload-file') {
      opts.payloadFile = argv[++i];
    } else if (arg === '--suite') {
      opts.suite = argv[++i];
    } else if (!arg.startsWith('-') && !opts.publicId) {
      opts.publicId = extractPublicIdFromArg(arg);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`CulturaGO · Verificador Independiente de solo lectura en Stellar Testnet (V2 y V2.1)

Uso:
  node scripts/verify-credential-stellar-cli.mjs <public_id_o_url_qr> [opciones]
  node scripts/verify-credential-stellar-cli.mjs --suite d3 [opciones]

Opciones:
  --public-id <cg2_...>         Identificador público V2 o V2.1 (o URL completa del QR)
  --suite d3                    Verifica los 3 estados V2.1 (A2, A1->B1, B1) + las 3 credenciales V2 de noviembre
  --payload-file <archivo.json> Archivo JSON local con canonicalPayload(s) para verificar sin depender de HTTP DEV
  --base-url <url>              URL pública para obtener canonicalPayload (default: ${DEFAULT_BASE_URL})
  --rpc-url <url>               Endpoint Soroban JSON-RPC (default: ${DEFAULT_RPC_URL})
  --successor-public-id <cg2_.> Public ID esperado de la sucesora (ej. para verificar vínculo directo A1 -> B1)
  --successor-rpc-url <url>     Endpoint RPC opcional para simular fallo parcial al leer solo la sucesora B1
  --contract-id <C...>          Forzar ID de contrato Soroban
  --protocol <v2|v2.1>          Forzar versión de protocolo de lectura
  --json                        Emitir resultado estructurado en JSON
  -h, --help                    Mostrar esta ayuda
`);
}

async function runCli(argv) {
  const opts = parseCliArgs(argv);
  if (opts.help || (!opts.publicId && !opts.suite)) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  let payloadBundle = null;
  if (opts.payloadFile) {
    const rawText = readFileSync(resolve(process.cwd(), opts.payloadFile), 'utf8');
    assertNoSecrets(rawText);
    payloadBundle = JSON.parse(rawText);
  }

  if (opts.suite === 'd3' || opts.suite === 'd4') {
    const activeSuite =
      opts.suite === 'd4' ? D4_REFERENCE_SUITE : D3_REFERENCE_SUITE;
    const results = [];
    let allExpectedMatched = true;

    for (const item of activeSuite) {
      const report = await verifyCredentialIndependently(item.publicId, {
        baseUrl: opts.baseUrl,
        rpcUrl: opts.rpcUrl,
        successorRpcUrl: opts.successorRpcUrl,
        successorPublicId: item.expectedSuccessorPublicId ?? null,
        contractId: opts.contractId || item.contractId,
        protocolVersion: opts.protocolVersion || item.protocolVersion,
        payloadBundle,
      });

      const matchesExpectation =
        report.lifecycleState === item.expectedLifecycle &&
        report.integrityState === item.expectedIntegrity &&
        (!item.expectedSuccessorLifecycle ||
          (report.successor?.publicId === item.expectedSuccessorPublicId &&
            report.successor?.forwardLinkMatches === true &&
            report.successor?.reverseLinkMatches === true &&
            report.successor?.lifecycleState ===
              item.expectedSuccessorLifecycle));

      if (!matchesExpectation) {
        allExpectedMatched = false;
      }

      results.push({
        label: item.label,
        matchesExpectation,
        report,
      });
    }

    if (opts.json) {
      const out = JSON.stringify(
        {
          suite: opts.suite,
          allExpectedMatched,
          results,
        },
        null,
        2
      );
      assertNoSecrets(out);
      console.log(out);
    } else {
      for (const item of results) {
        console.log(
          formatHumanReport(
            item.report,
            `${item.label} [${item.matchesExpectation ? 'OK' : 'FALLO'}]`
          )
        );
        console.log('');
      }
      console.log(
        `Resumen suite ${opts.suite.toUpperCase()}: ${results.filter((r) => r.matchesExpectation).length}/${results.length} verificaciones independientes concordantes.`
      );
    }

    process.exit(allExpectedMatched ? 0 : 2);
  }

  const report = await verifyCredentialIndependently(opts.publicId, {
    baseUrl: opts.baseUrl,
    rpcUrl: opts.rpcUrl,
    successorRpcUrl: opts.successorRpcUrl,
    successorPublicId: opts.successorPublicId,
    contractId: opts.contractId,
    protocolVersion: opts.protocolVersion,
    payloadBundle,
  });

  if (opts.json) {
    const out = JSON.stringify(report, null, 2);
    assertNoSecrets(out);
    console.log(out);
  } else {
    console.log(formatHumanReport(report));
  }

  if (
    report.lifecycleState === 'unavailable' ||
    report.lifecycleState === 'absent' ||
    report.integrityState === 'mismatch'
  ) {
    process.exit(2);
  }
}

const isDirectExecution =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runCli(process.argv.slice(2)).catch((err) => {
    console.error(
      `Error en verificación independiente: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
}
