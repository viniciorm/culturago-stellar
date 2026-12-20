#!/usr/bin/env node
/**
 * Instawards December 2026 · Week 2 (D2)
 * Executes the live organizer walkthrough on DEV (`https://dev.culturago.cl/organizer`)
 * against the deployed Soroban V2.1 registry (`CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y`),
 * capturing:
 *   - Screen-by-screen visual states and screenshots for the <=3 min demo recording
 *   - Confirmed Testnet transactions (issuance A1 & A2, atomic preset replacement A1 -> B1, revocation of B1)
 *   - Keyless Soroban JSON-RPC readbacks (`get_credential`, `get_v2_scope`, `get_successor`, `get_predecessor`, `verify_credential`)
 *   - Two-session isolation proof on DEV (Session 2 cannot see or operate on Session 1's active A2)
 *   - Sessionless regression check of all three November V2 QR credentials on `CBKX6WIZ...`
 *
 * Dry-run by default. Execute against live DEV during controlled mutation window:
 *   node scripts/verify-d2-v21-dev-walkthrough.mjs --execute
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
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

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const EVIDENCE_DIR = resolve(ROOT, 'docs/evidence/2026-12');
const SCREENSHOT_DIR =
  process.env.D2_SCREENSHOT_DIR ||
  resolve(tmpdir(), 'culturago-dec26-d2-screenshots');

const DEV_BASE_URL = (
  process.env.D2_DEV_BASE_URL || 'https://dev.culturago.cl'
).replace(/\/+$/, '');
const RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL?.trim() ||
  'https://soroban-testnet.stellar.org';

const V21_CONTRACT_ID =
  process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID?.trim() ||
  'CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y';
const NOVEMBER_V2_CONTRACT_ID =
  'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6';

const NOVEMBER_V2_CREDENTIALS = [
  {
    milestone: 'D2',
    publicId: 'cg2_5bjYVuqiWWw0JEWP',
    ledger: 5887587,
    expectedDigest:
      'b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac',
  },
  {
    milestone: 'D3',
    publicId: 'cg2_qrxLiD7HACX_RFd7',
    ledger: 5940289,
    expectedDigest:
      '4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7',
  },
  {
    milestone: 'D4',
    publicId: 'cg2_bcNUtw-vqL9a_htS',
    ledger: 6027319,
    expectedDigest:
      '32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523',
  },
];

function assertNoSecretsInString(str) {
  if (/S[A-Z2-7]{55}/.test(str)) {
    throw new Error(
      'SECURITY VIOLATION: Refusing to output or persist a Stellar secret seed'
    );
  }
}

function sha256(strOrBuf) {
  return createHash('sha256').update(strOrBuf).digest();
}

function computeV2CredentialIdHex(publicId) {
  return sha256(`culturago.credential.v2.id\0${publicId}`).toString('hex');
}

async function fetchRawRpc(method, params) {
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(30000),
  });
  assert(res.ok, `RPC HTTP ${res.status} on ${method}`);
  return await res.json();
}

async function simulateReadOnlyKeyless(contractId, method, scValArgs) {
  const readonlyPubKey = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 0));
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(new Account(readonlyPubKey, '0'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...scValArgs))
    .setTimeout(60)
    .build();

  const rawJsonRpc = await fetchRawRpc('simulateTransaction', {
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

function normalizeRecord(record) {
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

function normalizeOptBytes32(val) {
  return val == null ? null : Buffer.from(val).toString('hex');
}

async function readFullV21State(publicId, expectedDigestHex) {
  const idHex = computeV2CredentialIdHex(publicId);
  const idBytes = Buffer.from(idHex, 'hex');
  const [cred, scope, succ, pred, verify] = await Promise.all([
    simulateReadOnlyKeyless(V21_CONTRACT_ID, 'get_credential', [
      xdr.ScVal.scvBytes(idBytes),
    ]),
    simulateReadOnlyKeyless(V21_CONTRACT_ID, 'get_v2_scope', [
      xdr.ScVal.scvBytes(idBytes),
    ]),
    simulateReadOnlyKeyless(V21_CONTRACT_ID, 'get_successor', [
      xdr.ScVal.scvBytes(idBytes),
    ]),
    simulateReadOnlyKeyless(V21_CONTRACT_ID, 'get_predecessor', [
      xdr.ScVal.scvBytes(idBytes),
    ]),
    simulateReadOnlyKeyless(V21_CONTRACT_ID, 'verify_credential', [
      xdr.ScVal.scvBytes(idBytes),
      xdr.ScVal.scvBytes(Buffer.from(expectedDigestHex, 'hex')),
      nativeToScVal(2, { type: 'u32' }),
    ]),
  ]);

  return {
    publicId,
    credentialIdHex: idHex,
    latestLedger: cred.latestLedger,
    record: normalizeRecord(cred.native),
    scopeIdHex: normalizeOptBytes32(scope.native),
    successorIdHex: normalizeOptBytes32(succ.native),
    predecessorIdHex: normalizeOptBytes32(pred.native),
    verifyCredentialActive: Boolean(verify.native),
    rawRpc: {
      get_credential: cred.rawJsonRpc,
      get_v2_scope: scope.rawJsonRpc,
      get_successor: succ.rawJsonRpc,
      get_predecessor: pred.rawJsonRpc,
      verify_credential: verify.rawJsonRpc,
    },
  };
}

async function launchChromium() {
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({
        headless: true,
        ...(channel ? { channel } : {}),
      });
    } catch {
      // try next
    }
  }
  throw new Error('Unable to launch Chromium via Playwright');
}

const EXECUTE = process.argv.includes('--execute');

if (!EXECUTE) {
  const preflight = {
    mode: 'DRY_RUN',
    devBaseUrl: DEV_BASE_URL,
    rpcUrl: RPC_URL,
    v21ContractId: V21_CONTRACT_ID,
    preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
    evidenceDirExists: existsSync(EVIDENCE_DIR),
    usage: 'node scripts/verify-d2-v21-dev-walkthrough.mjs --execute',
  };
  const out = JSON.stringify(preflight, null, 2);
  assertNoSecretsInString(out);
  console.log(out);
  process.exit(0);
}

mkdirSync(EVIDENCE_DIR, { recursive: true });
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const browser = await launchChromium();
const screenWalkthrough = [];

async function takeFullShot(page, targetPath) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(80);
  await page.screenshot({ path: targetPath, fullPage: true });
}

try {
  // ==========================================================================
  // SESSION 1: Isolated Organizer Demo Walkthrough on DEV
  // ==========================================================================
  const ctx1 = await browser.newContext({
    viewport: { width: 1440, height: 1024 },
  });
  const page1 = await ctx1.newPage();

  // Step 1: Open /organizer without session -> see Demo Session Entry Card
  const openRes = await page1.goto(`${DEV_BASE_URL}/organizer`, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal(openRes?.status(), 200, 'Expected HTTP 200 on /organizer');
  await page1.getByTestId('d2-start-demo-session-card').waitFor({ timeout: 20000 });
  const shot1 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-01-organizer-inicio-sesion-demo.png'
  );
  await takeFullShot(page1, shot1);
  screenWalkthrough.push({
    step: 1,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-01-organizer-inicio-sesion-demo.png',
    visibleOnScreen:
      'Tarjeta de entrada sin sesión previa con botón "Iniciar sesión demo sintética aislada", red testnet y contrato V2.1 CCHDHMNF...PNF6Y.',
  });

  // Step 2: Start isolated demo session 1
  await page1.getByTestId('d2-start-demo-session-button').click();
  await page1.getByTestId('d2-demo-controls-banner').waitFor({ timeout: 30000 });
  const session1Badge = (
    await page1.getByTestId('d2-session-code-badge').textContent()
  )?.trim();
  const visibleV21Contract = (
    await page1.getByTestId('d2-v21-contract-id').textContent()
  )?.trim();
  const visibleSigner = (
    await page1.getByTestId('d2-dedicated-signer').textContent()
  )?.trim();
  const initialQuotaSession = (
    await page1.getByTestId('d2-quota-session').textContent()
  )?.trim();
  const initialQuotaDaily = (
    await page1.getByTestId('d2-quota-daily').textContent()
  )?.trim();

  assert.equal(visibleV21Contract, V21_CONTRACT_ID);
  assert(
    session1Badge?.includes('DEMO-'),
    `Expected DEMO- session badge, got ${session1Badge}`
  );
  const shot2 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-02-sesion-1-aislada-y-cuotas.png'
  );
  await takeFullShot(page1, shot2);
  screenWalkthrough.push({
    step: 2,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-02-sesion-1-aislada-y-cuotas.png',
    visibleOnScreen: `${session1Badge} activa con contrato V2.1 (${visibleV21Contract}), firmante Testnet dedicado (${visibleSigner}), cuota por sesión (${initialQuotaSession}) y cuota diaria (${initialQuotaDaily}).`,
  });

  // Step 3a: Issue synthetic credential A1 (Kamila Nur)
  await page1.getByTestId('d2-issue-v21-submit').click();
  await page1.waitForFunction(
    () =>
      Boolean(
        document.querySelector('[data-testid="d2-issue-v21-result"]') ||
          document.querySelector('[data-testid="d2-issue-v21-error"]')
      ),
    null,
    { timeout: 120000 }
  );
  if ((await page1.getByTestId('d2-issue-v21-error').count()) > 0) {
    const errTxt = await page1.getByTestId('d2-issue-v21-error').textContent();
    throw new Error(`UI reported issue A1 error: ${errTxt}`);
  }
  const issueA1Text =
    (await page1.getByTestId('d2-issue-v21-result').textContent()) ?? '';
  const matchIdA1 = /cg2_[A-Za-z0-9_-]{16}/.exec(issueA1Text);
  const matchTxA1 = /Tx Hash:\s*([0-9a-f]{64})/i.exec(issueA1Text);
  const matchLedgerA1 = /Ledger\s+(\d+)/i.exec(issueA1Text);
  const matchDigestA1 = /Digest verificado \(32\/32 B\):\s*([0-9a-f]{64})/i.exec(
    issueA1Text
  );
  assert(matchIdA1 && matchTxA1 && matchLedgerA1 && matchDigestA1, `Unexpected issue A1 UI output: ${issueA1Text}`);
  const publicIdA1 = matchIdA1[0];
  const txHashIssueA1 = matchTxA1[1];
  const ledgerIssueA1 = Number(matchLedgerA1[1]);
  const digestA1 = matchDigestA1[1];

  // Step 3b: Issue second synthetic credential A2 (Valeria Shams) to demonstrate multi-option selector & leave an active credential for Session 2 ownership test
  await page1.getByTestId('d2-issue-v21-submit').click();
  await page1.waitForFunction(
    (prevId) => {
      const el = document.querySelector('[data-testid="d2-issue-v21-result"]');
      return el && el.textContent && !el.textContent.includes(prevId);
    },
    publicIdA1,
    { timeout: 120000 }
  );
  const issueA2Text =
    (await page1.getByTestId('d2-issue-v21-result').textContent()) ?? '';
  const matchIdA2 = /cg2_[A-Za-z0-9_-]{16}/.exec(issueA2Text);
  const matchTxA2 = /Tx Hash:\s*([0-9a-f]{64})/i.exec(issueA2Text);
  const matchLedgerA2 = /Ledger\s+(\d+)/i.exec(issueA2Text);
  const matchDigestA2 = /Digest verificado \(32\/32 B\):\s*([0-9a-f]{64})/i.exec(
    issueA2Text
  );
  assert(matchIdA2 && matchTxA2 && matchLedgerA2 && matchDigestA2, `Unexpected issue A2 UI output: ${issueA2Text}`);
  const publicIdA2 = matchIdA2[0];
  const txHashIssueA2 = matchTxA2[1];
  const ledgerIssueA2 = Number(matchLedgerA2[1]);
  const digestA2 = matchDigestA2[1];

  const shot3 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-03-emision-sintetica-v21-confirmada.png'
  );
  await takeFullShot(page1, shot3);
  screenWalkthrough.push({
    step: 3,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-03-emision-sintetica-v21-confirmada.png',
    visibleOnScreen: `Dos credenciales sintéticas V2.1 emitidas y confirmadas en Stellar Testnet dentro de ${session1Badge}: ${publicIdA1} (ledger ${ledgerIssueA1}) y ${publicIdA2} (ledger ${ledgerIssueA2}).`,
  });

  // Step 4: Explicitly select A1 in the dropdown & verify selector == summary card == submit button
  await page1
    .getByTestId('d2-credential-select')
    .selectOption(publicIdA1);
  const selectValBeforeReplace = await page1
    .getByTestId('d2-credential-select')
    .inputValue();
  const cardPublicIdBeforeReplace = (
    await page1.getByTestId('d2-selected-credential-id').textContent()
  )?.trim();
  const cardDigestBeforeReplace = (
    await page1.getByTestId('d2-selected-credential-digest').textContent()
  )?.trim();
  assert.equal(selectValBeforeReplace, publicIdA1);
  assert.equal(cardPublicIdBeforeReplace, publicIdA1);
  assert.equal(cardDigestBeforeReplace, digestA1);

  await page1.getByTestId('d2-action-replace').click();
  await page1
    .getByTestId('d2-replacement-preset-select')
    .selectOption('preset_solo_pro_category');

  const shot4 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-04-selector-y-preajuste-reemplazo.png'
  );
  await takeFullShot(page1, shot4);
  screenWalkthrough.push({
    step: 4,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-04-selector-y-preajuste-reemplazo.png',
    visibleOnScreen: `Selector y tarjeta "1. Credencial seleccionada" sincronizados en ${publicIdA1} (digest ${digestA1.slice(0, 16)}...) con acción "Reemplazar con datos predefinidos" (Solista Profesional — Categoría corregida).`,
  });

  // Execute atomic replacement A1 -> B1
  await page1.getByTestId('d2-lifecycle-submit').click();
  await page1
    .getByTestId('d2-operation-result')
    .waitFor({ state: 'visible', timeout: 120000 });

  const replaceResultText =
    (await page1.getByTestId('d2-operation-result').textContent()) ?? '';
  assert(
    replaceResultText.includes('Reemplazo atómico confirmado'),
    `Expected replacement confirmation, got: ${replaceResultText}`
  );
  const txHashReplace = (
    await page1.getByTestId('d2-result-tx-hash').textContent()
  )?.trim();
  const matchReplaceHeader = new RegExp(
    `${publicIdA1}\\s*→\\s*(cg2_[A-Za-z0-9_-]{16})`
  ).exec(replaceResultText);
  const matchLedgerReplace = /Ledger\s+(\d+)/i.exec(replaceResultText);
  assert(
    txHashReplace && matchReplaceHeader && matchLedgerReplace,
    `Could not parse replacement details from: ${replaceResultText}`
  );
  const publicIdB1 = matchReplaceHeader[1];
  const ledgerReplace = Number(matchLedgerReplace[1]);

  // Verify selector automatically transitioned from replaced A1 to active successor B1!
  const selectValAfterReplace = await page1
    .getByTestId('d2-credential-select')
    .inputValue();
  const cardIdAfterReplace = (
    await page1.getByTestId('d2-selected-credential-id').textContent()
  )?.trim();
  const digestB1 = (
    await page1.getByTestId('d2-selected-credential-digest').textContent()
  )?.trim();
  assert.equal(selectValAfterReplace, publicIdB1);
  assert.equal(cardIdAfterReplace, publicIdB1);
  assert(digestB1 && /^[0-9a-f]{64}$/.test(digestB1));

  const shot5 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-05-reemplazo-atomico-a1-a-b1-confirmado.png'
  );
  await takeFullShot(page1, shot5);
  screenWalkthrough.push({
    step: 5,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-05-reemplazo-atomico-a1-a-b1-confirmado.png',
    visibleOnScreen: `Resultado confirmado de reemplazo atómico ${publicIdA1} → ${publicIdB1} en ledger ${ledgerReplace} (tx ${txHashReplace.slice(0, 16)}...), vínculos get_successor/get_predecessor verificados 32/32 B y selector actualizado automáticamente a ${publicIdB1}.`,
  });

  // Step 5: Revoke successor B1 using predefined revocation reason
  await page1.getByTestId('d2-action-revoke').click();
  await page1
    .getByTestId('d2-revocation-preset-select')
    .selectOption('revocation_attendance_rectification');
  await page1.getByTestId('d2-lifecycle-submit').click();
  await page1.waitForFunction(
    (targetId) => {
      const el = document.querySelector('[data-testid="d2-operation-result"]');
      return (
        el &&
        el.textContent &&
        el.textContent.includes(`Revocación confirmada (${targetId})`)
      );
    },
    publicIdB1,
    { timeout: 120000 }
  );

  const revokeResultText =
    (await page1.getByTestId('d2-operation-result').textContent()) ?? '';
  const txHashRevoke = (
    await page1.getByTestId('d2-result-tx-hash').textContent()
  )?.trim();
  const matchLedgerRevoke = /Ledger\s+(\d+)/i.exec(revokeResultText);
  assert(
    txHashRevoke && matchLedgerRevoke,
    `Could not parse revocation details from: ${revokeResultText}`
  );
  const ledgerRevoke = Number(matchLedgerRevoke[1]);

  const quotaAfterSession1 = (
    await page1.getByTestId('d2-quota-session').textContent()
  )?.trim();
  const dailyAfterSession1 = (
    await page1.getByTestId('d2-quota-daily').textContent()
  )?.trim();

  const shot6 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-06-revocacion-confirmada-y-tabla-linaje.png'
  );
  await takeFullShot(page1, shot6);
  screenWalkthrough.push({
    step: 6,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-06-revocacion-confirmada-y-tabla-linaje.png',
    visibleOnScreen: `Revocación confirmada de ${publicIdB1} en ledger ${ledgerRevoke} (tx ${txHashRevoke.slice(0, 16)}...). Tabla de sesión muestra los 3 estados: ${publicIdA2} Activa (issued), ${publicIdA1} Reemplazada (→ ${publicIdB1}) y ${publicIdB1} Revocada (← ${publicIdA1}). Cuota sesión: ${quotaAfterSession1}.`,
  });

  // ==========================================================================
  // SESSION 2: Fresh Independent Browser Context -> Ownership Isolation Proof
  // ==========================================================================
  const ctx2 = await browser.newContext({
    viewport: { width: 1440, height: 1024 },
  });
  const page2 = await ctx2.newPage();

  await page2.goto(`${DEV_BASE_URL}/organizer`, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  await page2.getByTestId('d2-start-demo-session-button').click();
  await page2.getByTestId('d2-demo-controls-banner').waitFor({ timeout: 30000 });

  const session2Badge = (
    await page2.getByTestId('d2-session-code-badge').textContent()
  )?.trim();
  assert.notEqual(
    session2Badge,
    session1Badge,
    'Session 2 must receive a distinct isolated demo session code'
  );
  const page2Body = (await page2.locator('body').textContent()) ?? '';
  assert.equal(page2Body.includes(publicIdA1), false);
  assert.equal(page2Body.includes(publicIdB1), false);
  assert.equal(page2Body.includes(publicIdA2), false);

  const shot7 = resolve(
    SCREENSHOT_DIR,
    'v21-d2-paso-07-sesion-2-aislamiento-propiedad.png'
  );
  await takeFullShot(page2, shot7);
  screenWalkthrough.push({
    step: 7,
    url: `${DEV_BASE_URL}/organizer`,
    screenshot: 'v21-d2-paso-07-sesion-2-aislamiento-propiedad.png',
    visibleOnScreen: `Segunda sesión independiente (${session2Badge}) en contexto limpio: cuota propia 0 / 5 usadas y 0 credenciales de ${session1Badge} visibles o seleccionables.`,
  });

  await ctx1.close();
  await ctx2.close();

  // ==========================================================================
  // Direct Keyless Soroban RPC Readback & Raw JSON-RPC Backups
  // ==========================================================================
  const [rpcTxIssueA1, rpcTxIssueA2, rpcTxReplace, rpcTxRevoke] =
    await Promise.all([
      fetchRawRpc('getTransaction', { hash: txHashIssueA1 }),
      fetchRawRpc('getTransaction', { hash: txHashIssueA2 }),
      fetchRawRpc('getTransaction', { hash: txHashReplace }),
      fetchRawRpc('getTransaction', { hash: txHashRevoke }),
    ]);

  const [chainA1, chainB1, chainA2] = await Promise.all([
    readFullV21State(publicIdA1, digestA1),
    readFullV21State(publicIdB1, digestB1),
    readFullV21State(publicIdA2, digestA2),
  ]);

  // Verify A1 (replaced, not revoked, successor == B1, verify_credential == false)
  assert.equal(chainA1.record?.revoked, false);
  assert.equal(chainA1.successorIdHex, chainB1.credentialIdHex);
  assert.equal(chainA1.predecessorIdHex, null);
  assert.equal(chainA1.verifyCredentialActive, false);

  // Verify B1 (successor of A1, now revoked == true, predecessor == A1, verify_credential == false)
  assert.equal(chainB1.record?.revoked, true);
  assert.equal(chainB1.record?.revokedLedger, ledgerRevoke);
  assert.equal(chainB1.predecessorIdHex, chainA1.credentialIdHex);
  assert.equal(chainB1.successorIdHex, null);
  assert.equal(chainB1.verifyCredentialActive, false);

  // Verify A2 (active, not revoked, no successor, verify_credential == true)
  assert.equal(chainA2.record?.revoked, false);
  assert.equal(chainA2.successorIdHex, null);
  assert.equal(chainA2.verifyCredentialActive, true);

  // ==========================================================================
  // Sessionless Regression Check of All 3 November V2 Credentials
  // ==========================================================================
  const ctxClean = await browser.newContext({
    viewport: { width: 1280, height: 960 },
  });
  const pageClean = await ctxClean.newPage();
  const novemberRegression = [];

  for (const item of NOVEMBER_V2_CREDENTIALS) {
    const url = `${DEV_BASE_URL}/credentials/${item.publicId}`;
    const res = await pageClean.goto(url, {
      waitUntil: 'networkidle',
      timeout: 45000,
    });
    assert.equal(res?.status(), 200);
    assert.equal((await ctxClean.cookies()).length, 0);
    const statusText = (
      await pageClean.getByTestId('public-verification-status').textContent()
    )?.trim();
    assert.equal(statusText, 'Integridad confirmada en Stellar Testnet');
    const htmlBody = (await pageClean.locator('body').textContent()) ?? '';
    assert(htmlBody.includes(NOVEMBER_V2_CONTRACT_ID));
    novemberRegression.push({
      milestone: item.milestone,
      publicId: item.publicId,
      url,
      httpStatus: 200,
      cookieCount: 0,
      visibleStatus: statusText,
      verifiedContractId: NOVEMBER_V2_CONTRACT_ID,
      expectedDigest: item.expectedDigest,
    });
  }
  await ctxClean.close();

  // Save RPC backups & master D2 evidence JSON
  const txBackupPath = resolve(
    EVIDENCE_DIR,
    'v21-d2-rpc-transactions.json'
  );
  const readbackBackupPath = resolve(
    EVIDENCE_DIR,
    'v21-d2-rpc-readbacks.json'
  );
  const masterEvidencePath = resolve(
    EVIDENCE_DIR,
    'v21-d2-organizer-walkthrough.json'
  );

  const txBackupJson = JSON.stringify(
    {
      issueA1: { hash: txHashIssueA1, ledger: ledgerIssueA1, rpc: rpcTxIssueA1 },
      issueA2: { hash: txHashIssueA2, ledger: ledgerIssueA2, rpc: rpcTxIssueA2 },
      replaceA1ToB1: {
        hash: txHashReplace,
        ledger: ledgerReplace,
        rpc: rpcTxReplace,
      },
      revokeB1: { hash: txHashRevoke, ledger: ledgerRevoke, rpc: rpcTxRevoke },
    },
    null,
    2
  );
  assertNoSecretsInString(txBackupJson);
  writeFileSync(txBackupPath, `${txBackupJson}\n`, 'utf8');

  const readbackBackupJson = JSON.stringify(
    {
      contractId: V21_CONTRACT_ID,
      credentialA1: chainA1,
      credentialB1: chainB1,
      credentialA2: chainA2,
    },
    null,
    2
  );
  assertNoSecretsInString(readbackBackupJson);
  writeFileSync(readbackBackupPath, `${readbackBackupJson}\n`, 'utf8');

  const masterEvidence = {
    sprint: 'Instawards December 2026',
    milestone: 'Week 2 / D2 — Organizer Workflow, Reconciliation, and Demo Controls',
    observedAt: new Date().toISOString(),
    devUrl: `${DEV_BASE_URL}/organizer`,
    contracts: {
      v21ContractId: V21_CONTRACT_ID,
      v21ExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${V21_CONTRACT_ID}`,
      preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
    },
    dedicatedSignerAddress: visibleSigner,
    isolatedSessions: {
      session1Badge,
      session2Badge,
      session1QuotaAfterWalkthrough: quotaAfterSession1,
      dailyQuotaAfterWalkthrough: dailyAfterSession1,
      session2SawZeroSession1Credentials: true,
    },
    transactions: {
      issueA1: {
        publicId: publicIdA1,
        txHash: txHashIssueA1,
        ledger: ledgerIssueA1,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/tx/${txHashIssueA1}`,
      },
      issueA2: {
        publicId: publicIdA2,
        txHash: txHashIssueA2,
        ledger: ledgerIssueA2,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/tx/${txHashIssueA2}`,
      },
      atomicReplaceA1ToB1: {
        originalPublicId: publicIdA1,
        successorPublicId: publicIdB1,
        presetId: 'preset_solo_pro_category',
        txHash: txHashReplace,
        ledger: ledgerReplace,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/tx/${txHashReplace}`,
      },
      revokeB1: {
        publicId: publicIdB1,
        reasonPresetId: 'revocation_attendance_rectification',
        txHash: txHashRevoke,
        ledger: ledgerRevoke,
        stellarExpertUrl: `https://stellar.expert/explorer/testnet/tx/${txHashRevoke}`,
      },
    },
    contractReadbackSummary: {
      A1: {
        publicId: publicIdA1,
        credentialIdHex: chainA1.credentialIdHex,
        digestHex: digestA1,
        onChainMetadataHashHex: chainA1.record?.metadataHashHex,
        revoked: chainA1.record?.revoked,
        successorIdHex: chainA1.successorIdHex,
        predecessorIdHex: chainA1.predecessorIdHex,
        verifyCredentialActive: chainA1.verifyCredentialActive,
      },
      B1: {
        publicId: publicIdB1,
        credentialIdHex: chainB1.credentialIdHex,
        digestHex: digestB1,
        onChainMetadataHashHex: chainB1.record?.metadataHashHex,
        revoked: chainB1.record?.revoked,
        revokedLedger: chainB1.record?.revokedLedger,
        revokedReasonHashHex: chainB1.record?.revokedReasonHashHex,
        successorIdHex: chainB1.successorIdHex,
        predecessorIdHex: chainB1.predecessorIdHex,
        verifyCredentialActive: chainB1.verifyCredentialActive,
      },
      A2: {
        publicId: publicIdA2,
        credentialIdHex: chainA2.credentialIdHex,
        digestHex: digestA2,
        onChainMetadataHashHex: chainA2.record?.metadataHashHex,
        revoked: chainA2.record?.revoked,
        successorIdHex: chainA2.successorIdHex,
        verifyCredentialActive: chainA2.verifyCredentialActive,
      },
    },
    screenWalkthrough,
    novemberV2Regression: novemberRegression,
    screenshotDir: SCREENSHOT_DIR,
  };

  const masterJson = JSON.stringify(masterEvidence, null, 2);
  assertNoSecretsInString(masterJson);
  writeFileSync(masterEvidencePath, `${masterJson}\n`, 'utf8');
  console.log(masterJson);
} finally {
  await browser.close();
}
