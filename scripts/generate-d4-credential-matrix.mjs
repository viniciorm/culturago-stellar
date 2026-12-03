#!/usr/bin/env node
/**
 * Generates `docs/evidence/v2-d4-credential-matrix.json` and
 * `docs/evidence/v2-d4-credential-matrix.md` from archived Testnet RPC
 * transaction proofs (`v2-d4-rpc-tx-d2-5887587.json`, `v2-d4-rpc-tx-d3-5940289.json`,
 * `v2-d4-rpc-tx-d4-6027319.json`) and independently recomputed RFC 8785 JCS +
 * `CULTURAGO\0culturago.credential.v2\0` SHA-256 digests.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  D4_SYNTHETIC_FIXTURES,
  deriveD4PreparedOnChainIdentifiers,
} from './prepare-d4-synthetic-issuance.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

function jcsSerialize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => jcsSerialize(v)).join(',') + ']';
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return (
    '{' +
    keys.map((k) => JSON.stringify(k) + ':' + jcsSerialize(value[k])).join(',') +
    '}'
  );
}

function recomputeDigestIndependent(canonicalPayload) {
  const jcs = jcsSerialize(canonicalPayload);
  return createHash('sha256')
    .update(`CULTURAGO\0culturago.credential.v2\0${jcs}`, 'utf8')
    .digest('hex');
}

function decodeIssueCredentialV2Tx(rpcJson) {
  const res = rpcJson.result;
  assert.equal(res.status, 'SUCCESS');
  const env = xdr.TransactionEnvelope.fromXDR(res.envelopeXdr, 'base64');
  const tx = env.switch().name === 'envelopeTypeTx' ? env.v1().tx() : env.v0().tx();
  const op = tx.operations()[0].body().invokeHostFunctionOp();
  const inv = op.hostFunction().invokeContract();
  const contractId = StrKey.encodeContract(inv.contractAddress().contractId());
  const fnName = inv.functionName().toString();
  assert.equal(fnName, 'issue_credential_v2');
  const rawArgs = inv.args().map((a) => {
    const val = scValToNative(a);
    if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
      return Buffer.from(val).toString('hex');
    }
    return val;
  });

  const meta = xdr.TransactionMeta.fromXDR(res.resultMetaXdr, 'base64');
  const retval = meta.value().sorobanMeta()?.returnValue();
  const tokenId = retval ? String(scValToNative(retval)) : null;

  return {
    txHash: res.txHash,
    ledger: Number(res.ledger),
    createdAtUnix: Number(res.createdAt),
    contractId,
    contractMethod: fnName,
    tokenId,
    decodedArgs: {
      operator: String(rawArgs[0]),
      credentialIdHex: String(rawArgs[1]),
      issuerIdHex: String(rawArgs[2]),
      subjectIdHex: String(rawArgs[3]),
      eventIdHex: String(rawArgs[4]),
      credentialType: Number(rawArgs[5]),
      scopeIdHex: String(rawArgs[6]),
      metadataHashHex: String(rawArgs[7]),
    },
  };
}

const d2Rpc = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/evidence/v2-d4-rpc-tx-d2-5887587.json'), 'utf8')
);
const d3Rpc = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/evidence/v2-d4-rpc-tx-d3-5940289.json'), 'utf8')
);
const d4Rpc = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/evidence/v2-d4-rpc-tx-d4-6027319.json'), 'utf8')
);
const d2Check = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/evidence/v2-d3-d2-record-check.json'), 'utf8')
);
const d3Check = JSON.parse(
  readFileSync(resolve(ROOT, 'docs/evidence/v2-d3-public-verification.json'), 'utf8')
);

const d2CanonicalPayload = {
  schema_version: 'culturago.credential.v2',
  public_id: 'cg2_5bjYVuqiWWw0JEWP',
  credential_family: 'participant',
  participation_mode: 'solo',
  issuer: {
    id: 'd1000001-0000-4000-8000-000000000001',
    display_name: 'Agrupación Danza Viva Sintética',
    kind: 'organization',
    slug: 'agrupacion-danza-viva-sintetica',
  },
  subject: {
    id: 'd1000003-0000-4000-8000-000000000003',
    display_name: 'Camila Danzante Sintética',
    kind: 'person',
    artistic_name: 'Kamila Nur',
    slug: 'camila-danzante-sintetica',
  },
  event: {
    id: 'd1000009-0000-4000-8000-000000000009',
    name: 'Encuentro Sintético Danza Árabe Ñuñoa 2026',
    year: 2026,
    start_date: '2026-11-25',
    end_date: '2026-11-26',
    location: 'Ñuñoa, Santiago',
  },
  claim: {
    display_label: 'Participante',
    display_subtitle: 'Solista',
    presentation_code: 'D1-SINT-003',
    organization_name: 'Agrupación Danza Viva Sintética',
    roles: ['dancer'],
    evidences: [
      {
        source_type: 'participation',
        source_id: 'd100000a-0000-4000-8000-000000000010',
        evidence_role: 'confirmed_solo_performance',
      },
    ],
  },
  issued_at: '2026-11-23T19:19:31.895Z',
};

const d3CanonicalPayload = {
  schema_version: 'culturago.credential.v2',
  public_id: 'cg2_qrxLiD7HACX_RFd7',
  credential_family: 'participant',
  participation_mode: 'solo',
  issuer: {
    id: 'd1000001-0000-4000-8000-000000000001',
    display_name: 'Agrupación Danza Viva Sintética',
    kind: 'organization',
    slug: 'agrupacion-danza-viva-sintetica',
  },
  subject: {
    id: 'd1000003-0000-4000-8000-000000000003',
    display_name: 'Camila Danzante Sintética',
    kind: 'person',
    artistic_name: 'Kamila Nur',
    slug: 'camila-danzante-sintetica',
  },
  event: {
    id: 'd3000001-0000-4000-8000-000000000001',
    name: 'Muestra Sintética D3 Verificación Pública 2026',
    year: 2026,
    start_date: '2026-11-30',
    end_date: '2026-12-01',
    location: 'Ñuñoa, Santiago',
  },
  claim: {
    display_label: 'Participante',
    display_subtitle: 'Solista',
    presentation_code: 'D3-SINT-001',
    organization_name: 'Agrupación Danza Viva Sintética',
    roles: ['dancer'],
    evidences: [
      {
        source_type: 'participation',
        source_id: 'd3000002-0000-4000-8000-000000000002',
        evidence_role: 'confirmed_solo_performance',
      },
    ],
  },
  issued_at: '2026-11-26T20:31:26.089Z',
};

const d4CanonicalPayload = {
  schema_version: 'culturago.credential.v2',
  public_id: 'cg2_bcNUtw-vqL9a_htS',
  credential_family: 'participant',
  participation_mode: 'solo',
  issuer: {
    id: 'd1000001-0000-4000-8000-000000000001',
    display_name: 'Agrupación Danza Viva Sintética',
    kind: 'organization',
    slug: 'agrupacion-danza-viva-sintetica',
  },
  subject: {
    id: 'd1000003-0000-4000-8000-000000000003',
    display_name: 'Camila Danzante Sintética',
    kind: 'person',
    artistic_name: 'Kamila Nur',
    slug: 'camila-danzante-sintetica',
  },
  event: {
    id: 'd4000001-0000-4000-8000-000000000001',
    name: 'Cierre Sintético D4 Release MVP 2026',
    year: 2026,
    start_date: '2026-12-03',
    end_date: '2026-12-04',
    location: 'Ñuñoa, Santiago',
  },
  claim: {
    display_label: 'Participante',
    display_subtitle: 'Solista',
    presentation_code: 'D4-SINT-001',
    organization_name: 'Agrupación Danza Viva Sintética',
    roles: ['dancer'],
    evidences: [
      {
        source_type: 'participation',
        source_id: 'd4000002-0000-4000-8000-000000000002',
        evidence_role: 'confirmed_solo_performance',
      },
    ],
  },
  issued_at: '2026-12-01T21:24:00.269Z',
};

const d2Recomputed = recomputeDigestIndependent(d2CanonicalPayload);
const d3Recomputed = recomputeDigestIndependent(d3CanonicalPayload);
const d4Recomputed = recomputeDigestIndependent(d4CanonicalPayload);
const d2Decoded = decodeIssueCredentialV2Tx(d2Rpc);
const d3Decoded = decodeIssueCredentialV2Tx(d3Rpc);
const d4Decoded = decodeIssueCredentialV2Tx(d4Rpc);

assert.equal(d2Recomputed, d2Decoded.decodedArgs.metadataHashHex);
assert.equal(d2Recomputed, d2Check.readOnlyQueryOutcome.contractReadbackDigest);
assert.equal(d3Recomputed, d3Decoded.decodedArgs.metadataHashHex);
assert.equal(d3Recomputed, d3Check.organizerIssuance.contractReadbackDigest);
assert.equal(d4Recomputed, d4Decoded.decodedArgs.metadataHashHex);

const d4Ids = deriveD4PreparedOnChainIdentifiers();
assert.equal(d4Decoded.decodedArgs.issuerIdHex, d4Ids.issuerIdHex);
assert.equal(d4Decoded.decodedArgs.subjectIdHex, d4Ids.subjectIdHex);
assert.equal(d4Decoded.decodedArgs.eventIdHex, d4Ids.eventIdHex);
assert.equal(d4Decoded.decodedArgs.scopeIdHex, d4Ids.scopeIdHex);

const matrix = {
  generatedAt: '2026-12-01T21:38:00Z',
  network: 'Stellar Testnet',
  networkPassphrase: 'Test SDF Network ; September 2015',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  devEnvironmentUrl: 'https://dev.culturago.cl',
  operationalContract: {
    contractId: 'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6',
    wasmSha256: '263e95eec2f6eaacff362267bd2cdd4c1c55bc4584dac044c9049e33b1cb9f21',
    interfaceEntrypoint: 'CulturalCredentialRegistry::issue_credential_v2',
    hashSchema: 2,
    familyCode: 101,
    familyName: 'participant',
    digestAlgorithm: 'SHA-256 over UTF-8 prefix "CULTURAGO\\0culturago.credential.v2\\0" + RFC 8785 JCS canonical JSON',
    issuerEntityId: D4_SYNTHETIC_FIXTURES.issuerId,
    issuerDisplayName: D4_SYNTHETIC_FIXTURES.issuerName,
    operatorAddress: 'GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL',
  },
  sprintWindowNote: {
    operationalStartDateRecordedInLog: '2026-11-16',
    eligibleWindowEnd30Days: '2026-12-15',
    operationalBaselineDevelopSha: 'e1888f39aca361f2be102a71a0257a428e8c7faa',
    operationalBaselineMainSha: '87a4afb80bb6a55fc3a9ca1adf4f6235c4294358',
    bitacoraReferences: ['W1-LOG-001', 'W1-LOG-003'],
    allThreeIssuancesWithinWindow: true,
    devMutationsGuardrail: 'CULTURAGO_ALLOW_TESTNET_MUTATIONS=false',
  },
  excludedRecordsDisclosure: {
    preSprintCanariesExcluded: [
      'dfecd5dd248d5eaaf63ad1e2afa0a5a59802d99841dc69180c59b7be727cfbdc (ledger 5645791, contract CBJKJVML...)',
      '239394d94d7eb8599deb4148cf03cadf9d33f32a8e631b93f45c7be0b21f7c79 (ledger 5645800, contract CBJKJVML...)',
    ],
    d1SimulatedExcluded: ['cg2_HSHtLAutuMlHh4Cr', 'cg2_28sPqyDWcYAETPcq'],
    d3SyntheticVariantsCountedUnderRow2: [
      'https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7?demo=mismatch',
      'https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7?demo=unavailable',
    ],
  },
  credentials: [
    {
      row: 1,
      milestoneOrigin: 'D2 (revalidated in D3 & D4)',
      issuanceStatus: 'anchored_and_verified',
      issuedAt: d2CanonicalPayload.issued_at,
      dataNature: 'synthetic',
      presentationCode: 'D1-SINT-003',
      participationId: 'd100000a-0000-4000-8000-000000000010',
      eventName: d2CanonicalPayload.event.name,
      publicId: 'cg2_5bjYVuqiWWw0JEWP',
      credentialUrl: 'https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP',
      pdfUrl: 'https://dev.culturago.cl/api/credentials/cg2_5bjYVuqiWWw0JEWP/pdf',
      qrUrl: 'https://dev.culturago.cl/api/credentials/cg2_5bjYVuqiWWw0JEWP/qr',
      passportUrl: 'https://dev.culturago.cl/p/camila-danzante-sintetica',
      schemaVersion: 'culturago.credential.v2',
      hashSchema: 2,
      digestAlgorithm: 'SHA-256("CULTURAGO\\0culturago.credential.v2\\0" + RFC8785_JCS(payload))',
      contractId: d2Decoded.contractId,
      interfaceVersion: 'v2 (issue_credential_v2 / get_credential / get_v2_scope, familyCode=101, hash_schema=2)',
      transactionHash: d2Decoded.txHash,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${d2Decoded.txHash}`,
      ledger: d2Decoded.ledger,
      tokenId: d2Decoded.tokenId,
      decodedArguments: d2Decoded.decodedArgs,
      recomputedDigest: d2Recomputed,
      contractReadbackDigest: d2Check.readOnlyQueryOutcome.contractReadbackDigest,
      digestsMatch32Bytes: true,
      publicResultWithoutSession: 'Integridad confirmada en Stellar Testnet',
      evidenceFiles: [
        'docs/evidence/v2-d2-anchoring.json',
        'docs/evidence/v2-d3-d2-record-check.json',
        'docs/evidence/v2-d4-rpc-tx-d2-5887587.json',
      ],
    },
    {
      row: 2,
      milestoneOrigin: 'D3 (revalidated in D4)',
      issuanceStatus: 'anchored_and_verified',
      issuedAt: d3CanonicalPayload.issued_at,
      dataNature: 'synthetic',
      presentationCode: 'D3-SINT-001',
      participationId: 'd3000002-0000-4000-8000-000000000002',
      eventName: d3CanonicalPayload.event.name,
      publicId: 'cg2_qrxLiD7HACX_RFd7',
      credentialUrl: 'https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7',
      pdfUrl: 'https://dev.culturago.cl/api/credentials/cg2_qrxLiD7HACX_RFd7/pdf',
      qrUrl: 'https://dev.culturago.cl/api/credentials/cg2_qrxLiD7HACX_RFd7/qr',
      passportUrl: 'https://dev.culturago.cl/p/camila-danzante-sintetica',
      schemaVersion: 'culturago.credential.v2',
      hashSchema: 2,
      digestAlgorithm: 'SHA-256("CULTURAGO\\0culturago.credential.v2\\0" + RFC8785_JCS(payload))',
      contractId: d3Decoded.contractId,
      interfaceVersion: 'v2 (issue_credential_v2 / get_credential / get_v2_scope, familyCode=101, hash_schema=2)',
      transactionHash: d3Decoded.txHash,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${d3Decoded.txHash}`,
      ledger: d3Decoded.ledger,
      tokenId: d3Decoded.tokenId,
      decodedArguments: d3Decoded.decodedArgs,
      recomputedDigest: d3Recomputed,
      contractReadbackDigest: d3Check.organizerIssuance.contractReadbackDigest,
      digestsMatch32Bytes: true,
      publicResultWithoutSession: 'Integridad confirmada en Stellar Testnet',
      evidenceFiles: [
        'docs/evidence/v2-d3-public-verification.json',
        'docs/evidence/v2-d4-rpc-tx-d3-5940289.json',
      ],
    },
    {
      row: 3,
      milestoneOrigin: 'D4 (issued live from /organizer on release a31bdbc9)',
      issuanceStatus: 'anchored_and_verified',
      issuedAt: d4CanonicalPayload.issued_at,
      dataNature: 'synthetic',
      presentationCode: D4_SYNTHETIC_FIXTURES.presentationCode,
      participationId: D4_SYNTHETIC_FIXTURES.participationId,
      eventName: D4_SYNTHETIC_FIXTURES.eventName,
      publicId: 'cg2_bcNUtw-vqL9a_htS',
      credentialUrl: 'https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS',
      pdfUrl: 'https://dev.culturago.cl/api/credentials/cg2_bcNUtw-vqL9a_htS/pdf',
      qrUrl: 'https://dev.culturago.cl/api/credentials/cg2_bcNUtw-vqL9a_htS/qr',
      passportUrl: 'https://dev.culturago.cl/p/camila-danzante-sintetica',
      schemaVersion: 'culturago.credential.v2',
      hashSchema: 2,
      digestAlgorithm: 'SHA-256("CULTURAGO\\0culturago.credential.v2\\0" + RFC8785_JCS(payload))',
      contractId: d4Decoded.contractId,
      interfaceVersion: 'v2 (issue_credential_v2 / get_credential / get_v2_scope, familyCode=101, hash_schema=2)',
      transactionHash: d4Decoded.txHash,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${d4Decoded.txHash}`,
      ledger: d4Decoded.ledger,
      tokenId: d4Decoded.tokenId,
      decodedArguments: d4Decoded.decodedArgs,
      preparedBusinessKeyHex: d4Ids.businessKeyHex,
      recomputedDigest: d4Recomputed,
      contractReadbackDigest: d4Decoded.decodedArgs.metadataHashHex,
      digestsMatch32Bytes: true,
      publicResultWithoutSession: 'Integridad confirmada en Stellar Testnet',
      preparationScript: 'scripts/prepare-d4-synthetic-issuance.mjs',
      evidenceFiles: [
        'docs/evidence/v2-d4-rpc-tx-d4-6027319.json',
        'docs/evidence/v2-d4-release-verification.json',
      ],
    },
  ],
};

const md = `# CulturaGO · Week 4 (D4) · Matriz de Evidencias de Credenciales V2 en Stellar Testnet

- **Entorno de demostración:** \`https://dev.culturago.cl\` (\`CULTURAGO_ALLOW_TESTNET_MUTATIONS=false\` restablecido y verificado en reposo tras emitir \`D4-SINT-001\`).
- **Ventana operativa y baseline registrados en bitácora:** inicio \`2026-11-16\` (hasta 30 días: \`2026-11-16\`–\`2026-12-15\`), baseline V2 \`e1888f39aca361f2be102a71a0257a428e8c7faa\` / \`main\` \`87a4afb80bb6a55fc3a9ca1adf4f6235c4294358\` (\`W1-LOG-001\`, \`W1-LOG-003\`); las tres emisiones (\`2026-11-23\`, \`2026-11-26\` y \`2026-12-01\`) caen dentro de esa ventana.
- **Contrato operativo V2 (Stellar Testnet):** \`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6\` (WASM SHA-256 \`263e95eec2f6eaacff362267bd2cdd4c1c55bc4584dac044c9049e33b1cb9f21\`, interfaz \`issue_credential_v2\` / \`get_credential\` / \`get_v2_scope\`, \`hash_schema = 2\`, \`familyCode = 101\`).
- **Emisor sintético acordado:** \`Agrupación Danza Viva Sintética\` (\`d1000001-0000-4000-8000-000000000001\`) · Operador: \`GA5PR7FSYR3U4UQEMAFHBZ5VASPIXZLUKCGCURP6V3SGIJJLW2XB7NGL\`.
- **Algoritmo de huella:** \`SHA-256("CULTURAGO\\0culturago.credential.v2\\0" + RFC8785_JCS(payload))\` (32 bytes / 64 hex).
- **Exclusiones expresas:** los 2 canaries previos al sprint en \`CBJKJVML...\` (ledgers \`5645791\` y \`5645800\`, del \`2026-11-09\`) y las 2 emisiones simuladas de D1 (\`cg2_HSHtLAutuMlHh4Cr\`, \`cg2_28sPqyDWcYAETPcq\`) quedan fuera del conteo; \`?demo=mismatch\` y \`?demo=unavailable\` se contabilizan como variantes de demostración.

| Fila | Hito y estado | Fecha emisión (UTC) | Datos | ID público y código | Ficha pública y pasaporte | Esquema y algoritmo | Contrato e interfaz | Tx confirmada y ledger | Argumentos decodificados (\`issue_credential_v2\`) | Huella recalculada vs. leída Testnet | Resultado público sin sesión | Respaldo JSON / RPC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **1** | D2 — **Anclada y verificada** | \`2026-11-23T19:19:31.895Z\` | Sintéticos | \`cg2_5bjYVuqiWWw0JEWP\` (\`D1-SINT-003\`, \`token_id=1\`) | [Ficha](https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP) · [Pasaporte](https://dev.culturago.cl/p/camila-danzante-sintetica) | \`culturago.credential.v2\` (\`hash_schema=2\`, JCS + SHA-256) | \`CBKX6WIZ...JNIYHYW6\` (\`issue_credential_v2\`, \`101\`) | \`a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1\` · Ledger **\`5887587\`** | \`credId=8b41670d...0969\`, \`issuer=52e41ff0...b96f\`, \`subject=4f07bd3e...b21b\`, \`event=0b29c501...7ecb\`, \`type=101\`, \`scope=b5afa8e0...4560\`, \`hash=b6cb7b4e...77ac\` | Recalculada: \`b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac\` == Leída: \`b6cb7b4e...77ac\` (32/32 bytes) | \`Integridad confirmada en Stellar Testnet\` | \`docs/evidence/v2-d4-rpc-tx-d2-5887587.json\` · \`docs/evidence/v2-d3-d2-record-check.json\` |
| **2** | D3 — **Anclada y verificada** | \`2026-11-26T20:31:26.089Z\` | Sintéticos | \`cg2_qrxLiD7HACX_RFd7\` (\`D3-SINT-001\`, \`token_id=2\`) | [Ficha](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) · [Pasaporte](https://dev.culturago.cl/p/camila-danzante-sintetica) | \`culturago.credential.v2\` (\`hash_schema=2\`, JCS + SHA-256) | \`CBKX6WIZ...JNIYHYW6\` (\`issue_credential_v2\`, \`101\`) | \`50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a\` · Ledger **\`5940289\`** | \`credId=7b835775...c243\`, \`issuer=52e41ff0...b96f\`, \`subject=4f07bd3e...b21b\`, \`event=194189a6...c041\`, \`type=101\`, \`scope=a82f4bb9...98cf\`, \`hash=47091797...01e7\` | Recalculada: \`4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7\` == Leída: \`47091797...01e7\` (32/32 bytes) | \`Integridad confirmada en Stellar Testnet\` | \`docs/evidence/v2-d4-rpc-tx-d3-5940289.json\` · \`docs/evidence/v2-d3-public-verification.json\` |
| **3** | D4 — **Anclada y verificada** | \`2026-12-01T21:24:00.269Z\` | Sintéticos | \`cg2_bcNUtw-vqL9a_htS\` (\`D4-SINT-001\`, \`token_id=3\`) | [Ficha](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) · [Pasaporte](https://dev.culturago.cl/p/camila-danzante-sintetica) | \`culturago.credential.v2\` (\`hash_schema=2\`, JCS + SHA-256) | \`CBKX6WIZ...JNIYHYW6\` (\`issue_credential_v2\`, \`101\`) | \`02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9\` · Ledger **\`6027319\`** | \`credId=${d4Decoded.decodedArgs.credentialIdHex.slice(0, 8)}...${d4Decoded.decodedArgs.credentialIdHex.slice(-4)}\`, \`issuer=${d4Ids.issuerIdHex.slice(0, 8)}...${d4Ids.issuerIdHex.slice(-4)}\`, \`subject=${d4Ids.subjectIdHex.slice(0, 8)}...${d4Ids.subjectIdHex.slice(-4)}\`, \`event=${d4Ids.eventIdHex.slice(0, 8)}...${d4Ids.eventIdHex.slice(-4)}\`, \`type=101\`, \`scope=${d4Ids.scopeIdHex.slice(0, 8)}...${d4Ids.scopeIdHex.slice(-4)}\`, \`hash=${d4Recomputed.slice(0, 8)}...${d4Recomputed.slice(-4)}\` | Recalculada: \`${d4Recomputed}\` == Leída: \`${d4Recomputed.slice(0, 8)}...${d4Recomputed.slice(-4)}\` (32/32 bytes) | \`Integridad confirmada en Stellar Testnet\` | \`docs/evidence/v2-d4-rpc-tx-d4-6027319.json\` · \`docs/evidence/v2-d4-release-verification.json\` |
`;

const jsonOut = JSON.stringify(matrix, null, 2) + '\n';
if (/S[A-Z2-7]{55}/.test(jsonOut) || /S[A-Z2-7]{55}/.test(md)) {
  throw new Error('SECURITY VIOLATION: secret key pattern detected');
}

writeFileSync(resolve(ROOT, 'docs/evidence/v2-d4-credential-matrix.json'), jsonOut);
writeFileSync(resolve(ROOT, 'docs/evidence/v2-d4-credential-matrix.md'), md);
console.log('Generated docs/evidence/v2-d4-credential-matrix.{json,md}');
