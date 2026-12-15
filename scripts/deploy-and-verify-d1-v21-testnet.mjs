#!/usr/bin/env node
/**
 * Instawards December 2026 · Week 1 (D1)
 * Deploys an isolated V2.1 `CulturalCredentialRegistry` instance on Stellar Testnet,
 * links the authorized demo operator to the demo issuer, executes synthetic credential A
 * issuance followed by single-transaction atomic replacement A -> B, performs keyless
 * RPC readback of both records and bidirectional links, and verifies post-deployment
 * compatibility of all three November V2 QR credentials without session.
 *
 * Dry-run by default. To execute on Stellar Testnet:
 *   CULTURAGO_ALLOW_TESTNET_MUTATIONS=true node scripts/deploy-and-verify-d1-v21-testnet.mjs --execute
 *
 * Security invariants:
 *   - Uses authorized project secrets from `.env.local` / process.env only.
 *   - Never prints, logs, or persists Stellar secret seeds (`S...`).
 *   - Never mutates or overwrites the November V2 contract (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { chromium } from '@playwright/test';
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const ENV_LOCAL_PATH = resolve(ROOT, '.env.local');
const WASM_PATH = resolve(
  ROOT,
  'contracts/target/wasm32v1-none/release/cultural_credential_registry.wasm'
);
const EXPECTED_V21_WASM_SHA256 =
  '8ea974d87c0b47eb153f48a1b1473fcbf256942195b288448f1a66ee3346420d';
const NOVEMBER_V2_CONTRACT_ID =
  'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6';
const DEV_BASE_URL = process.env.D1_DEV_BASE_URL || 'https://dev.culturago.cl';

const EVIDENCE_DIR = resolve(ROOT, 'docs/evidence/2026-12');
const SCREENSHOT_DIR =
  process.env.D1_SCREENSHOT_DIR ||
  resolve(tmpdir(), 'culturago-dec26-d1-screenshots');

const NOVEMBER_V2_CREDENTIALS = [
  {
    milestone: 'D2',
    publicId: 'cg2_5bjYVuqiWWw0JEWP',
    presentationCode: 'D1-SINT-003',
    tokenId: '1',
    txHash: 'a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1',
    ledger: 5887587,
    expectedDigest:
      'b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac',
  },
  {
    milestone: 'D3',
    publicId: 'cg2_qrxLiD7HACX_RFd7',
    presentationCode: 'D3-SINT-001',
    tokenId: '2',
    txHash: '50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a',
    ledger: 5940289,
    expectedDigest:
      '4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7',
  },
  {
    milestone: 'D4',
    publicId: 'cg2_bcNUtw-vqL9a_htS',
    presentationCode: 'D4-SINT-001',
    tokenId: '3',
    txHash: '02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9',
    ledger: 6027319,
    expectedDigest:
      '32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523',
  },
];

const SYNTHETIC_D1_FIXTURE = {
  issuerEntityId: 'd1000001-0000-4000-8000-000000000001',
  issuerSlug: 'agrupacion-danza-viva-sintetica',
  issuerDisplayName: 'Agrupación Danza Viva Sintética',
  subjectEntityId: 'd1000003-0000-4000-8000-000000000003',
  subjectSlug: 'camila-danzante-sintetica',
  subjectDisplayName: 'Camila Danzante Sintética',
  subjectArtisticName: 'Kamila Nur',
  eventEntityId: 'd1261201-0000-4000-8000-000000000001',
  eventName: 'Muestra Sintética Reemplazo V2.1 Diciembre 2026',
  eventYear: 2026,
  eventLocation: 'Santiago, Chile (Sintético Testnet)',
  participationId: 'd1261202-0000-4000-8000-000000000002',
  presentationCode: 'DEC26-D1-SINT-001',
  publicIdA: 'cg2_dec26d1sintA0001',
  publicIdB: 'cg2_dec26d1sintB0002',
};

function assertNoSecretsInString(str) {
  if (/S[A-Z2-7]{55}/.test(str)) {
    throw new Error(
      'SECURITY VIOLATION: Refusing to output or persist a Stellar secret seed'
    );
  }
}

function loadDotEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const raw = readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function compileDomainHelpers() {
  const compiled = join(tmpdir(), 'culturago-dec26-d1-domain');
  for (const file of [
    'src/domain/errors.ts',
    'src/infrastructure/hashing/canonicalize.ts',
    'src/domain/credentials/v2.ts',
  ]) {
    const target = join(compiled, file.replace(/\.ts$/, '.js'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(
      target,
      ts.transpileModule(readFileSync(join(ROOT, file), 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText
    );
  }
  const require = createRequire(import.meta.url);
  return require(join(compiled, 'src/domain/credentials/v2.js'));
}

function sha256(bufOrStr) {
  return createHash('sha256').update(bufOrStr).digest();
}

function getGitHeadSha() {
  return execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
}

async function friendbotFund(address) {
  const url = `https://friendbot.stellar.org/?addr=${encodeURIComponent(address)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  const text = await res.text();
  const alreadyFunded =
    text.includes('already exists') ||
    text.includes('already funded to starting balance') ||
    text.includes('createAccountAlreadyExist');
  if (!res.ok && !alreadyFunded) {
    throw new Error(`Friendbot error (${res.status}) for ${address}`);
  }
  return { funded: true, alreadyFunded: !res.ok && alreadyFunded };
}

async function inspectOnChainAccount(server, address) {
  if (!address) return null;
  try {
    const acct = await server.getAccount(address);
    let balanceXlm = null;
    try {
      const hRes = await fetch(
        `https://horizon-testnet.stellar.org/accounts/${encodeURIComponent(address)}`,
        { signal: AbortSignal.timeout(15000) }
      );
      if (hRes.ok) {
        const hJson = await hRes.json();
        const native = (hJson.balances || []).find(
          (b) => b.asset_type === 'native'
        );
        balanceXlm = native ? native.balance : null;
      }
    } catch {
      // Informational balance check only.
    }
    return {
      address,
      existsOnChain: true,
      funded: true,
      sequence: acct.sequenceNumber(),
      balanceXlm,
    };
  } catch {
    return {
      address,
      existsOnChain: false,
      funded: false,
      sequence: null,
      balanceXlm: null,
    };
  }
}

async function fetchRawRpc(rpcUrl, method, params) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
    signal: AbortSignal.timeout(30000),
  });
  assert(res.ok, `RPC HTTP ${res.status} on ${method}`);
  return await res.json();
}

async function simulateReadOnlyKeyless(rpcUrl, contractId, method, scValArgs) {
  const readonlyPubKey = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 0));
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(new Account(readonlyPubKey, '0'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...scValArgs))
    .setTimeout(60)
    .build();

  const rawJsonRpc = await fetchRawRpc(rpcUrl, 'simulateTransaction', {
    transaction: tx.toXDR(),
  });
  assert(
    !rawJsonRpc.error && !rawJsonRpc.result?.error,
    `simulateTransaction(${method}) failed: ${JSON.stringify(
      rawJsonRpc.error ?? rawJsonRpc.result?.error
    )}`
  );
  const retvalXdrBase64 = rawJsonRpc.result?.results?.[0]?.xdr;
  assert(retvalXdrBase64, `Missing retval XDR for ${method}`);
  const scVal = xdr.ScVal.fromXDR(retvalXdrBase64, 'base64');
  return {
    method,
    contractId,
    latestLedger: Number(rawJsonRpc.result.latestLedger),
    retvalXdrBase64,
    native: scValToNative(scVal),
    rawJsonRpc,
  };
}

function normalizeCredentialRecord(record) {
  if (!record) return null;
  return {
    credentialIdHex: Buffer.from(record.credential_id).toString('hex'),
    tokenId: String(record.token_id),
    issuerIdHex: Buffer.from(record.issuer_id).toString('hex'),
    issuedBy: String(record.issued_by),
    subjectIdHex: Buffer.from(record.subject_id).toString('hex'),
    eventIdHex: Buffer.from(record.event_id).toString('hex'),
    credentialType: Number(record.credential_type),
    metadataHashHex: Buffer.from(record.metadata_hash).toString('hex'),
    hashSchema: Number(record.hash_schema),
    issuedLedger: Number(record.issued_ledger),
    revoked: Boolean(record.revoked),
    revokedLedger:
      record.revoked_ledger == null ? null : Number(record.revoked_ledger),
    revokedReasonHashHex:
      record.revoked_reason_hash == null
        ? null
        : Buffer.from(record.revoked_reason_hash).toString('hex'),
  };
}

function normalizeOptionalBytes32(val) {
  if (val == null) return null;
  return Buffer.from(val).toString('hex');
}

async function launchChromium() {
  try {
    return await chromium.launch({ headless: true, channel: 'chrome' });
  } catch {
    try {
      return await chromium.launch({ headless: true, channel: 'msedge' });
    } catch {
      return await chromium.launch({ headless: true });
    }
  }
}

async function verifyNovemberCredentialsWithoutSession(rpcUrl) {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const browser = await launchChromium();
  const checks = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 960 },
    });
    const page = await context.newPage();

    const meRes = await page.request.get(`${DEV_BASE_URL}/api/auth/me`, {
      timeout: 30000,
    });
    const meAuthenticated =
      meRes.status() === 200 ? Boolean((await meRes.json()).authenticated) : false;
    assert.equal(
      meAuthenticated,
      false,
      'Browser context for November regression must have zero active session'
    );
    assert.equal((await context.cookies()).length, 0);

    for (let idx = 0; idx < NOVEMBER_V2_CREDENTIALS.length; idx++) {
      const item = NOVEMBER_V2_CREDENTIALS[idx];
      const url = `${DEV_BASE_URL}/credentials/${item.publicId}`;
      const credentialIdBytes = sha256(
        `culturago.credential.v2.id\0${item.publicId}`
      );

      // 1. Direct keyless RPC readback on original V2 contract
      const onChainCred = await simulateReadOnlyKeyless(
        rpcUrl,
        NOVEMBER_V2_CONTRACT_ID,
        'get_credential',
        [xdr.ScVal.scvBytes(credentialIdBytes)]
      );
      const onChainScope = await simulateReadOnlyKeyless(
        rpcUrl,
        NOVEMBER_V2_CONTRACT_ID,
        'get_v2_scope',
        [xdr.ScVal.scvBytes(credentialIdBytes)]
      );
      const onChainVerify = await simulateReadOnlyKeyless(
        rpcUrl,
        NOVEMBER_V2_CONTRACT_ID,
        'verify_credential',
        [
          xdr.ScVal.scvBytes(credentialIdBytes),
          xdr.ScVal.scvBytes(Buffer.from(item.expectedDigest, 'hex')),
          nativeToScVal(2, { type: 'u32' }),
        ]
      );
      const normalized = normalizeCredentialRecord(onChainCred.native);
      assert(normalized, `Missing V2 record for ${item.publicId}`);
      assert.equal(normalized.metadataHashHex, item.expectedDigest);
      assert.equal(normalized.issuedLedger, item.ledger);
      assert.equal(normalized.revoked, false);
      assert.equal(onChainVerify.native, true);

      // 2. Public DEV page verification without session (with 1 retry on transient network timeout)
      let response = null;
      let attempts = 0;
      while (attempts < 2) {
        attempts += 1;
        try {
          response = await page.goto(url, {
            waitUntil: 'networkidle',
            timeout: 45000,
          });
          if (response && response.status() === 200) break;
        } catch (err) {
          if (attempts >= 2) throw err;
        }
      }
      assert(
        response && response.status() === 200,
        `Expected HTTP 200 for ${url}, got ${response?.status()}`
      );
      assert.equal((await context.cookies()).length, 0);

      const visibleStatus = (
        await page.getByTestId('public-verification-status').textContent()
      )?.trim();
      assert.equal(
        visibleStatus,
        'Integridad confirmada en Stellar Testnet',
        `Unexpected visible status on ${url}: ${visibleStatus}`
      );

      const detailsEl = page.locator('details').first();
      if (!(await detailsEl.evaluate((el) => el.hasAttribute('open')))) {
        await detailsEl.locator('summary').click();
        await page.evaluate(() => window.scrollTo(0, 0));
      }

      const recomputedDigest = (
        await page.getByTestId('recomputed-digest').textContent()
      )?.trim();
      const contractReadbackDigest = (
        await page.getByTestId('contract-readback-digest').textContent()
      )?.trim();
      const bodyText = (await page.locator('body').textContent()) ?? '';
      const referencesOriginalV2Contract = bodyText.includes(
        NOVEMBER_V2_CONTRACT_ID
      );

      assert.equal(recomputedDigest, item.expectedDigest);
      assert.equal(contractReadbackDigest, item.expectedDigest);
      assert.equal(
        referencesOriginalV2Contract,
        true,
        `Expected ${url} technical details to reference original V2 contract ${NOVEMBER_V2_CONTRACT_ID}`
      );

      const screenshotName = `november-v2-regression-0${idx + 1}-${item.milestone.toLowerCase()}-${item.publicId}.png`;
      const screenshotPath = resolve(SCREENSHOT_DIR, screenshotName);
      await page.screenshot({ path: screenshotPath, fullPage: true });

      checks.push({
        milestone: item.milestone,
        publicId: item.publicId,
        presentationCode: item.presentationCode,
        url,
        httpStatus: response.status(),
        attempts,
        sessionAuthenticated: false,
        cookieCount: 0,
        visibleStatusLabel: visibleStatus,
        contractVerifiedAgainst: NOVEMBER_V2_CONTRACT_ID,
        referencesOriginalV2ContractInUi: referencesOriginalV2Contract,
        recomputedDigest,
        uiContractReadbackDigest: contractReadbackDigest,
        directRpcReadback: {
          latestLedger: onChainCred.latestLedger,
          tokenId: normalized.tokenId,
          issuedLedger: normalized.issuedLedger,
          metadataHashHex: normalized.metadataHashHex,
          scopeIdHex: normalizeOptionalBytes32(onChainScope.native),
          hashSchema: normalized.hashSchema,
          credentialType: normalized.credentialType,
          revoked: normalized.revoked,
          verifyCredentialResult: Boolean(onChainVerify.native),
        },
        digestsMatch32Bytes: recomputedDigest === contractReadbackDigest,
        screenshotFile: screenshotName,
        screenshotLocalPath: screenshotPath,
      });
    }

    await context.close();
  } finally {
    await browser.close();
  }

  return checks;
}

loadDotEnvFile(ENV_LOCAL_PATH);

const RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL?.trim() ||
  'https://soroban-testnet.stellar.org';
const EXECUTE = process.argv.includes('--execute');

const wasm = readFileSync(WASM_PATH);
const wasmSha256 = sha256(wasm).toString('hex');
assert.equal(
  wasmSha256,
  EXPECTED_V21_WASM_SHA256,
  `Local WASM SHA-256 (${wasmSha256}) does not match expected V2.1 hash (${EXPECTED_V21_WASM_SHA256})`
);

const adminAddr = process.env.STELLAR_TESTNET_ADMIN_ADDRESS?.trim() || null;
const adminSec = process.env.STELLAR_TESTNET_ADMIN_SECRET?.trim() || null;
const opAddr = (
  process.env.STELLAR_TESTNET_OPERATOR_ADDRESS ??
  process.env.STELLAR_TESTNET_ISSUER_OPERATOR_ADDRESS
)?.trim() || null;
const opSec = (
  process.env.STELLAR_TESTNET_OPERATOR_SECRET ??
  process.env.STELLAR_TESTNET_FIXTURE_SECRET
)?.trim() || null;
const configuredNovemberV2ContractId =
  process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID?.trim() || null;

const missing = [];
if (!adminAddr) missing.push('STELLAR_TESTNET_ADMIN_ADDRESS');
if (!adminSec) missing.push('STELLAR_TESTNET_ADMIN_SECRET');
if (!opAddr) missing.push('STELLAR_TESTNET_OPERATOR_ADDRESS');
if (!opSec) missing.push('STELLAR_TESTNET_OPERATOR_SECRET');
if (adminAddr && adminSec) {
  const derived = Keypair.fromSecret(adminSec).publicKey();
  if (derived !== adminAddr) {
    missing.push('STELLAR_TESTNET_ADMIN_SECRET does not match STELLAR_TESTNET_ADMIN_ADDRESS');
  }
}
if (opAddr && opSec) {
  const derived = Keypair.fromSecret(opSec).publicKey();
  if (derived !== opAddr) {
    missing.push('STELLAR_TESTNET_OPERATOR_SECRET does not match STELLAR_TESTNET_OPERATOR_ADDRESS');
  }
}
if (adminAddr && opAddr && adminAddr === opAddr) {
  missing.push('Admin and operator accounts must be distinct');
}

const server = new rpc.Server(RPC_URL, { timeoutInSeconds: 30 });
let [adminInfo, operatorInfo] = await Promise.all([
  inspectOnChainAccount(server, adminAddr),
  inspectOnChainAccount(server, opAddr),
]);

if (!EXECUTE) {
  const preflight = {
    mode: 'DRY_RUN',
    gitHeadSha: getGitHeadSha(),
    rpcUrl: RPC_URL,
    wasmBytes: wasm.length,
    wasmSha256,
    expectedV21WasmSha256: EXPECTED_V21_WASM_SHA256,
    novemberV2ContractIdPreserved: NOVEMBER_V2_CONTRACT_ID,
    configuredEnvV2ContractId: configuredNovemberV2ContractId,
    allowMutationsFlag: process.env.CULTURAGO_ALLOW_TESTNET_MUTATIONS === 'true',
    secretsPresentAndValid: missing.length === 0,
    missingSecretRequirements: missing,
    adminAccount: adminInfo,
    operatorAccount: operatorInfo,
  };
  const report = JSON.stringify(preflight, null, 2);
  assertNoSecretsInString(report);
  console.log(report);
  process.exit(0);
}

assert.equal(
  process.env.CULTURAGO_ALLOW_TESTNET_MUTATIONS,
  'true',
  'CULTURAGO_ALLOW_TESTNET_MUTATIONS=true is required for --execute'
);
assert.equal(
  missing.length,
  0,
  `Missing required Testnet signer configuration: ${missing.join(', ')}`
);

if (!adminInfo?.funded) {
  console.log(`Funding admin account ${adminAddr} on Testnet via Friendbot...`);
  await friendbotFund(adminAddr);
  adminInfo = await inspectOnChainAccount(server, adminAddr);
}
if (!operatorInfo?.funded) {
  console.log(`Funding operator account ${opAddr} on Testnet via Friendbot...`);
  await friendbotFund(opAddr);
  operatorInfo = await inspectOnChainAccount(server, opAddr);
}
assert(adminInfo?.funded, `Admin account ${adminAddr} must be funded on Testnet`);
assert(operatorInfo?.funded, `Operator account ${opAddr} must be funded on Testnet`);

const {
  buildCanonicalPayloadV2,
  canonicalizePayloadV2,
  computePayloadDigestV2,
  deriveV2OnChainIdentifiers,
} = compileDomainHelpers();

const adminKeypair = Keypair.fromSecret(adminSec);
const operatorKeypair = Keypair.fromSecret(opSec);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const addressScVal = (pubKey) => new Address(pubKey).toScVal();
const bytesScVal = (buf) => xdr.ScVal.scvBytes(buf);

async function submitTx(operation, signer, label) {
  const account = await server.getAccount(signer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(operation)
    .setTimeout(180)
    .build();

  const sim = await server.simulateTransaction(tx);
  assert(
    !rpc.Api.isSimulationError(sim),
    `${label}: ${sim.error ?? 'simulation failed'}`
  );
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  assert(
    ['PENDING', 'DUPLICATE'].includes(sent.status),
    `${label}: submission ${sent.status}`
  );

  for (let i = 0; i < 90; i++) {
    const result = await server.getTransaction(sent.hash);
    if (result.status === 'SUCCESS') {
      const rawRpcTx = await fetchRawRpc(RPC_URL, 'getTransaction', {
        hash: sent.hash,
      });
      console.log(`${label}: tx=${sent.hash} ledger=${result.ledger}`);
      return {
        label,
        hash: sent.hash,
        ledger: Number(result.ledger),
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
        result,
        rawRpcTx,
      };
    }
    assert.notEqual(result.status, 'FAILED', `${label}: transaction failed`);
    await sleep(1000);
  }
  throw new Error(`${label}: confirmation timeout`);
}

// ============================================================================
// 1. Deploy separate V2.1 CulturalCredentialRegistry & configure demo issuer
// ============================================================================
const uploadTx = await submitTx(
  Operation.uploadContractWasm({ wasm }),
  adminKeypair,
  'upload-v21-wasm'
);

const deployTx = await submitTx(
  Operation.createCustomContract({
    address: new Address(adminKeypair.publicKey()),
    wasmHash: sha256(wasm),
    salt: randomBytes(32),
    constructorArgs: [
      addressScVal(adminKeypair.publicKey()),
      addressScVal(operatorKeypair.publicKey()),
      addressScVal(operatorKeypair.publicKey()),
      nativeToScVal(2, { type: 'u32' }),
    ],
  }),
  adminKeypair,
  'deploy-v21-contract'
);

const v21ContractId = scValToNative(deployTx.result.returnValue);
assert.match(v21ContractId, /^C[A-Z2-7]{55}$/);
assert.notEqual(
  v21ContractId,
  NOVEMBER_V2_CONTRACT_ID,
  'V2.1 contract ID must be distinct from November V2 contract ID'
);

const v21Contract = new Contract(v21ContractId);
const idsA = deriveV2OnChainIdentifiers({
  publicId: SYNTHETIC_D1_FIXTURE.publicIdA,
  issuerEntityId: SYNTHETIC_D1_FIXTURE.issuerEntityId,
  subjectEntityId: SYNTHETIC_D1_FIXTURE.subjectEntityId,
  eventEntityId: SYNTHETIC_D1_FIXTURE.eventEntityId,
  credentialFamily: 'participant',
  participationId: SYNTHETIC_D1_FIXTURE.participationId,
});
const idsB = deriveV2OnChainIdentifiers({
  publicId: SYNTHETIC_D1_FIXTURE.publicIdB,
  issuerEntityId: SYNTHETIC_D1_FIXTURE.issuerEntityId,
  subjectEntityId: SYNTHETIC_D1_FIXTURE.subjectEntityId,
  eventEntityId: SYNTHETIC_D1_FIXTURE.eventEntityId,
  credentialFamily: 'participant',
  participationId: SYNTHETIC_D1_FIXTURE.participationId,
});

assert.equal(idsA.issuerIdHex, idsB.issuerIdHex);
assert.equal(idsA.subjectIdHex, idsB.subjectIdHex);
assert.equal(idsA.eventIdHex, idsB.eventIdHex);
assert.equal(idsA.scopeIdHex, idsB.scopeIdHex);
assert.equal(idsA.businessKeyHex, idsB.businessKeyHex);
assert.notEqual(idsA.credentialIdHex, idsB.credentialIdHex);

const linkTx = await submitTx(
  v21Contract.call(
    'link_issuer_operator',
    bytesScVal(Buffer.from(idsA.issuerIdHex, 'hex')),
    addressScVal(operatorKeypair.publicKey())
  ),
  adminKeypair,
  'link-v21-issuer-operator'
);

const linkedCheck = await simulateReadOnlyKeyless(
  RPC_URL,
  v21ContractId,
  'is_issuer_operator',
  [
    bytesScVal(Buffer.from(idsA.issuerIdHex, 'hex')),
    addressScVal(operatorKeypair.publicKey()),
  ]
);
assert.equal(linkedCheck.native, true, 'Operator must be linked to demo issuer');

const instanceEntries = await server.getLedgerEntries(v21Contract.getFootprint());
assert(
  instanceEntries.entries && instanceEntries.entries.length > 0,
  'V2.1 contract instance footprint not found on-chain'
);
const deployedWasmSha256 = instanceEntries.entries[0].val
  .contractData()
  .val()
  .instance()
  .executable()
  .wasmHash()
  .toString('hex');
assert.equal(deployedWasmSha256, wasmSha256, 'Deployed V2.1 WASM hash mismatch');

// ============================================================================
// 2. Issue synthetic credential A (`participant`, familyCode = 101)
// ============================================================================
const payloadA = buildCanonicalPayloadV2({
  publicId: SYNTHETIC_D1_FIXTURE.publicIdA,
  credentialFamily: 'participant',
  participationMode: 'solo',
  issuer: {
    id: SYNTHETIC_D1_FIXTURE.issuerEntityId,
    display_name: SYNTHETIC_D1_FIXTURE.issuerDisplayName,
    kind: 'organization',
    slug: SYNTHETIC_D1_FIXTURE.issuerSlug,
  },
  subject: {
    id: SYNTHETIC_D1_FIXTURE.subjectEntityId,
    display_name: SYNTHETIC_D1_FIXTURE.subjectDisplayName,
    kind: 'person',
    artistic_name: SYNTHETIC_D1_FIXTURE.subjectArtisticName,
    slug: SYNTHETIC_D1_FIXTURE.subjectSlug,
  },
  event: {
    id: SYNTHETIC_D1_FIXTURE.eventEntityId,
    name: SYNTHETIC_D1_FIXTURE.eventName,
    year: SYNTHETIC_D1_FIXTURE.eventYear,
    location: SYNTHETIC_D1_FIXTURE.eventLocation,
  },
  displayLabel: 'Participación Acreditada (Sintética D1)',
  displaySubtitle: 'Solista — Categoría por corregir (Credencial A)',
  presentationCode: SYNTHETIC_D1_FIXTURE.presentationCode,
  roles: ['dancer'],
  evidences: [
    {
      source_type: 'participation',
      source_id: SYNTHETIC_D1_FIXTURE.participationId,
      evidence_role: 'dancer',
    },
  ],
  issuedAt: '2026-12-15T13:30:00.000Z',
});
const canonicalA = canonicalizePayloadV2(payloadA);
const digestA = computePayloadDigestV2(payloadA);

const payloadB = buildCanonicalPayloadV2({
  publicId: SYNTHETIC_D1_FIXTURE.publicIdB,
  credentialFamily: 'participant',
  participationMode: 'solo',
  issuer: {
    id: SYNTHETIC_D1_FIXTURE.issuerEntityId,
    display_name: SYNTHETIC_D1_FIXTURE.issuerDisplayName,
    kind: 'organization',
    slug: SYNTHETIC_D1_FIXTURE.issuerSlug,
  },
  subject: {
    id: SYNTHETIC_D1_FIXTURE.subjectEntityId,
    display_name: SYNTHETIC_D1_FIXTURE.subjectDisplayName,
    kind: 'person',
    artistic_name: SYNTHETIC_D1_FIXTURE.subjectArtisticName,
    slug: SYNTHETIC_D1_FIXTURE.subjectSlug,
  },
  event: {
    id: SYNTHETIC_D1_FIXTURE.eventEntityId,
    name: SYNTHETIC_D1_FIXTURE.eventName,
    year: SYNTHETIC_D1_FIXTURE.eventYear,
    location: SYNTHETIC_D1_FIXTURE.eventLocation,
  },
  displayLabel: 'Participación Acreditada (Sintética D1)',
  displaySubtitle: 'Solista Profesional — Categoría corregida (Credencial B)',
  presentationCode: SYNTHETIC_D1_FIXTURE.presentationCode,
  roles: ['soloist_dancer'],
  evidences: [
    {
      source_type: 'participation',
      source_id: SYNTHETIC_D1_FIXTURE.participationId,
      evidence_role: 'soloist_dancer',
    },
  ],
  issuedAt: '2026-12-15T13:31:00.000Z',
});
const canonicalB = canonicalizePayloadV2(payloadB);
const digestB = computePayloadDigestV2(payloadB);
assert.notEqual(digestA, digestB);

const idABuf = Buffer.from(idsA.credentialIdHex, 'hex');
const idBBuf = Buffer.from(idsB.credentialIdHex, 'hex');

const issueATx = await submitTx(
  v21Contract.call(
    'issue_credential_v2',
    addressScVal(operatorKeypair.publicKey()),
    bytesScVal(idABuf),
    bytesScVal(Buffer.from(idsA.issuerIdHex, 'hex')),
    bytesScVal(Buffer.from(idsA.subjectIdHex, 'hex')),
    bytesScVal(Buffer.from(idsA.eventIdHex, 'hex')),
    nativeToScVal(101, { type: 'u32' }),
    bytesScVal(Buffer.from(idsA.scopeIdHex, 'hex')),
    bytesScVal(Buffer.from(digestA, 'hex'))
  ),
  operatorKeypair,
  'issue-synthetic-a'
);

const preReplaceVerifyA = await simulateReadOnlyKeyless(
  RPC_URL,
  v21ContractId,
  'verify_credential',
  [
    bytesScVal(idABuf),
    bytesScVal(Buffer.from(digestA, 'hex')),
    nativeToScVal(2, { type: 'u32' }),
  ]
);
const preReplaceSuccessorA = await simulateReadOnlyKeyless(
  RPC_URL,
  v21ContractId,
  'get_successor',
  [bytesScVal(idABuf)]
);
assert.equal(preReplaceVerifyA.native, true, 'A must verify active before replacement');
assert.equal(preReplaceSuccessorA.native, null, 'A must have no successor before replacement');

// ============================================================================
// 3. Single confirmed transaction: Atomic replacement A -> B
// ============================================================================
const replaceTx = await submitTx(
  v21Contract.call(
    'replace_credential',
    addressScVal(operatorKeypair.publicKey()),
    bytesScVal(idABuf),
    bytesScVal(idBBuf),
    bytesScVal(Buffer.from(digestB, 'hex'))
  ),
  operatorKeypair,
  'atomic-replace-a-with-b'
);

// ============================================================================
// 4. Independent keyless RPC readback of A, B, bidirectional links, and scope
// ============================================================================
const [
  readCredA,
  readScopeA,
  readSuccA,
  readPredA,
  readVerifyA,
  readCredB,
  readScopeB,
  readSuccB,
  readPredB,
  readVerifyB,
] = await Promise.all([
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_credential', [
    bytesScVal(idABuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_v2_scope', [
    bytesScVal(idABuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_successor', [
    bytesScVal(idABuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_predecessor', [
    bytesScVal(idABuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'verify_credential', [
    bytesScVal(idABuf),
    bytesScVal(Buffer.from(digestA, 'hex')),
    nativeToScVal(2, { type: 'u32' }),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_credential', [
    bytesScVal(idBBuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_v2_scope', [
    bytesScVal(idBBuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_successor', [
    bytesScVal(idBBuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'get_predecessor', [
    bytesScVal(idBBuf),
  ]),
  simulateReadOnlyKeyless(RPC_URL, v21ContractId, 'verify_credential', [
    bytesScVal(idBBuf),
    bytesScVal(Buffer.from(digestB, 'hex')),
    nativeToScVal(2, { type: 'u32' }),
  ]),
]);

const recordA = normalizeCredentialRecord(readCredA.native);
const recordB = normalizeCredentialRecord(readCredB.native);
const scopeAHex = normalizeOptionalBytes32(readScopeA.native);
const scopeBHex = normalizeOptionalBytes32(readScopeB.native);
const succAHex = normalizeOptionalBytes32(readSuccA.native);
const predAHex = normalizeOptionalBytes32(readPredA.native);
const succBHex = normalizeOptionalBytes32(readSuccB.native);
const predBHex = normalizeOptionalBytes32(readPredB.native);

assert(recordA && recordB, 'Both A and B records must exist on-chain');
assert.equal(recordA.tokenId, '1');
assert.equal(recordB.tokenId, '2');
assert.equal(recordA.revoked, false);
assert.equal(recordB.revoked, false);
assert.equal(succAHex, idsB.credentialIdHex, 'Forward link A -> B mismatch');
assert.equal(predBHex, idsA.credentialIdHex, 'Reverse link B -> A mismatch');
assert.equal(predAHex, null, 'A must have no predecessor');
assert.equal(succBHex, null, 'B must have no successor');
assert.equal(readVerifyA.native, false, 'Replaced A must not verify as active');
assert.equal(readVerifyB.native, true, 'Active successor B must verify true');

// Same participation invariants
assert.equal(recordA.issuerIdHex, recordB.issuerIdHex);
assert.equal(recordA.subjectIdHex, recordB.subjectIdHex);
assert.equal(recordA.eventIdHex, recordB.eventIdHex);
assert.equal(recordA.credentialType, 101);
assert.equal(recordB.credentialType, 101);
assert.equal(recordA.hashSchema, 2);
assert.equal(recordB.hashSchema, 2);
assert.equal(scopeAHex, idsA.scopeIdHex);
assert.equal(scopeBHex, idsA.scopeIdHex);
assert.equal(recordA.metadataHashHex, digestA);
assert.equal(recordB.metadataHashHex, digestB);

// ============================================================================
// 5. Post-deployment November V2 QR compatibility check without session
// ============================================================================
const novemberRegression = await verifyNovemberCredentialsWithoutSession(RPC_URL);
assert.equal(novemberRegression.length, 3);

// ============================================================================
// 6. Write versioned, secret-free JSON evidence artifacts
// ============================================================================
mkdirSync(EVIDENCE_DIR, { recursive: true });

function writeSafeJson(filePath, obj) {
  const serialized = JSON.stringify(obj, null, 2) + '\n';
  assertNoSecretsInString(serialized);
  writeFileSync(filePath, serialized);
}

writeSafeJson(
  resolve(EVIDENCE_DIR, 'v21-d1-rpc-tx-issue-a.json'),
  issueATx.rawRpcTx
);
writeSafeJson(
  resolve(EVIDENCE_DIR, 'v21-d1-rpc-tx-replace-a-to-b.json'),
  replaceTx.rawRpcTx
);

const rpcReadbackBundle = {
  observedAt: new Date().toISOString(),
  rpcUrl: RPC_URL,
  v21ContractId,
  credentialA: {
    publicId: SYNTHETIC_D1_FIXTURE.publicIdA,
    credentialIdHex: idsA.credentialIdHex,
    derivedStatus: !recordA.revoked && succAHex ? 'replaced' : 'active',
    decodedRecord: recordA,
    scopeIdHex: scopeAHex,
    successorIdHex: succAHex,
    predecessorIdHex: predAHex,
    verifyCredentialActive: Boolean(readVerifyA.native),
    rpcResponses: {
      get_credential: readCredA.rawJsonRpc,
      get_v2_scope: readScopeA.rawJsonRpc,
      get_successor: readSuccA.rawJsonRpc,
      get_predecessor: readPredA.rawJsonRpc,
      verify_credential: readVerifyA.rawJsonRpc,
    },
  },
  credentialB: {
    publicId: SYNTHETIC_D1_FIXTURE.publicIdB,
    credentialIdHex: idsB.credentialIdHex,
    derivedStatus: !recordB.revoked && !succBHex ? 'active' : 'other',
    decodedRecord: recordB,
    scopeIdHex: scopeBHex,
    successorIdHex: succBHex,
    predecessorIdHex: predBHex,
    verifyCredentialActive: Boolean(readVerifyB.native),
    rpcResponses: {
      get_credential: readCredB.rawJsonRpc,
      get_v2_scope: readScopeB.rawJsonRpc,
      get_successor: readSuccB.rawJsonRpc,
      get_predecessor: readPredB.rawJsonRpc,
      verify_credential: readVerifyB.rawJsonRpc,
    },
  },
  sameParticipationVerification: {
    participationId: SYNTHETIC_D1_FIXTURE.participationId,
    presentationCode: SYNTHETIC_D1_FIXTURE.presentationCode,
    issuerIdMatches: recordA.issuerIdHex === recordB.issuerIdHex,
    subjectIdMatches: recordA.subjectIdHex === recordB.subjectIdHex,
    eventIdMatches: recordA.eventIdHex === recordB.eventIdHex,
    scopeIdMatches: scopeAHex === scopeBHex,
    familyCodeMatchesParticipant101:
      recordA.credentialType === 101 && recordB.credentialType === 101,
    hashSchemaMatchesV2: recordA.hashSchema === 2 && recordB.hashSchema === 2,
    bidirectionalLinksMatch:
      succAHex === idsB.credentialIdHex && predBHex === idsA.credentialIdHex,
  },
};
writeSafeJson(
  resolve(EVIDENCE_DIR, 'v21-d1-rpc-readback-a-and-b.json'),
  rpcReadbackBundle
);

const novemberRegressionSummary = {
  observedAt: new Date().toISOString(),
  verifiedAfterV21Deployment: true,
  v21ContractId,
  originalNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
  devBaseUrl: DEV_BASE_URL,
  rpcUrl: RPC_URL,
  credentials: novemberRegression.map((entry) => {
    const copy = { ...entry };
    delete copy.screenshotLocalPath;
    return copy;
  }),
};
writeSafeJson(
  resolve(EVIDENCE_DIR, 'v21-d1-november-v2-regression.json'),
  novemberRegressionSummary
);

const masterEvidence = {
  sprint: 'Instawards December 2026',
  milestone: 'Week 1 / D1 — Soroban V2.1 Registry and Compatibility',
  observedAt: new Date().toISOString(),
  baselineMainSha: '98f4d1e0886cf2796d4bdae2b807b4274e12a58d',
  codeHeadShaAtExecution: getGitHeadSha(),
  environment: 'testnet',
  networkPassphrase: Networks.TESTNET,
  rpcUrl: RPC_URL,
  wasm: {
    artifact: 'contracts/target/wasm32v1-none/release/cultural_credential_registry.wasm',
    sizeBytes: wasm.length,
    sha256: wasmSha256,
    deployedWasmMatches: deployedWasmSha256 === wasmSha256,
    toolchain: {
      rustc: '1.92.0 (ded5c06cf 2025-12-08)',
      stellarCliLocal: '28.1.0',
      stellarCliCi: '27.1.0',
    },
  },
  contracts: {
    v21ContractId,
    v21ContractExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${v21ContractId}`,
    preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
    preservedNovemberV2ExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${NOVEMBER_V2_CONTRACT_ID}`,
    contractsDistinct: v21ContractId !== NOVEMBER_V2_CONTRACT_ID,
  },
  authorizedAccountsAndIssuer: {
    adminAddress: adminKeypair.publicKey(),
    operatorAddress: operatorKeypair.publicKey(),
    accountsDistinct: adminKeypair.publicKey() !== operatorKeypair.publicKey(),
    issuerEntityId: SYNTHETIC_D1_FIXTURE.issuerEntityId,
    issuerDisplayName: SYNTHETIC_D1_FIXTURE.issuerDisplayName,
    issuerIdHex: idsA.issuerIdHex,
    isIssuerOperatorLinked: true,
    familyCode: 101,
    familyName: 'participant',
    hashSchema: 2,
  },
  transactions: {
    uploadWasm: {
      hash: uploadTx.hash,
      ledger: uploadTx.ledger,
      stellarExpertUrl: uploadTx.stellarExpertUrl,
    },
    deployContract: {
      hash: deployTx.hash,
      ledger: deployTx.ledger,
      stellarExpertUrl: deployTx.stellarExpertUrl,
    },
    linkIssuerOperator: {
      hash: linkTx.hash,
      ledger: linkTx.ledger,
      stellarExpertUrl: linkTx.stellarExpertUrl,
    },
    issueCredentialA: {
      hash: issueATx.hash,
      ledger: issueATx.ledger,
      stellarExpertUrl: issueATx.stellarExpertUrl,
      rpcBackupFile: 'docs/evidence/2026-12/v21-d1-rpc-tx-issue-a.json',
    },
    atomicReplaceAToB: {
      hash: replaceTx.hash,
      ledger: replaceTx.ledger,
      stellarExpertUrl: replaceTx.stellarExpertUrl,
      singleConfirmedTransaction: true,
      rpcBackupFile: 'docs/evidence/2026-12/v21-d1-rpc-tx-replace-a-to-b.json',
    },
  },
  syntheticCredentials: {
    participationId: SYNTHETIC_D1_FIXTURE.participationId,
    presentationCode: SYNTHETIC_D1_FIXTURE.presentationCode,
    scopeIdHex: idsA.scopeIdHex,
    businessKeyHex: idsA.businessKeyHex,
    credentialA: {
      publicId: SYNTHETIC_D1_FIXTURE.publicIdA,
      credentialIdHex: idsA.credentialIdHex,
      tokenId: recordA.tokenId,
      issuedLedger: recordA.issuedLedger,
      digestSha256: digestA,
      canonicalJson: canonicalA,
      preReplacementActiveVerified: true,
      postReplacementState: {
        lifecycleStatus: 'replaced',
        revoked: recordA.revoked,
        successorIdHex: succAHex,
        predecessorIdHex: predAHex,
        verifyCredentialActive: Boolean(readVerifyA.native),
      },
    },
    credentialB: {
      publicId: SYNTHETIC_D1_FIXTURE.publicIdB,
      credentialIdHex: idsB.credentialIdHex,
      tokenId: recordB.tokenId,
      issuedLedger: recordB.issuedLedger,
      digestSha256: digestB,
      canonicalJson: canonicalB,
      postReplacementState: {
        lifecycleStatus: 'active',
        revoked: recordB.revoked,
        successorIdHex: succBHex,
        predecessorIdHex: predBHex,
        verifyCredentialActive: Boolean(readVerifyB.native),
      },
    },
    rpcReadbackFile: 'docs/evidence/2026-12/v21-d1-rpc-readback-a-and-b.json',
  },
  novemberV2CompatibilityPostDeploy: {
    allThreeVerifiedWithoutSession: novemberRegression.every(
      (c) =>
        c.httpStatus === 200 &&
        c.visibleStatusLabel === 'Integridad confirmada en Stellar Testnet' &&
        c.digestsMatch32Bytes &&
        c.referencesOriginalV2ContractInUi
    ),
    regressionFile: 'docs/evidence/2026-12/v21-d1-november-v2-regression.json',
    results: novemberRegression.map((c) => ({
      milestone: c.milestone,
      publicId: c.publicId,
      url: c.url,
      httpStatus: c.httpStatus,
      visibleStatusLabel: c.visibleStatusLabel,
      contractId: c.contractVerifiedAgainst,
      digestsMatch32Bytes: c.digestsMatch32Bytes,
    })),
  },
};

writeSafeJson(
  resolve(EVIDENCE_DIR, 'v21-d1-deployment-and-replacement.json'),
  masterEvidence
);

const stdoutReport = JSON.stringify(
  {
    status: 'PASS',
    v21ContractId,
    wasmSha256,
    issueATx: { hash: issueATx.hash, ledger: issueATx.ledger },
    replaceAToBTx: { hash: replaceTx.hash, ledger: replaceTx.ledger },
    novemberRegressionPassed:
      masterEvidence.novemberV2CompatibilityPostDeploy
        .allThreeVerifiedWithoutSession,
    screenshotDir: SCREENSHOT_DIR,
  },
  null,
  2
);
assertNoSecretsInString(stdoutReport);
console.log(stdoutReport);
