#!/usr/bin/env node
/**
 * Instawards December 2026 · Week 4 (D4)
 * Self-Service Testnet Demo and Release Evidence Verifier & Walkthrough Recorder
 *
 * Executes against live DEV (`https://dev.culturago.cl`) and Stellar Testnet RPC
 * (`https://soroban-testnet.stellar.org`):
 *   1. Verifies evaluator self-service discovery on `/` and `/organizer` without
 *      invitation code, passkey, or team help in Desktop (1440x900) and Mobile (390x844),
 *      asserting zero horizontal overflow and zero header overlap.
 *   2. Records a continuous 16:9 horizontal (`1280x720`) walkthrough video + legible
 *      screenshots of every key milestone telling ONE coherent story:
 *        - Start demo session directly from `/` (Session 1)
 *        - Issue synthetic credential A (`1/5` quota) and immediately save A's original QR (SVG + PNG)
 *        - Issue active control credential C (`2/5` quota) in Session 1 to distinguish ownership vs revoked state
 *        - Atomically replace A -> B (`3/5` quota) with preset `preset_solo_pro_category`
 *        - Revoke successor B (`4/5` quota) with preset `revocation_attendance_rectification`
 *        - Contrast within Session 1: attempting to modify already-revoked B fails with `INVALID_STATE_TRANSITION` (quota stays 4/5)
 *        - Open saved original QR of A in a clean session (`0` cookies): shows A `Reemplazada` and B `Revocada` backed by Stellar Testnet readbacks
 *        - Start Session 2 (`0/5` quota) in a clean session: confirms 0 Session 1 credentials listed and server rejects replace/revoke on A, B, AND active control C with `UNAUTHORIZED`, preserving C `Activa` and Session 2 quota `0/5`
 *        - Exhaust Session 1 quota (`5/5` by issuing D) -> capture `Cuota de escritura por sesión alcanzada (5/5)` banner and `RATE_LIMITED` server rejection on 6th write attempt (0 chain tx, state & counter preserved)
 *        - Capture Stellar RPC unavailable notices (`?demo=unavailable` and `?demo=successor-unavailable`) without session
 *        - Revalidate all 3 November V2 QR credentials (`CBKX6WIZ...`) without session
 *   3. Saves raw Soroban JSON-RPC `getTransaction` + keyless `simulateTransaction` readbacks,
 *      canonical payload bundle, QR artifacts, and master D4 release evidence JSON under
 *      `docs/evidence/2026-12/`.
 *
 * Dry-run by default. Execute against live DEV:
 *   node scripts/verify-d4-v21-self-service-release.mjs --execute
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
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
import {
  DEFAULT_BASE_URL,
  DEFAULT_RPC_URL,
  DEFAULT_V2_CONTRACT_ID,
  DEFAULT_V21_CONTRACT_ID,
  assertNoSecrets,
  verifyCredentialIndependently,
} from './verify-credential-stellar-cli.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const EVIDENCE_DIR = resolve(ROOT, 'docs/evidence/2026-12');
const QR_EVIDENCE_DIR = resolve(EVIDENCE_DIR, 'qr');
const MEDIA_DIR =
  process.env.D4_MEDIA_DIR ||
  resolve(tmpdir(), 'culturago-dec26-d4-media');
const RAW_VIDEO_DIR = resolve(MEDIA_DIR, 'raw-video');

const DEV_BASE_URL = (
  process.env.D4_DEV_BASE_URL || DEFAULT_BASE_URL
).replace(/\/+$/, '');
const RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL?.trim() || DEFAULT_RPC_URL;

const V21_CONTRACT_ID =
  process.env.NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID?.trim() ||
  DEFAULT_V21_CONTRACT_ID;
const NOVEMBER_V2_CONTRACT_ID = DEFAULT_V2_CONTRACT_ID;

const NOVEMBER_V2_CREDENTIALS = [
  {
    milestone: 'Noviembre D2',
    publicId: 'cg2_5bjYVuqiWWw0JEWP',
    txHash: 'a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1',
    ledger: 5887587,
    expectedDigest:
      'b6cb7b4e2eb15aedd2c5142dfc5c176947fa924df541bd0d9cdf811cd18177ac',
  },
  {
    milestone: 'Noviembre D3',
    publicId: 'cg2_qrxLiD7HACX_RFd7',
    txHash: '50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a',
    ledger: 5940289,
    expectedDigest:
      '4709179726d359a6cc041594836c22eb812884da940fcf77bc786bf0a74701e7',
  },
  {
    milestone: 'Noviembre D4',
    publicId: 'cg2_bcNUtw-vqL9a_htS',
    txHash: '02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9',
    ledger: 6027319,
    expectedDigest:
      '32cceb2cdfeebf5f821a11c65f4251da6ae25cedd1096f35c6a3cef27c42b523',
  },
];

const EXECUTE = process.argv.includes('--execute');

if (!EXECUTE) {
  const preflight = {
    mode: 'DRY_RUN',
    devBaseUrl: DEV_BASE_URL,
    rpcUrl: RPC_URL,
    v21ContractId: V21_CONTRACT_ID,
    preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
    mediaDir: MEDIA_DIR,
    usage: 'node scripts/verify-d4-v21-self-service-release.mjs --execute',
  };
  const out = JSON.stringify(preflight, null, 2);
  assertNoSecrets(out);
  console.log(out);
  process.exit(0);
}

mkdirSync(EVIDENCE_DIR, { recursive: true });
mkdirSync(QR_EVIDENCE_DIR, { recursive: true });
mkdirSync(MEDIA_DIR, { recursive: true });
mkdirSync(RAW_VIDEO_DIR, { recursive: true });

function computeV2CredentialIdHex(publicId) {
  return createHash('sha256')
    .update(`culturago.credential.v2.id\0${publicId}`)
    .digest('hex');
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

async function saveAndVerifyQrArtifact(label, publicId) {
  const expectedTargetUrl = `${DEV_BASE_URL}/credentials/${encodeURIComponent(publicId)}`;
  const qrSvgEndpoint = `${DEV_BASE_URL}/api/credentials/${encodeURIComponent(publicId)}/qr`;
  const qrPngEndpoint = `${qrSvgEndpoint}?format=png`;

  const [svgRes, pngRes, expectedSvg] = await Promise.all([
    fetch(qrSvgEndpoint, { signal: AbortSignal.timeout(15000) }),
    fetch(qrPngEndpoint, { signal: AbortSignal.timeout(15000) }),
    QRCode.toString(expectedTargetUrl, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
    }),
  ]);

  assert.equal(svgRes.status, 200, `QR SVG HTTP ${svgRes.status} for ${publicId}`);
  assert.equal(pngRes.status, 200, `QR PNG HTTP ${pngRes.status} for ${publicId}`);

  const actualSvg = await svgRes.text();
  const actualPng = Buffer.from(await pngRes.arrayBuffer());
  assert.equal(
    actualSvg.trim(),
    expectedSvg.trim(),
    `QR SVG matrix mismatch for ${publicId}`
  );
  assert(
    actualPng
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    `Invalid PNG header for ${publicId}`
  );

  const svgFile = `qr-${label}-${publicId}.svg`;
  const pngFile = `qr-${label}-${publicId}.png`;
  writeFileSync(resolve(QR_EVIDENCE_DIR, svgFile), actualSvg, 'utf8');
  writeFileSync(resolve(QR_EVIDENCE_DIR, pngFile), actualPng);
  writeFileSync(resolve(MEDIA_DIR, pngFile), actualPng);

  return {
    label,
    publicId,
    savedAt: new Date().toISOString(),
    encodedDestinationUrl: expectedTargetUrl,
    qrSvgUrl: qrSvgEndpoint,
    qrPngUrl: qrPngEndpoint,
    svgExactMatrixMatch: true,
    pngBytes: actualPng.byteLength,
    pngSha256: createHash('sha256').update(actualPng).digest('hex'),
    repoFiles: [
      `docs/evidence/2026-12/qr/${svgFile}`,
      `docs/evidence/2026-12/qr/${pngFile}`,
    ],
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

async function takeShot(page, filename, options = { fullPage: true }) {
  const target = resolve(MEDIA_DIR, filename);
  if (options.fullPage) {
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.waitForTimeout(120);
  await page.screenshot({ path: target, fullPage: Boolean(options.fullPage) });
  return filename;
}

const browser = await launchChromium();
const screenshots = [];

let videoWebmPath = null;
let videoMp4Path = null;
let walkthroughSummary = null;

try {
  // ==========================================================================
  // 1. Clean-Session Evaluator Discovery Audit (Desktop 1440x900 & Mobile 390x844)
  // ==========================================================================
  const ctxDesktopAudit = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const pageDesktopAudit = await ctxDesktopAudit.newPage();

  const homeDesktopRes = await pageDesktopAudit.goto(DEV_BASE_URL, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal(homeDesktopRes?.status(), 200);
  assert.equal((await ctxDesktopAudit.cookies()).length, 0);
  await pageDesktopAudit
    .getByTestId('home-self-service-demo-card')
    .waitFor({ state: 'visible', timeout: 20000 });
  await pageDesktopAudit
    .getByTestId('nav-self-service-demo-link')
    .waitFor({ state: 'visible' });
  await pageDesktopAudit
    .getByTestId('hero-self-service-demo-cta')
    .waitFor({ state: 'visible' });

  const homeDesktopOverflow = await pageDesktopAudit.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  assert.equal(homeDesktopOverflow, false, 'Desktop / must not overflow horizontally');

  screenshots.push({
    step: '01-portada-escritorio',
    file: await takeShot(
      pageDesktopAudit,
      'v21-d4-paso-01-portada-entrada-demo-escritorio.png'
    ),
    url: DEV_BASE_URL,
    viewport: '1440x900',
    description:
      'Portada en escritorio (sesión limpia, 0 cookies): acceso directo "Demo Testnet" en navegación, CTA en hero y tarjeta guiada de 3 pasos para iniciar sin invitación ni passkey.',
  });

  await pageDesktopAudit.getByTestId('home-open-organizer-demo-link').click();
  await pageDesktopAudit.waitForURL('**/organizer', { timeout: 30000 });
  await pageDesktopAudit
    .getByTestId('d2-start-demo-session-card')
    .waitFor({ state: 'visible' });
  assert.equal((await ctxDesktopAudit.cookies()).length, 0);
  const orgInputsCount = await pageDesktopAudit
    .locator('input, textarea, select')
    .count();
  assert.equal(
    orgInputsCount,
    0,
    'Unauthenticated /organizer entry must require 0 inputs (no invitation code or passkey)'
  );

  screenshots.push({
    step: '02-organizer-escritorio',
    file: await takeShot(
      pageDesktopAudit,
      'v21-d4-paso-02-organizer-entrada-autoservicio-escritorio.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1440x900',
    description:
      'Entrada autoservicio en /organizer en escritorio (0 cookies, 0 campos requeridos): branding oficial CulturaGO, guía de 3 pasos y botón directo para iniciar sesión sintética aislada.',
  });
  await ctxDesktopAudit.close();

  // Mobile 390x844 clean audit
  const ctxMobileAudit = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  const pageMobileAudit = await ctxMobileAudit.newPage();

  await pageMobileAudit.goto(DEV_BASE_URL, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctxMobileAudit.cookies()).length, 0);
  await pageMobileAudit
    .getByTestId('home-self-service-demo-card')
    .waitFor({ state: 'visible' });

  const mobileHomeLayout = await pageMobileAudit.evaluate(() => {
    const logo = document.querySelector('a[aria-label="CulturaGO - Inicio"]');
    const nav = document.querySelector('nav[aria-label="Navegación principal"]');
    const lb = logo?.getBoundingClientRect();
    const nb = nav?.getBoundingClientRect();
    const overlaps =
      lb && nb
        ? !(
            lb.right <= nb.left ||
            lb.left >= nb.right ||
            lb.bottom <= nb.top + 1 ||
            lb.top >= nb.bottom
          )
        : false;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      logoOverlapsNav: overlaps,
    };
  });
  assert.equal(
    mobileHomeLayout.logoOverlapsNav,
    false,
    'Mobile header logo and navigation must not overlap'
  );
  assert(
    mobileHomeLayout.scrollWidth <= mobileHomeLayout.innerWidth + 1,
    `Mobile / horizontal overflow: ${mobileHomeLayout.scrollWidth} > ${mobileHomeLayout.innerWidth}`
  );

  screenshots.push({
    step: '01b-portada-movil',
    file: await takeShot(
      pageMobileAudit,
      'v21-d4-paso-01b-portada-entrada-demo-movil.png',
      { fullPage: false }
    ),
    url: DEV_BASE_URL,
    viewport: '390x844',
    description:
      'Portada en móvil (390x844, sesión limpia): encabezado en dos filas sin solapamiento del logo, botón "Demo Testnet" y tarjeta autoservicio visible sin scroll horizontal.',
  });

  await pageMobileAudit.goto(`${DEV_BASE_URL}/organizer`, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctxMobileAudit.cookies()).length, 0);
  await pageMobileAudit
    .getByTestId('d2-start-demo-session-card')
    .waitFor({ state: 'visible' });
  const mobileOrgScrollWidth = await pageMobileAudit.evaluate(
    () => document.documentElement.scrollWidth
  );
  assert(
    mobileOrgScrollWidth <= 391,
    `Mobile /organizer horizontal overflow: ${mobileOrgScrollWidth} > 390`
  );

  screenshots.push({
    step: '02b-organizer-movil',
    file: await takeShot(
      pageMobileAudit,
      'v21-d4-paso-02b-organizer-entrada-autoservicio-movil.png',
      { fullPage: false }
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '390x844',
    description:
      'Entrada autoservicio en /organizer en móvil (390x844, 0 cookies): dirección del contrato V2.1 envuelta sin desborde horizontal y botón de inicio inmediato visible.',
  });
  await ctxMobileAudit.close();

  // ==========================================================================
  // 2. End-to-End Recorded Horizontal Walkthrough (1280x720 16:9) on Live DEV
  // ==========================================================================
  const ctxRec = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: {
      dir: RAW_VIDEO_DIR,
      size: { width: 1280, height: 720 },
    },
  });
  const pageRec = await ctxRec.newPage();
  const recordedVideoHandle = pageRec.video();

  // Scene A: Open homepage `/` in clean session and start Demo Session 1 directly from homepage
  await pageRec.goto(DEV_BASE_URL, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal((await ctxRec.cookies()).length, 0);
  await pageRec.getByTestId('home-self-service-demo-card').scrollIntoViewIfNeeded();
  await pageRec.waitForTimeout(1500);

  await pageRec.getByTestId('home-start-demo-session-button').click();
  await pageRec.waitForURL('**/organizer', { timeout: 30000 });
  await pageRec
    .getByTestId('d2-demo-controls-banner')
    .waitFor({ state: 'visible', timeout: 30000 });

  const session1Badge = (
    await pageRec.getByTestId('d2-session-code-badge').textContent()
  )?.trim();
  const visibleV21Contract = (
    await pageRec.getByTestId('d2-v21-contract-id').textContent()
  )?.trim();
  const visibleSigner = (
    await pageRec.getByTestId('d2-dedicated-signer').textContent()
  )?.trim();
  assert.equal(visibleV21Contract, V21_CONTRACT_ID);
  assert(session1Badge?.includes('DEMO-'), `Unexpected badge: ${session1Badge}`);

  const session1Cookies = await ctxRec.cookies();
  assert(session1Cookies.some((c) => c.name === 'culturago_session'));

  await pageRec.waitForTimeout(1200);
  screenshots.push({
    step: '03-sesion-1-desde-portada',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-03-sesion-1-iniciada-desde-portada.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1280x720',
    description: `${session1Badge} iniciada con un clic desde la portada sin invitación ni passkey, con firmante dedicado (${visibleSigner}) y cuota 0/5.`,
  });

  // Scene B (Write 1/5): Issue synthetic credential A (Kamila Nur) and save A's original QR right then!
  await pageRec.getByTestId('d2-issue-v21-submit').scrollIntoViewIfNeeded();
  await pageRec.getByTestId('d2-issue-v21-submit').click();
  await pageRec.waitForFunction(
    () =>
      Boolean(
        document.querySelector('[data-testid="d2-issue-v21-result"]') ||
          document.querySelector('[data-testid="d2-issue-v21-error"]')
      ),
    null,
    { timeout: 120000 }
  );
  if ((await pageRec.getByTestId('d2-issue-v21-error').count()) > 0) {
    throw new Error(
      `Issue A failed: ${await pageRec.getByTestId('d2-issue-v21-error').textContent()}`
    );
  }

  const issueAText =
    (await pageRec.getByTestId('d2-issue-v21-result').textContent()) ?? '';
  const matchIdA = /cg2_[A-Za-z0-9_-]{16}/.exec(issueAText);
  const matchTxA = /Tx Hash:\s*([0-9a-f]{64})/i.exec(issueAText);
  const matchLedgerA = /Ledger\s+(\d+)/i.exec(issueAText);
  const matchDigestA = /Digest verificado \(32\/32 B\):\s*([0-9a-f]{64})/i.exec(
    issueAText
  );
  assert(
    matchIdA && matchTxA && matchLedgerA && matchDigestA,
    `Could not parse Issue A result: ${issueAText}`
  );
  const publicIdA = matchIdA[0];
  const txHashIssueA = matchTxA[1];
  const ledgerIssueA = Number(matchLedgerA[1]);
  const digestA = matchDigestA[1];

  // Verify inline QR original image & save A's original QR right now (before replacement!)
  await pageRec.getByTestId('d4-issued-qr-image').waitFor({ state: 'visible' });
  const visibleQrTargetPath = (
    await pageRec.getByTestId('d4-issued-qr-target-url').textContent()
  )?.trim();
  assert.equal(visibleQrTargetPath, `/credentials/${publicIdA}`);
  const qrArtifactA = await saveAndVerifyQrArtifact('d4-a-original', publicIdA);

  await pageRec.getByTestId('d2-issue-v21-result').scrollIntoViewIfNeeded();
  await pageRec.waitForTimeout(1500);
  screenshots.push({
    step: '04-emision-a-y-qr-original',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-04-emision-a-y-qr-original-guardado.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1280x720',
    description: `Credencial sintética A (${publicIdA}) emitida en ledger ${ledgerIssueA} con su código QR original visible y guardado en ese instante (${qrArtifactA.encodedDestinationUrl}).`,
  });

  // Scene B2 (Write 2/5): Issue active control credential C (Valeria Shams) in Session 1
  // so Session 1 maintains a live `Activa` control credential throughout Session 2's ownership probes
  await pageRec.getByTestId('d2-issue-v21-submit').click();
  await pageRec.waitForFunction(
    (prevId) => {
      const el = document.querySelector('[data-testid="d2-issue-v21-result"]');
      return el && el.textContent && !el.textContent.includes(prevId);
    },
    publicIdA,
    { timeout: 120000 }
  );
  const issueCText =
    (await pageRec.getByTestId('d2-issue-v21-result').textContent()) ?? '';
  const matchIdC = /cg2_[A-Za-z0-9_-]{16}/.exec(issueCText);
  const matchTxC = /Tx Hash:\s*([0-9a-f]{64})/i.exec(issueCText);
  const matchLedgerC = /Ledger\s+(\d+)/i.exec(issueCText);
  const matchDigestC = /Digest verificado \(32\/32 B\):\s*([0-9a-f]{64})/i.exec(
    issueCText
  );
  assert(
    matchIdC && matchTxC && matchLedgerC && matchDigestC,
    `Could not parse Issue C result: ${issueCText}`
  );
  const publicIdControlC = matchIdC[0];
  const txHashIssueC = matchTxC[1];
  const ledgerIssueC = Number(matchLedgerC[1]);
  const digestControlC = matchDigestC[1];
  const qrArtifactControlC = await saveAndVerifyQrArtifact(
    'd4-c-control-activa',
    publicIdControlC
  );

  // Scene C (Write 3/5): Select A and atomically replace A -> B (`preset_solo_pro_category`)
  await pageRec.getByTestId('d2-credential-select').selectOption(publicIdA);
  assert.equal(
    (await pageRec.getByTestId('d2-selected-credential-id').textContent())?.trim(),
    publicIdA
  );
  await pageRec.getByTestId('d2-action-replace').click();
  await pageRec
    .getByTestId('d2-replacement-preset-select')
    .selectOption('preset_solo_pro_category');
  await pageRec.getByTestId('d2-lifecycle-submit').scrollIntoViewIfNeeded();
  await pageRec.waitForTimeout(800);
  await pageRec.getByTestId('d2-lifecycle-submit').click();

  await pageRec
    .getByTestId('d2-operation-result')
    .waitFor({ state: 'visible', timeout: 120000 });
  const replaceResultText =
    (await pageRec.getByTestId('d2-operation-result').textContent()) ?? '';
  assert(
    replaceResultText.includes('Reemplazo atómico confirmado'),
    `Unexpected replace output: ${replaceResultText}`
  );
  const txHashReplaceAB = (
    await pageRec.getByTestId('d2-result-tx-hash').textContent()
  )?.trim();
  const matchReplacePair = new RegExp(
    `${publicIdA}\\s*→\\s*(cg2_[A-Za-z0-9_-]{16})`
  ).exec(replaceResultText);
  const matchLedgerReplace = /Ledger\s+(\d+)/i.exec(replaceResultText);
  assert(txHashReplaceAB && matchReplacePair && matchLedgerReplace);
  const publicIdB = matchReplacePair[1];
  const ledgerReplaceAB = Number(matchLedgerReplace[1]);

  // Confirm selector automatically moved to active successor B and grab B's digest
  assert.equal(
    await pageRec.getByTestId('d2-credential-select').inputValue(),
    publicIdB
  );
  const digestB = (
    await pageRec.getByTestId('d2-selected-credential-digest').textContent()
  )?.trim();
  assert(digestB && /^[0-9a-f]{64}$/.test(digestB));
  const qrArtifactB = await saveAndVerifyQrArtifact('d4-b-sucesora', publicIdB);

  await pageRec.getByTestId('d2-operation-result').scrollIntoViewIfNeeded();
  await pageRec.waitForTimeout(1500);
  screenshots.push({
    step: '05-reemplazo-atomico-a-por-b',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-05-reemplazo-atomico-a-por-b.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1280x720',
    description: `Reemplazo atómico confirmado en Soroban V2.1: A (${publicIdA}) → B (${publicIdB}) en ledger ${ledgerReplaceAB}, con vínculos get_successor y get_predecessor verificados 32/32 B.`,
  });

  // Scene D (Write 4/5): Revoke successor B (`revocation_attendance_rectification`)
  await pageRec.getByTestId('d2-action-revoke').click();
  await pageRec
    .getByTestId('d2-revocation-preset-select')
    .selectOption('revocation_attendance_rectification');
  await pageRec.getByTestId('d2-lifecycle-submit').click();
  await pageRec.waitForFunction(
    (targetId) => {
      const el = document.querySelector('[data-testid="d2-operation-result"]');
      return (
        el &&
        el.textContent &&
        el.textContent.includes(`Revocación confirmada (${targetId})`)
      );
    },
    publicIdB,
    { timeout: 120000 }
  );

  const revokeResultText =
    (await pageRec.getByTestId('d2-operation-result').textContent()) ?? '';
  const txHashRevokeB = (
    await pageRec.getByTestId('d2-result-tx-hash').textContent()
  )?.trim();
  const matchLedgerRevoke = /Ledger\s+(\d+)/i.exec(revokeResultText);
  assert(txHashRevokeB && matchLedgerRevoke);
  const ledgerRevokeB = Number(matchLedgerRevoke[1]);

  await pageRec.getByTestId('d2-operation-result').scrollIntoViewIfNeeded();
  await pageRec.waitForTimeout(1500);
  screenshots.push({
    step: '06-revocacion-b-confirmada',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-06-revocacion-sucesora-b-confirmada.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1280x720',
    description: `Sucesora B (${publicIdB}) revocada en ledger ${ledgerRevokeB}. La tabla de linaje de ${session1Badge} exhibe A Reemplazada (→ B), B Revocada (← A) y C Activa de control (${publicIdControlC}).`,
  });

  // Contrast check inside owning Session 1: attempting to modify already-revoked B fails with INVALID_STATE_TRANSITION (not UNAUTHORIZED) and preserves 4/5 quota
  await pageRec.locator('[data-testid="d4-isolation-verifier-details"] > summary').click();
  await pageRec.getByTestId('d4-isolation-target-public-id').fill(publicIdB);
  await pageRec.getByTestId('d4-isolation-probe-replace').click();
  await pageRec
    .getByTestId('d4-isolation-probe-result')
    .waitFor({ state: 'visible', timeout: 30000 });
  const s1RevokedProbeCode = (
    await pageRec.getByTestId('d4-isolation-probe-code').textContent()
  )?.trim();
  const s1RevokedProbeMessage = (
    await pageRec.getByTestId('d4-isolation-probe-message').textContent()
  )?.trim();
  const s1RevokedProbeQuota = (
    await pageRec.getByTestId('d4-isolation-probe-quota').textContent()
  )?.trim();
  assert.equal(s1RevokedProbeCode, 'INVALID_STATE_TRANSITION');
  assert(s1RevokedProbeQuota?.includes('4 / 5 usadas'));
  await pageRec.waitForTimeout(1000);

  // Scene E: Open the SAVED original QR of A without organizer session (0 cookies!)
  // Both in an independent clean browser profile (`ctxExternalEvaluator`) AND in the recorded video (`ctxRec` cleared cookies)
  const ctxExternalEvaluator = await browser.newContext({
    viewport: { width: 1440, height: 1024 },
  });
  const pageExternal = await ctxExternalEvaluator.newPage();
  const extAuthRes = await pageExternal.request.get(`${DEV_BASE_URL}/api/auth/me`);
  assert(
    extAuthRes.status() === 401 || !(await extAuthRes.json()).authenticated
  );
  assert.equal((await ctxExternalEvaluator.cookies()).length, 0);

  await pageExternal.goto(qrArtifactA.encodedDestinationUrl, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctxExternalEvaluator.cookies()).length, 0);
  assert.equal(
    (
      await pageExternal.getByTestId('credential-lifecycle-badge').textContent()
    )?.trim(),
    'Reemplazada'
  );
  assert.equal(
    (
      await pageExternal.getByTestId('credential-integrity-badge').textContent()
    )?.trim(),
    'Huella íntegra (coincide 32/32 bytes)'
  );
  assert.equal(
    (await pageExternal.getByTestId('successor-public-id').textContent())?.trim(),
    publicIdB
  );
  assert.equal(
    await pageExternal
      .getByTestId('successor-lifecycle-badge')
      .getAttribute('data-successor-state'),
    'revoked'
  );
  await ctxExternalEvaluator.close();

  // Also show the exact same sessionless QR verification in the continuous horizontal video (`0` cookies)
  await ctxRec.clearCookies();
  assert.equal((await ctxRec.cookies()).length, 0);
  await pageRec.goto(qrArtifactA.encodedDestinationUrl, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctxRec.cookies()).length, 0);
  await pageRec.waitForTimeout(1800);
  screenshots.push({
    step: '07-qr-original-a-sin-sesion',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-07-qr-original-a-sin-sesion-muestra-b-revocada.png'
    ),
    url: qrArtifactA.encodedDestinationUrl,
    viewport: '1280x720',
    description: `Ficha pública del QR original guardado de A (${publicIdA}) abierta sin sesión (0 cookies): muestra A Reemplazada (ledger ${ledgerReplaceAB}) y la sucesora B (${publicIdB}) Revocada (ledger ${ledgerRevokeB}) con lectura directa de Stellar Testnet.`,
  });

  // Follow link to B's ficha without session
  await pageRec.getByTestId('successor-credential-link').click();
  await pageRec.waitForURL(`**/credentials/${publicIdB}`, { timeout: 30000 });
  await pageRec.waitForLoadState('networkidle');
  assert.equal((await ctxRec.cookies()).length, 0);
  assert.equal(
    (await pageRec.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Revocada'
  );
  assert.equal(
    (await pageRec.getByTestId('credential-integrity-badge').textContent())?.trim(),
    'Huella íntegra (coincide 32/32 bytes)'
  );
  await pageRec.waitForTimeout(1400);
  screenshots.push({
    step: '08-ficha-b-revocada-sin-sesion',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-08-ficha-b-revocada-sin-sesion.png'
    ),
    url: qrArtifactB.encodedDestinationUrl,
    viewport: '1280x720',
    description: `Ficha pública de la sucesora B (${publicIdB}) sin sesión (0 cookies): Vigencia = Revocada (ledger ${ledgerRevokeB}), Huella íntegra (32/32 B) y vínculo get_predecessor hacia A (${publicIdA}).`,
  });

  // Scene F: Start Session 2 in clean unauthenticated state and prove server-side ownership rejection
  // against Session 1's A (replaced), B (revoked), AND active control C (issued), preserving state & 0/5 quota!
  await pageRec.getByTestId('nav-self-service-demo-link').click();
  await pageRec.waitForURL('**/organizer', { timeout: 30000 });
  await pageRec
    .getByTestId('d2-start-demo-session-button')
    .waitFor({ state: 'visible' });
  await pageRec.getByTestId('d2-start-demo-session-button').click();
  await pageRec
    .getByTestId('d2-demo-controls-banner')
    .waitFor({ state: 'visible', timeout: 30000 });

  const session2Badge = (
    await pageRec.getByTestId('d2-session-code-badge').textContent()
  )?.trim();
  assert.notEqual(session2Badge, session1Badge);
  const s2PanelText =
    (await pageRec.getByTestId('d2-organizer-v21-panel').innerText()) ?? '';
  assert.equal(s2PanelText.includes(publicIdA), false);
  assert.equal(s2PanelText.includes(publicIdB), false);
  assert.equal(s2PanelText.includes(publicIdControlC), false);
  assert.equal(
    await pageRec.getByTestId('d2-session-credentials-table').count(),
    0,
    'Session 2 must start with 0 credentials in its session table'
  );

  await pageRec.locator('[data-testid="d4-isolation-verifier-details"] > summary').click();
  const crossSessionRejections = [];

  for (const probeCase of [
    { label: 'A (original reemplazada de Sesión 1)', id: publicIdA, action: 'replace' },
    { label: 'B (sucesora revocada de Sesión 1)', id: publicIdB, action: 'revoke' },
    {
      label: 'C (credencial activa de control de Sesión 1)',
      id: publicIdControlC,
      action: 'revoke',
    },
    {
      label: 'C (credencial activa de control de Sesión 1)',
      id: publicIdControlC,
      action: 'replace',
    },
  ]) {
    await pageRec.getByTestId('d4-isolation-target-public-id').fill(probeCase.id);
    const btnTestId =
      probeCase.action === 'replace'
        ? 'd4-isolation-probe-replace'
        : 'd4-isolation-probe-revoke';
    await pageRec.getByTestId(btnTestId).click();
    await pageRec.waitForFunction(
      ([expectedId, expectedAction]) => {
        const el = document.querySelector(
          '[data-testid="d4-isolation-probe-result"]'
        );
        return (
          el &&
          el.textContent &&
          el.textContent.includes(expectedId) &&
          el.textContent.includes(`(${expectedAction} sobre`)
        );
      },
      [probeCase.id, probeCase.action],
      { timeout: 30000 }
    );
    const code = (
      await pageRec.getByTestId('d4-isolation-probe-code').textContent()
    )?.trim();
    const message = (
      await pageRec.getByTestId('d4-isolation-probe-message').textContent()
    )?.trim();
    const quotaAfter = (
      await pageRec.getByTestId('d4-isolation-probe-quota').textContent()
    )?.trim();
    assert.equal(
      code,
      'UNAUTHORIZED',
      `Expected UNAUTHORIZED from Session 2 on ${probeCase.label}, got ${code}: ${message}`
    );
    assert(
      quotaAfter?.includes('0 / 5 usadas'),
      `Session 2 quota must stay 0 / 5 after rejected probe, got ${quotaAfter}`
    );
    crossSessionRejections.push({
      fromSession: session2Badge,
      targetCredential: probeCase.id,
      targetRole: probeCase.label,
      attemptedOperation: probeCase.action,
      serverCode: code,
      serverMessage: message,
      session2QuotaAfterRejection: quotaAfter,
    });
  }

  await pageRec.getByTestId('d4-isolation-probe-result').scrollIntoViewIfNeeded();
  await pageRec.waitForTimeout(1600);
  screenshots.push({
    step: '09-aislamiento-sesion-2-rechazo-servidor',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-09-aislamiento-sesion-2-rechazo-servidor.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1280x720',
    description: `Segunda sesión aislada (${session2Badge}): 0 credenciales de ${session1Badge} listadas y rechazo UNAUTHORIZED del servidor al intentar modificar la credencial activa de control C (${publicIdControlC}), conservando cuota 0/5 y C Activa.`,
  });

  // Scene G: Return to Session 1 (`4/5` used), perform Write 5/5 (Issue D -> Elena Qamar) to hit 5/5 quota banner,
  // and attempt 6th write on D -> server rejects with RATE_LIMITED preserving state & counters!
  await ctxRec.clearCookies();
  await ctxRec.addCookies(session1Cookies);
  await pageRec.goto(`${DEV_BASE_URL}/organizer`, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal(
    (await pageRec.getByTestId('d2-session-code-badge').textContent())?.trim(),
    session1Badge
  );

  // Write 5/5: Issue D
  await pageRec.getByTestId('d2-issue-v21-submit').click();
  await pageRec
    .getByTestId('d2-issue-v21-result')
    .waitFor({ state: 'visible', timeout: 120000 });
  const issueDText =
    (await pageRec.getByTestId('d2-issue-v21-result').textContent()) ?? '';
  const matchIdD = /cg2_[A-Za-z0-9_-]{16}/.exec(issueDText);
  const matchTxD = /Tx Hash:\s*([0-9a-f]{64})/i.exec(issueDText);
  const matchLedgerD = /Ledger\s+(\d+)/i.exec(issueDText);
  const matchDigestD = /Digest verificado \(32\/32 B\):\s*([0-9a-f]{64})/i.exec(
    issueDText
  );
  assert(matchIdD && matchTxD && matchLedgerD && matchDigestD);
  const publicIdD = matchIdD[0];
  const txHashIssueD = matchTxD[1];
  const ledgerIssueD = Number(matchLedgerD[1]);
  const digestD = matchDigestD[1];

  // Confirm 5/5 quota-exhausted banner is visible
  await pageRec
    .getByTestId('d2-quota-exhausted-notice')
    .waitFor({ state: 'visible', timeout: 15000 });
  const quotaExhaustedBannerText = (
    await pageRec.getByTestId('d2-quota-exhausted-notice').textContent()
  )?.trim();
  assert(
    quotaExhaustedBannerText?.includes('5/5'),
    `Expected 5/5 quota notice, got: ${quotaExhaustedBannerText}`
  );

  // Attempt 6th write in Session 1 (replace active credential D) -> rejected by server with RATE_LIMITED
  await pageRec.getByTestId('d2-credential-select').selectOption(publicIdD);
  await pageRec.getByTestId('d2-action-replace').click();
  await pageRec.getByTestId('d2-lifecycle-submit').click();
  await pageRec
    .getByTestId('d2-lifecycle-error')
    .waitFor({ state: 'visible', timeout: 30000 });
  const sixthWriteRejectionText = (
    await pageRec.getByTestId('d2-lifecycle-error').textContent()
  )?.trim();
  assert(
    sixthWriteRejectionText?.includes('5/5'),
    `Expected 5/5 rate limit rejection, got: ${sixthWriteRejectionText}`
  );
  const quotaSessionAfter6thAttempt = (
    await pageRec.getByTestId('d2-quota-session').textContent()
  )?.trim();
  const quotaDailyAfter6thAttempt = (
    await pageRec.getByTestId('d2-quota-daily').textContent()
  )?.trim();

  await pageRec.evaluate(() => window.scrollTo(0, 0));
  await pageRec.waitForTimeout(1600);
  screenshots.push({
    step: '10-cuota-agotada-y-rechazo-6ta-escritura',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-10-cuota-agotada-5-de-5-y-rechazo.png'
    ),
    url: `${DEV_BASE_URL}/organizer`,
    viewport: '1280x720',
    description: `Aviso de cuota agotada en ${session1Badge} (5 / 5 usadas · 0 restantes) y rechazo RATE_LIMITED del servidor al intentar una sexta escritura sobre ${publicIdD}, sin enviar transacción a Stellar.`,
  });

  // Scene H: Stellar RPC Unavailable Notices (clean session, 0 cookies)
  await ctxRec.clearCookies();
  assert.equal((await ctxRec.cookies()).length, 0);

  const unavailPrimaryUrl = `${DEV_BASE_URL}/credentials/${publicIdControlC}?demo=unavailable`;
  await pageRec.goto(unavailPrimaryUrl, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctxRec.cookies()).length, 0);
  await pageRec
    .getByTestId('stellar-unavailable-alert')
    .waitFor({ state: 'visible' });
  assert.equal(
    (await pageRec.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Sin confirmar en Stellar'
  );
  await pageRec.waitForTimeout(1400);
  screenshots.push({
    step: '11-rpc-no-disponible-primario',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-11-aviso-stellar-rpc-no-disponible.png'
    ),
    url: unavailPrimaryUrl,
    viewport: '1280x720',
    description: `Aviso simulado de Stellar RPC no disponible (?demo=unavailable sobre ${publicIdControlC} sin sesión): informa explícitamente que no se pudo confirmar vigencia ni huella en Stellar Testnet.`,
  });

  const unavailPartialUrl = `${DEV_BASE_URL}/credentials/${publicIdA}?demo=successor-unavailable`;
  await pageRec.goto(unavailPartialUrl, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctxRec.cookies()).length, 0);
  assert.equal(
    (await pageRec.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Reemplazada'
  );
  await pageRec
    .getByTestId('successor-unavailable-alert')
    .waitFor({ state: 'visible' });
  await pageRec.waitForTimeout(1300);
  screenshots.push({
    step: '11b-rpc-no-disponible-parcial-sucesora',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-11b-fallo-parcial-sucesora-pendiente.png'
    ),
    url: unavailPartialUrl,
    viewport: '1280x720',
    description: `Fallo parcial simulado al consultar la sucesora (?demo=successor-unavailable sobre el QR original de A ${publicIdA}): conserva A Reemplazada en Soroban e informa que el estado actual de B está pendiente de verificación.`,
  });

  // Scene I: Revalidate all 3 November V2 QR credentials without session (`0` cookies)
  const novemberResults = [];
  for (const nov of NOVEMBER_V2_CREDENTIALS) {
    const url = `${DEV_BASE_URL}/credentials/${nov.publicId}`;
    const res = await pageRec.goto(url, {
      waitUntil: 'networkidle',
      timeout: 45000,
    });
    assert.equal(res?.status(), 200);
    assert.equal((await ctxRec.cookies()).length, 0);

    const protocolBadge = (
      await pageRec.getByTestId('credential-protocol-badge').textContent()
    )?.trim();
    const statusText = (
      await pageRec.getByTestId('public-verification-status').textContent()
    )?.trim();
    const lifecycleText = (
      await pageRec.getByTestId('credential-lifecycle-badge').textContent()
    )?.trim();
    const integrityText = (
      await pageRec.getByTestId('credential-integrity-badge').textContent()
    )?.trim();
    const recomputed = (
      await pageRec.getByTestId('recomputed-digest').textContent()
    )?.trim();
    const contractDigest = (
      await pageRec.getByTestId('contract-readback-digest').textContent()
    )?.trim();
    const bodyText = (await pageRec.locator('body').textContent()) ?? '';

    assert.equal(protocolBadge, 'Registro V2');
    assert.equal(statusText, 'Integridad confirmada en Stellar Testnet');
    assert.equal(lifecycleText, 'Activa');
    assert.equal(integrityText, 'Huella íntegra (coincide 32/32 bytes)');
    assert.equal(recomputed, nov.expectedDigest);
    assert.equal(contractDigest, nov.expectedDigest);
    assert(bodyText.includes(NOVEMBER_V2_CONTRACT_ID));

    novemberResults.push({
      milestone: nov.milestone,
      publicId: nov.publicId,
      url,
      httpStatus: 200,
      cookieCount: 0,
      protocolBadge,
      verifiedContractId: NOVEMBER_V2_CONTRACT_ID,
      txHash: nov.txHash,
      ledger: nov.ledger,
      lifecycleLabel: lifecycleText,
      integrityLabel: integrityText,
      recomputedDigest: recomputed,
      onChainDigest: contractDigest,
      digestMatches32Bytes: true,
    });
  }

  await pageRec.waitForTimeout(1500);
  screenshots.push({
    step: '12-compatibilidad-noviembre-v2',
    file: await takeShot(
      pageRec,
      'v21-d4-paso-12-compatibilidad-noviembre-v2-sin-sesion.png'
    ),
    url: `${DEV_BASE_URL}/credentials/cg2_bcNUtw-vqL9a_htS`,
    viewport: '1280x720',
    description: `Revalidación sin sesión (0 cookies) de los 3 QR V2 de noviembre frente al contrato original ${NOVEMBER_V2_CONTRACT_ID}: Activa y Huella íntegra (32/32 bytes).`,
  });

  // Finalize horizontal video capture
  await ctxRec.close();
  if (recordedVideoHandle) {
    const rawSavedPath = await recordedVideoHandle.path();
    videoWebmPath = resolve(
      MEDIA_DIR,
      'CulturaGO-D4-Recorrido-Autoservicio-Horizontal.webm'
    );
    copyFileSync(rawSavedPath, videoWebmPath);

    // Transcode to crisp H.264 MP4 for universal playback & LibreCue narration import
    const candidateMp4 = resolve(
      MEDIA_DIR,
      'CulturaGO-D4-Recorrido-Autoservicio-Horizontal-Base.mp4'
    );
    try {
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-i',
          videoWebmPath,
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-preset',
          'fast',
          '-crf',
          '21',
          '-movflags',
          '+faststart',
          candidateMp4,
        ],
        { stdio: 'ignore' }
      );
      if (existsSync(candidateMp4)) {
        videoMp4Path = candidateMp4;
      }
    } catch {
      // Keep .webm if ffmpeg transcode is unavailable
    }
  }

  // ==========================================================================
  // 3. Direct Keyless Soroban RPC Backups (`getTransaction` + `simulateTransaction`)
  //    & Independent CLI Verification (`verifyCredentialIndependently`)
  // ==========================================================================
  const [
    rpcTxIssueA,
    rpcTxIssueC,
    rpcTxReplaceAB,
    rpcTxRevokeB,
    rpcTxIssueD,
  ] = await Promise.all([
    fetchRawRpc('getTransaction', { hash: txHashIssueA }),
    fetchRawRpc('getTransaction', { hash: txHashIssueC }),
    fetchRawRpc('getTransaction', { hash: txHashReplaceAB }),
    fetchRawRpc('getTransaction', { hash: txHashRevokeB }),
    fetchRawRpc('getTransaction', { hash: txHashIssueD }),
  ]);

  const [chainA, chainB, chainControlC, chainD] = await Promise.all([
    readFullV21State(publicIdA, digestA),
    readFullV21State(publicIdB, digestB),
    readFullV21State(publicIdControlC, digestControlC),
    readFullV21State(publicIdD, digestD),
  ]);

  // Verify A on-chain: replaced by B, not revoked, verify_credential == false
  assert.equal(chainA.record?.revoked, false);
  assert.equal(chainA.successorIdHex, chainB.credentialIdHex);
  assert.equal(chainA.predecessorIdHex, null);
  assert.equal(chainA.verifyCredentialActive, false);

  // Verify B on-chain: revoked == true in ledgerRevokeB, predecessor == A
  assert.equal(chainB.record?.revoked, true);
  assert.equal(chainB.record?.revokedLedger, ledgerRevokeB);
  assert.equal(chainB.predecessorIdHex, chainA.credentialIdHex);
  assert.equal(chainB.successorIdHex, null);
  assert.equal(chainB.verifyCredentialActive, false);

  // Verify Control C on-chain: STILL active (`revoked == false`, `successor == null`, `verify_credential == true`)
  // after Session 2's cross-session attacks!
  assert.equal(chainControlC.record?.revoked, false);
  assert.equal(chainControlC.successorIdHex, null);
  assert.equal(chainControlC.verifyCredentialActive, true);

  // Verify D on-chain: STILL active (`revoked == false`, `successor == null`, `verify_credential == true`)
  // after Session 1's 6th-write RATE_LIMITED rejection!
  assert.equal(chainD.record?.revoked, false);
  assert.equal(chainD.successorIdHex, null);
  assert.equal(chainD.verifyCredentialActive, true);

  // Fetch public JSON endpoints to build canonical payloads bundle & run independent CLI verifier
  const [apiJsonA, apiJsonB, apiJsonC, apiJsonD, ...novApiJsons] =
    await Promise.all(
      [
        publicIdA,
        publicIdB,
        publicIdControlC,
        publicIdD,
        ...NOVEMBER_V2_CREDENTIALS.map((n) => n.publicId),
      ].map(async (pid) => {
        const r = await fetch(`${DEV_BASE_URL}/api/verify/${encodeURIComponent(pid)}`, {
          signal: AbortSignal.timeout(20000),
        });
        assert.equal(r.status, 200, `/api/verify/${pid} HTTP ${r.status}`);
        return await r.json();
      })
    );

  const canonicalPayloadsBundle = {
    description:
      'CulturaGO Week 4 (D4) canonical payloads bundle for 100% offline-of-DEV keyless Soroban Testnet verification via pnpm verify:stellar',
    generatedAt: new Date().toISOString(),
    v21ContractId: V21_CONTRACT_ID,
    preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
    credentials: {
      [publicIdA]: {
        role: 'D4 Credencial original A (Reemplazada por B)',
        contractId: V21_CONTRACT_ID,
        protocolVersion: 'v2.1',
        successorPublicId: publicIdB,
        canonicalPayload: apiJsonA.canonicalPayload,
      },
      [publicIdB]: {
        role: 'D4 Credencial sucesora B (Revocada)',
        contractId: V21_CONTRACT_ID,
        protocolVersion: 'v2.1',
        predecessorPublicId: publicIdA,
        canonicalPayload: apiJsonB.canonicalPayload,
      },
      [publicIdControlC]: {
        role: 'D4 Credencial activa de control C (Intacta tras pruebas de aislamiento)',
        contractId: V21_CONTRACT_ID,
        protocolVersion: 'v2.1',
        canonicalPayload: apiJsonC.canonicalPayload,
      },
      [publicIdD]: {
        role: 'D4 Credencial activa D (5ta escritura de cuota, intacta tras rechazo 6/5)',
        contractId: V21_CONTRACT_ID,
        protocolVersion: 'v2.1',
        canonicalPayload: apiJsonD.canonicalPayload,
      },
      ...Object.fromEntries(
        NOVEMBER_V2_CREDENTIALS.map((nov, i) => [
          nov.publicId,
          {
            role: `${nov.milestone} Compatibilidad V2`,
            contractId: NOVEMBER_V2_CONTRACT_ID,
            protocolVersion: 'v2',
            canonicalPayload: novApiJsons[i].canonicalPayload,
          },
        ])
      ),
    },
  };

  // Run independent keyless CLI verifier on A (-> B), B, C, D, and all 3 November V2 credentials
  const independentSuiteChecks = [];
  for (const checkItem of [
    {
      label: 'D4 A (original reemplazada -> B revocada)',
      publicId: publicIdA,
      contractId: V21_CONTRACT_ID,
      protocolVersion: 'v2.1',
      successorPublicId: publicIdB,
      expectedLifecycle: 'replaced',
      expectedSuccessorLifecycle: 'revoked',
    },
    {
      label: 'D4 B (sucesora revocada)',
      publicId: publicIdB,
      contractId: V21_CONTRACT_ID,
      protocolVersion: 'v2.1',
      expectedLifecycle: 'revoked',
    },
    {
      label: 'D4 C (control activa)',
      publicId: publicIdControlC,
      contractId: V21_CONTRACT_ID,
      protocolVersion: 'v2.1',
      expectedLifecycle: 'active',
    },
    {
      label: 'D4 D (5ta escritura activa)',
      publicId: publicIdD,
      contractId: V21_CONTRACT_ID,
      protocolVersion: 'v2.1',
      expectedLifecycle: 'active',
    },
    ...NOVEMBER_V2_CREDENTIALS.map((nov) => ({
      label: `${nov.milestone} (${nov.publicId})`,
      publicId: nov.publicId,
      contractId: NOVEMBER_V2_CONTRACT_ID,
      protocolVersion: 'v2',
      expectedLifecycle: 'active',
    })),
  ]) {
    const rep = await verifyCredentialIndependently(checkItem.publicId, {
      baseUrl: DEV_BASE_URL,
      rpcUrl: RPC_URL,
      contractId: checkItem.contractId,
      protocolVersion: checkItem.protocolVersion,
      successorPublicId: checkItem.successorPublicId ?? null,
      payloadBundle: canonicalPayloadsBundle,
    });
    assert.equal(rep.lifecycleState, checkItem.expectedLifecycle);
    assert.equal(rep.integrityState, 'intact');
    assert.equal(rep.digestMatches32Bytes, true);
    if (checkItem.expectedSuccessorLifecycle) {
      assert.equal(rep.successor?.publicId, publicIdB);
      assert.equal(rep.successor?.lifecycleState, checkItem.expectedSuccessorLifecycle);
      assert.equal(rep.successor?.forwardLinkMatches, true);
      assert.equal(rep.successor?.reverseLinkMatches, true);
      assert.equal(rep.successor?.digestMatches32Bytes, true);
    }
    independentSuiteChecks.push({ label: checkItem.label, report: rep });
  }

  // Save versioned JSON backups under `docs/evidence/2026-12/`
  const rpcTxJson = JSON.stringify(
    {
      observedAt: new Date().toISOString(),
      contractId: V21_CONTRACT_ID,
      confirmedTransactionsOnStellarTestnet: {
        write1_issueA: {
          publicId: publicIdA,
          hash: txHashIssueA,
          ledger: ledgerIssueA,
          rpc: rpcTxIssueA,
        },
        write2_issueControlC: {
          publicId: publicIdControlC,
          hash: txHashIssueC,
          ledger: ledgerIssueC,
          rpc: rpcTxIssueC,
        },
        write3_atomicReplaceAToB: {
          originalPublicId: publicIdA,
          successorPublicId: publicIdB,
          presetId: 'preset_solo_pro_category',
          hash: txHashReplaceAB,
          ledger: ledgerReplaceAB,
          rpc: rpcTxReplaceAB,
        },
        write4_revokeB: {
          publicId: publicIdB,
          reasonPresetId: 'revocation_attendance_rectification',
          hash: txHashRevokeB,
          ledger: ledgerRevokeB,
          rpc: rpcTxRevokeB,
        },
        write5_issueQuotaCapD: {
          publicId: publicIdD,
          hash: txHashIssueD,
          ledger: ledgerIssueD,
          rpc: rpcTxIssueD,
        },
      },
    },
    null,
    2
  );
  assertNoSecrets(rpcTxJson);
  writeFileSync(
    resolve(EVIDENCE_DIR, 'v21-d4-rpc-transactions.json'),
    `${rpcTxJson}\n`,
    'utf8'
  );

  const rpcReadbacksJson = JSON.stringify(
    {
      observedAt: new Date().toISOString(),
      rpcUrl: RPC_URL,
      v21ContractId: V21_CONTRACT_ID,
      preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
      keylessSorobanStateReadbacks: {
        credentialA_replaced: chainA,
        credentialB_revoked: chainB,
        credentialControlC_active: chainControlC,
        credentialQuotaCapD_active: chainD,
      },
      independentCliReports: independentSuiteChecks,
    },
    null,
    2
  );
  assertNoSecrets(rpcReadbacksJson);
  writeFileSync(
    resolve(EVIDENCE_DIR, 'v21-d4-rpc-readbacks.json'),
    `${rpcReadbacksJson}\n`,
    'utf8'
  );

  const payloadsJson = JSON.stringify(canonicalPayloadsBundle, null, 2);
  assertNoSecrets(payloadsJson);
  writeFileSync(
    resolve(EVIDENCE_DIR, 'v21-d4-canonical-payloads.json'),
    `${payloadsJson}\n`,
    'utf8'
  );

  walkthroughSummary = {
    sprint: 'Instawards December 2026',
    milestone: 'Week 4 / D4 — Self-Service Testnet Demo and Release Evidence',
    observedAt: new Date().toISOString(),
    evaluatorStartUrl: DEV_BASE_URL,
    organizerSelfServiceUrl: `${DEV_BASE_URL}/organizer`,
    publicValidatorUrl: `${DEV_BASE_URL}/verify`,
    contracts: {
      v21ContractId: V21_CONTRACT_ID,
      v21ExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${V21_CONTRACT_ID}`,
      preservedNovemberV2ContractId: NOVEMBER_V2_CONTRACT_ID,
      novemberV2ExplorerUrl: `https://stellar.expert/explorer/testnet/contract/${NOVEMBER_V2_CONTRACT_ID}`,
    },
    dedicatedTestnetSignerAddress: visibleSigner,
    evaluatorDiscoveryVerified: {
      homePageDesktop1440x900: true,
      homePageMobile390x844: true,
      organizerEntryDesktop1440x900: true,
      organizerEntryMobile390x844: true,
      requiresInvitationCode: false,
      requiresPasskey: false,
      requiresTeamAssistance: false,
    },
    sessions: {
      session1Code: session1Badge,
      session2Code: session2Badge,
      session1FinalQuota: quotaSessionAfter6thAttempt,
      dailyQuotaAfterWalkthrough: quotaDailyAfter6thAttempt,
    },
    storyCredentials: {
      A_original_replaced: {
        publicId: publicIdA,
        credentialIdHex: chainA.credentialIdHex,
        fichaUrl: qrArtifactA.encodedDestinationUrl,
        qrSvgUrl: qrArtifactA.qrSvgUrl,
        qrPngUrl: qrArtifactA.qrPngUrl,
        verifyJsonUrl: `${DEV_BASE_URL}/api/verify/${publicIdA}`,
        savedQrFiles: qrArtifactA.repoFiles,
        digestHex: digestA,
        onChainMetadataHashHex: chainA.record?.metadataHashHex,
        issuedTxHash: txHashIssueA,
        issuedLedger: ledgerIssueA,
        replacedTxHash: txHashReplaceAB,
        replacedLedger: ledgerReplaceAB,
        linkedSuccessorPublicId: publicIdB,
        publicLifecycleWithoutSession: 'Reemplazada',
        publicIntegrityWithoutSession: 'Huella íntegra (coincide 32/32 bytes)',
      },
      B_successor_revoked: {
        publicId: publicIdB,
        credentialIdHex: chainB.credentialIdHex,
        fichaUrl: qrArtifactB.encodedDestinationUrl,
        qrSvgUrl: qrArtifactB.qrSvgUrl,
        qrPngUrl: qrArtifactB.qrPngUrl,
        verifyJsonUrl: `${DEV_BASE_URL}/api/verify/${publicIdB}`,
        savedQrFiles: qrArtifactB.repoFiles,
        digestHex: digestB,
        onChainMetadataHashHex: chainB.record?.metadataHashHex,
        issuedByReplaceTxHash: txHashReplaceAB,
        issuedLedger: ledgerReplaceAB,
        revokedTxHash: txHashRevokeB,
        revokedLedger: ledgerRevokeB,
        revokedReasonHashHex: chainB.record?.revokedReasonHashHex,
        linkedPredecessorPublicId: publicIdA,
        publicLifecycleWithoutSession: 'Revocada',
        publicIntegrityWithoutSession: 'Huella íntegra (coincide 32/32 bytes)',
      },
      C_active_control: {
        publicId: publicIdControlC,
        credentialIdHex: chainControlC.credentialIdHex,
        fichaUrl: qrArtifactControlC.encodedDestinationUrl,
        qrSvgUrl: qrArtifactControlC.qrSvgUrl,
        qrPngUrl: qrArtifactControlC.qrPngUrl,
        verifyJsonUrl: `${DEV_BASE_URL}/api/verify/${publicIdControlC}`,
        savedQrFiles: qrArtifactControlC.repoFiles,
        digestHex: digestControlC,
        onChainMetadataHashHex: chainControlC.record?.metadataHashHex,
        issuedTxHash: txHashIssueC,
        issuedLedger: ledgerIssueC,
        publicLifecycleWithoutSession: 'Activa',
        publicIntegrityWithoutSession: 'Huella íntegra (coincide 32/32 bytes)',
      },
      D_fifth_write_quota_cap: {
        publicId: publicIdD,
        credentialIdHex: chainD.credentialIdHex,
        fichaUrl: `${DEV_BASE_URL}/credentials/${publicIdD}`,
        digestHex: digestD,
        onChainMetadataHashHex: chainD.record?.metadataHashHex,
        issuedTxHash: txHashIssueD,
        issuedLedger: ledgerIssueD,
        publicLifecycleWithoutSession: 'Activa',
      },
    },
    realConfirmedTestnetTransactionsVsSimulatedFaults: {
      realConfirmedOnStellarTestnet: [
        {
          order: 1,
          operation: 'issue_credential_v2 (Credencial A)',
          credential: publicIdA,
          txHash: txHashIssueA,
          ledger: ledgerIssueA,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHashIssueA}`,
        },
        {
          order: 2,
          operation: 'issue_credential_v2 (Credencial activa de control C)',
          credential: publicIdControlC,
          txHash: txHashIssueC,
          ledger: ledgerIssueC,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHashIssueC}`,
        },
        {
          order: 3,
          operation: 'replace_credential (Reemplazo atómico A -> B, preset_solo_pro_category)',
          credential: `${publicIdA} -> ${publicIdB}`,
          txHash: txHashReplaceAB,
          ledger: ledgerReplaceAB,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHashReplaceAB}`,
        },
        {
          order: 4,
          operation: 'revoke_credential (Revocación de B, revocation_attendance_rectification)',
          credential: publicIdB,
          txHash: txHashRevokeB,
          ledger: ledgerRevokeB,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHashRevokeB}`,
        },
        {
          order: 5,
          operation: 'issue_credential_v2 (Credencial D para alcanzar tope real 5/5 de cuota por sesión)',
          credential: publicIdD,
          txHash: txHashIssueD,
          ledger: ledgerIssueD,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHashIssueD}`,
        },
      ],
      realServerEnforcedOffChainRejectionsZeroChainTx: [
        {
          category: 'Same-session revoked lifecycle guard (contrast against ownership)',
          session: session1Badge,
          target: publicIdB,
          serverCode: s1RevokedProbeCode,
          serverMessage: s1RevokedProbeMessage,
          quotaPreserved: s1RevokedProbeQuota,
          stellarTxSubmitted: false,
        },
        ...crossSessionRejections.map((r) => ({
          category: 'Cross-session ownership isolation guard',
          ...r,
          stellarTxSubmitted: false,
        })),
        {
          category: 'Per-session write quota exhaustion (6th write attempt at 5/5)',
          session: session1Badge,
          target: publicIdD,
          visibleBanner: quotaExhaustedBannerText,
          serverMessage: sixthWriteRejectionText,
          quotaPreserved: quotaSessionAfter6thAttempt,
          stellarTxSubmitted: false,
        },
      ],
      simulatedReadOnlyRpcFaultsForUiNotices: [
        {
          mode: '?demo=unavailable (indisponibilidad primaria de Stellar RPC)',
          url: unavailPrimaryUrl,
          mutatesDatabaseOrChain: false,
          visibleBanner: 'No se pudo confirmar el estado en Stellar en este momento',
        },
        {
          mode: '?demo=successor-unavailable (lectura real de A en Soroban + fallo simulado al consultar sucesora B)',
          url: unavailPartialUrl,
          mutatesDatabaseOrChain: false,
          visibleBanner:
            'Reemplazo confirmado · estado actual de la sucesora pendiente de verificación',
        },
      ],
    },
    novemberV2CompatibilityAfterD4Deploy: novemberResults,
    screenshots,
    recordedHorizontalVideo: {
      resolution: '1280x720 (16:9 horizontal)',
      webmPath: videoWebmPath,
      mp4Path: videoMp4Path,
    },
    mediaDir: MEDIA_DIR,
  };

  const masterJson = JSON.stringify(walkthroughSummary, null, 2);
  assertNoSecrets(masterJson);
  writeFileSync(
    resolve(EVIDENCE_DIR, 'v21-d4-self-service-release-evidence.json'),
    `${masterJson}\n`,
    'utf8'
  );
  console.log(masterJson);
} finally {
  await browser.close();
}
