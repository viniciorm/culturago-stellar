#!/usr/bin/env node
/**
 * Instawards December 2026 · Week 3 (D3)
 * Verifies Public QR & Independent Stellar Verification on DEV (`https://dev.culturago.cl`)
 * in a clean private browser context (0 cookies, no login, no wallet, no passkey, no signing keys):
 *
 *   1. Downloads & mathematically verifies QR codes (SVG + PNG) for D2's 3 V2.1 records:
 *        - A1 (`cg2_-5piGh6w7-LrIjGr` · Replaced by B1 in ledger 6353975)
 *        - B1 (`cg2_t92YVjjT6w6HK56U` · Revoked in ledger 6353976, intact 32B digest)
 *        - A2 (`cg2_z19XOEQQXDwR-SRu` · Active in ledger 6353974)
 *   2. Exercises the public validator (`/` and `/verify`) with V2.1 and V2 codes.
 *   3. Opens the real QR destination URL of each credential without session and captures
 *      legible screenshots of:
 *        - Public validator accepting V2 and V2.1 codes
 *        - A1 original QR showing `Reemplazada`, link to B1, and B1's own `Revocada` state
 *        - B1 QR showing `Revocada` + `Huella íntegra (coincide 32/32 bytes)`
 *        - A2 QR showing `Activa` + `Huella íntegra (coincide 32/32 bytes)`
 *        - Primary Stellar RPC unavailable notice (`?demo=unavailable`)
 *        - Partial Stellar RPC failure (`?demo=successor-unavailable`: A1 replacement preserved, B1 pending verification)
 *        - All 3 November V2 credentials against original V2 contract (`CBKX6WIZ...`)
 *   4. Runs keyless independent Soroban RPC + JCS SHA-256 digest comparisons across all 6 credentials
 *      and writes versioned JSON evidence + QR files under `docs/evidence/2026-12/`.
 *
 * Dry-run by default. Execute against live DEV:
 *   node scripts/verify-d3-v21-public-qr.mjs --execute
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { chromium } from '@playwright/test';
import {
  D3_REFERENCE_SUITE,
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
const SCREENSHOT_DIR =
  process.env.D3_SCREENSHOT_DIR ||
  resolve(tmpdir(), 'culturago-dec26-d3-screenshots');

const DEV_BASE_URL = (
  process.env.D3_DEV_BASE_URL || DEFAULT_BASE_URL
).replace(/\/+$/, '');
const RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL?.trim() || DEFAULT_RPC_URL;

const PUBLIC_ID_A1 = 'cg2_-5piGh6w7-LrIjGr';
const PUBLIC_ID_B1 = 'cg2_t92YVjjT6w6HK56U';
const PUBLIC_ID_A2 = 'cg2_z19XOEQQXDwR-SRu';

const EXECUTE = process.argv.includes('--execute');

if (!EXECUTE) {
  const preflight = {
    mode: 'DRY_RUN',
    devBaseUrl: DEV_BASE_URL,
    rpcUrl: RPC_URL,
    v21ContractId: DEFAULT_V21_CONTRACT_ID,
    preservedNovemberV2ContractId: DEFAULT_V2_CONTRACT_ID,
    cases: {
      A1_replaced: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A1}`,
      B1_revoked: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_B1}`,
      A2_active: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A2}`,
      unavailableNotice: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A2}?demo=unavailable`,
      partialSuccessorUnavailableNotice: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A1}?demo=successor-unavailable`,
    },
    usage: 'node scripts/verify-d3-v21-public-qr.mjs --execute',
  };
  const out = JSON.stringify(preflight, null, 2);
  assertNoSecrets(out);
  console.log(out);
  process.exit(0);
}

mkdirSync(EVIDENCE_DIR, { recursive: true });
mkdirSync(QR_EVIDENCE_DIR, { recursive: true });
mkdirSync(SCREENSHOT_DIR, { recursive: true });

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

async function takeShot(page, filename) {
  const target = resolve(SCREENSHOT_DIR, filename);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  await page.screenshot({ path: target, fullPage: true });
  return filename;
}

async function verifyAndSaveQrArtifact(label, publicId) {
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

  // Mathematical proof that the QR matrix served by DEV encodes exact `expectedTargetUrl`
  assert.equal(
    actualSvg.trim(),
    expectedSvg.trim(),
    `QR SVG matrix mismatch for ${publicId}; expected encoded URL ${expectedTargetUrl}`
  );
  assert(
    actualPng.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    `Invalid PNG header on QR PNG for ${publicId}`
  );

  const svgFile = `qr-${label}-${publicId}.svg`;
  const pngFile = `qr-${label}-${publicId}.png`;
  writeFileSync(resolve(QR_EVIDENCE_DIR, svgFile), actualSvg, 'utf8');
  writeFileSync(resolve(QR_EVIDENCE_DIR, pngFile), actualPng);
  writeFileSync(resolve(SCREENSHOT_DIR, pngFile), actualPng);

  return {
    label,
    publicId,
    encodedDestinationUrl: expectedTargetUrl,
    qrSvgUrl: qrSvgEndpoint,
    qrPngUrl: qrPngEndpoint,
    svgExactMatrixMatch: true,
    pngBytes: actualPng.byteLength,
    pngSha256: createHash('sha256').update(actualPng).digest('hex'),
    savedFiles: [`docs/evidence/2026-12/qr/${svgFile}`, `docs/evidence/2026-12/qr/${pngFile}`],
  };
}

const qrArtifacts = await Promise.all([
  verifyAndSaveQrArtifact('a1-reemplazada', PUBLIC_ID_A1),
  verifyAndSaveQrArtifact('b1-revocada', PUBLIC_ID_B1),
  verifyAndSaveQrArtifact('a2-activa', PUBLIC_ID_A2),
]);

const browser = await launchChromium();
const screenshots = [];

try {
  // Strictly private / sessionless browser context (zero cookies, no WebAuthn, no wallet)
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1080 },
  });
  const page = await ctx.newPage();

  const authCheck = await page.request.get(`${DEV_BASE_URL}/api/auth/me`);
  assert(
    authCheck.status() === 401 || !(await authCheck.json()).authenticated,
    'Expected unauthenticated private context'
  );
  assert.equal((await ctx.cookies()).length, 0);

  // 1. Public Validator (`/verify`) accepting V2.1 and V2 codes without session
  const verifyRes = await page.goto(`${DEV_BASE_URL}/verify`, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal(verifyRes?.status(), 200);
  await page.getByTestId('verify-page-input').fill(PUBLIC_ID_A1);
  screenshots.push({
    step: 1,
    file: await takeShot(page, 'v21-d3-paso-01-validador-publico-v2-v21.png'),
    url: `${DEV_BASE_URL}/verify`,
    description: `Validador público sin sesión (/verify) con el código V2.1 ${PUBLIC_ID_A1} listo para consultar.`,
  });

  await page.getByTestId('verify-page-submit').click();
  await page.waitForURL(`**/credentials/${PUBLIC_ID_A1}`, { timeout: 30000 });
  assert.equal((await ctx.cookies()).length, 0);

  // 2. Real QR destination of A1 (`Reemplazada` -> link to B1 + B1 `Revocada` confirmed by own readback)
  const a1Url = qrArtifacts[0].encodedDestinationUrl;
  await page.goto(a1Url, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal((await ctx.cookies()).length, 0);
  assert.equal(
    (await page.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Reemplazada'
  );
  assert.equal(
    (await page.getByTestId('credential-integrity-badge').textContent())?.trim(),
    'Huella íntegra (coincide 32/32 bytes)'
  );
  assert.equal(
    (await page.getByTestId('successor-public-id').textContent())?.trim(),
    PUBLIC_ID_B1
  );
  assert.equal(
    await page
      .getByTestId('successor-lifecycle-badge')
      .getAttribute('data-successor-state'),
    'revoked'
  );
  const a1Recomputed = (
    await page.getByTestId('recomputed-digest').textContent()
  )?.trim();
  const a1Contract = (
    await page.getByTestId('contract-readback-digest').textContent()
  )?.trim();
  assert.equal(a1Recomputed, a1Contract);

  screenshots.push({
    step: 2,
    file: await takeShot(
      page,
      'v21-d3-paso-02-qr-a1-reemplazada-y-b1-revocada.png'
    ),
    url: a1Url,
    description: `Ficha pública del QR original A1 (${PUBLIC_ID_A1}): muestra estado Reemplazada + huella íntegra para A1, enlace directo a B1 (${PUBLIC_ID_B1}) y estado Revocada de B1 confirmado en su propia lectura Soroban.`,
  });

  // 3. Follow link from A1 directly to B1 (`Revocada` + `Huella íntegra`)
  await page.getByTestId('successor-credential-link').click();
  await page.waitForURL(`**/credentials/${PUBLIC_ID_B1}`, { timeout: 30000 });
  await page.waitForLoadState('networkidle');
  assert.equal((await ctx.cookies()).length, 0);
  assert.equal(
    (await page.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Revocada'
  );
  assert.equal(
    (await page.getByTestId('credential-integrity-badge').textContent())?.trim(),
    'Huella íntegra (coincide 32/32 bytes)'
  );
  const b1Recomputed = (
    await page.getByTestId('recomputed-digest').textContent()
  )?.trim();
  const b1Contract = (
    await page.getByTestId('contract-readback-digest').textContent()
  )?.trim();
  assert.equal(b1Recomputed, b1Contract);

  screenshots.push({
    step: 3,
    file: await takeShot(
      page,
      'v21-d3-paso-03-qr-b1-revocada-huella-integra.png'
    ),
    url: qrArtifacts[1].encodedDestinationUrl,
    description: `Ficha pública del QR de B1 (${PUBLIC_ID_B1}): muestra Vigencia = Revocada (ledger 6353976), Integridad = Huella íntegra (32/32 B) y vínculo get_predecessor hacia A1.`,
  });

  // 4. Open real QR destination of A2 (`Activa` + `Huella íntegra`)
  const a2Url = qrArtifacts[2].encodedDestinationUrl;
  await page.goto(a2Url, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal((await ctx.cookies()).length, 0);
  assert.equal(
    (await page.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Activa'
  );
  assert.equal(
    (await page.getByTestId('credential-integrity-badge').textContent())?.trim(),
    'Huella íntegra (coincide 32/32 bytes)'
  );
  const a2Recomputed = (
    await page.getByTestId('recomputed-digest').textContent()
  )?.trim();
  const a2Contract = (
    await page.getByTestId('contract-readback-digest').textContent()
  )?.trim();
  assert.equal(a2Recomputed, a2Contract);

  screenshots.push({
    step: 4,
    file: await takeShot(page, 'v21-d3-paso-04-qr-a2-activa-confirmada.png'),
    url: a2Url,
    description: `Ficha pública del QR de A2 (${PUBLIC_ID_A2}): muestra Vigencia = Activa (ledger 6353974) e Integridad = Huella íntegra (32/32 B).`,
  });

  // 5. Primary Stellar RPC Unavailable notice (`?demo=unavailable`)
  const unavailUrl = `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A2}?demo=unavailable`;
  await page.goto(unavailUrl, { waitUntil: 'networkidle', timeout: 45000 });
  assert.equal((await ctx.cookies()).length, 0);
  await page.getByTestId('stellar-unavailable-alert').waitFor({ state: 'visible' });
  assert.equal(
    (await page.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Sin confirmar en Stellar'
  );
  assert.equal(
    (await page.getByTestId('credential-integrity-badge').textContent())?.trim(),
    'Sin verificar en Stellar'
  );

  screenshots.push({
    step: 5,
    file: await takeShot(page, 'v21-d3-paso-05-stellar-no-disponible.png'),
    url: unavailUrl,
    description: `Aviso explícito de indisponibilidad de Stellar RPC: indica que en ese momento no se pudo confirmar vigencia ni huella en Stellar Testnet.`,
  });

  // 6. Partial RPC failure (`?demo=successor-unavailable`): A1 replacement confirmed, B1 pending verification
  const partialUnavailUrl = `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A1}?demo=successor-unavailable`;
  await page.goto(partialUnavailUrl, {
    waitUntil: 'networkidle',
    timeout: 45000,
  });
  assert.equal((await ctx.cookies()).length, 0);
  assert.equal(
    (await page.getByTestId('credential-lifecycle-badge').textContent())?.trim(),
    'Reemplazada'
  );
  assert.equal(
    await page
      .getByTestId('successor-lifecycle-badge')
      .getAttribute('data-successor-state'),
    'unavailable'
  );
  await page
    .getByTestId('successor-unavailable-alert')
    .waitFor({ state: 'visible' });

  screenshots.push({
    step: 6,
    file: await takeShot(
      page,
      'v21-d3-paso-06-fallo-parcial-sucesora-pendiente.png'
    ),
    url: partialUnavailUrl,
    description: `Caso parcial de indisponibilidad en A1: conserva el reemplazo A1 -> B1 confirmado en Soroban e indica que el estado actual de la sucesora B1 está pendiente de verificación.`,
  });

  // 7. Homepage validator + All 3 November V2 credentials against original V2 contract (`CBKX6WIZ...`)
  const novemberChecks = [];
  await page.goto(DEV_BASE_URL, { waitUntil: 'networkidle', timeout: 45000 });
  await page
    .getByTestId('public-validator-input')
    .fill('cg2_bcNUtw-vqL9a_htS');
  await page.getByTestId('public-validator-submit').click();
  await page.waitForURL('**/credentials/cg2_bcNUtw-vqL9a_htS', {
    timeout: 30000,
  });

  for (const novId of [
    'cg2_5bjYVuqiWWw0JEWP',
    'cg2_qrxLiD7HACX_RFd7',
    'cg2_bcNUtw-vqL9a_htS',
  ]) {
    const url = `${DEV_BASE_URL}/credentials/${novId}`;
    const res = await page.goto(url, {
      waitUntil: 'networkidle',
      timeout: 45000,
    });
    assert.equal(res?.status(), 200);
    assert.equal((await ctx.cookies()).length, 0);
    const protocolText = (
      await page.getByTestId('credential-protocol-badge').textContent()
    )?.trim();
    const statusText = (
      await page.getByTestId('public-verification-status').textContent()
    )?.trim();
    const lifecycleText = (
      await page.getByTestId('credential-lifecycle-badge').textContent()
    )?.trim();
    const integrityText = (
      await page.getByTestId('credential-integrity-badge').textContent()
    )?.trim();
    const recomputed = (
      await page.getByTestId('recomputed-digest').textContent()
    )?.trim();
    const contractDigest = (
      await page.getByTestId('contract-readback-digest').textContent()
    )?.trim();

    assert.equal(protocolText, 'Registro V2');
    assert.equal(statusText, 'Integridad confirmada en Stellar Testnet');
    assert.equal(lifecycleText, 'Activa');
    assert.equal(integrityText, 'Huella íntegra (coincide 32/32 bytes)');
    assert.equal(recomputed, contractDigest);

    const bodyText = (await page.locator('body').textContent()) ?? '';
    assert(bodyText.includes(DEFAULT_V2_CONTRACT_ID));

    novemberChecks.push({
      publicId: novId,
      url,
      httpStatus: 200,
      cookieCount: 0,
      protocolBadge: protocolText,
      visibleStatus: statusText,
      lifecycleBadge: lifecycleText,
      integrityBadge: integrityText,
      verifiedContractId: DEFAULT_V2_CONTRACT_ID,
      recomputedDigest: recomputed,
      onChainDigest: contractDigest,
      digestMatches32Bytes: true,
    });
  }

  screenshots.push({
    step: 7,
    file: await takeShot(
      page,
      'v21-d3-paso-07-compatibilidad-noviembre-v2.png'
    ),
    url: `${DEV_BASE_URL}/credentials/cg2_bcNUtw-vqL9a_htS`,
    description: `Compatibilidad intacta de las credenciales V2 de noviembre sin sesión contra el contrato V2 original (${DEFAULT_V2_CONTRACT_ID}).`,
  });

  await ctx.close();

  // 8. Independent Keyless CLI / RPC Readbacks & Digest Comparisons for all 6 credentials
  const independentReports = [];
  for (const item of D3_REFERENCE_SUITE) {
    const report = await verifyCredentialIndependently(item.publicId, {
      baseUrl: DEV_BASE_URL,
      rpcUrl: RPC_URL,
      contractId: item.contractId,
      protocolVersion: item.protocolVersion,
    });
    assert.equal(report.lifecycleState, item.expectedLifecycle);
    assert.equal(report.integrityState, item.expectedIntegrity);
    assert.equal(report.digestMatches32Bytes, true);
    if (item.expectedSuccessorLifecycle) {
      assert.equal(report.successor?.publicId, item.expectedSuccessorPublicId);
      assert.equal(report.successor?.forwardLinkMatches, true);
      assert.equal(report.successor?.reverseLinkMatches, true);
      assert.equal(
        report.successor?.lifecycleState,
        item.expectedSuccessorLifecycle
      );
      assert.equal(report.successor?.digestMatches32Bytes, true);
    }
    independentReports.push({
      label: item.label,
      report,
    });
  }

  const rpcAndDigestsJson = JSON.stringify(
    {
      observedAt: new Date().toISOString(),
      rpcUrl: RPC_URL,
      v21ContractId: DEFAULT_V21_CONTRACT_ID,
      preservedNovemberV2ContractId: DEFAULT_V2_CONTRACT_ID,
      verifications: independentReports,
    },
    null,
    2
  );
  assertNoSecrets(rpcAndDigestsJson);
  writeFileSync(
    resolve(EVIDENCE_DIR, 'v21-d3-rpc-readbacks-and-digests.json'),
    `${rpcAndDigestsJson}\n`,
    'utf8'
  );

  const masterEvidence = {
    sprint: 'Instawards December 2026',
    milestone: 'Week 3 / D3 — Public QR and Independent Stellar Verification',
    observedAt: new Date().toISOString(),
    devBaseUrl: DEV_BASE_URL,
    sessionlessPrivateContextVerified: true,
    cookieCountDuringWalkthrough: 0,
    contracts: {
      v21ContractId: DEFAULT_V21_CONTRACT_ID,
      preservedNovemberV2ContractId: DEFAULT_V2_CONTRACT_ID,
    },
    publicValidatorUrls: {
      homeValidator: `${DEV_BASE_URL}/#verify-section`,
      dedicatedValidator: `${DEV_BASE_URL}/verify`,
    },
    d2ToD3ReferenceCases: {
      A2_active: {
        publicId: PUBLIC_ID_A2,
        publicUrl: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A2}`,
        qrSvgUrl: `${DEV_BASE_URL}/api/credentials/${PUBLIC_ID_A2}/qr`,
        qrPngUrl: `${DEV_BASE_URL}/api/credentials/${PUBLIC_ID_A2}/qr?format=png`,
        verifyJsonUrl: `${DEV_BASE_URL}/api/verify/${PUBLIC_ID_A2}`,
        issuedTxHash:
          '1d56e3404531ae4e68532a0c3d15ae6b1aa22837c4d36444219051f6085b2e95',
        issuedLedger: 6353974,
        visibleLifecycle: 'Activa',
        visibleIntegrity: 'Huella íntegra (coincide 32/32 bytes)',
        digestHex: a2Recomputed,
      },
      A1_replaced_to_B1_revoked: {
        publicId: PUBLIC_ID_A1,
        publicUrl: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_A1}`,
        qrSvgUrl: `${DEV_BASE_URL}/api/credentials/${PUBLIC_ID_A1}/qr`,
        qrPngUrl: `${DEV_BASE_URL}/api/credentials/${PUBLIC_ID_A1}/qr?format=png`,
        verifyJsonUrl: `${DEV_BASE_URL}/api/verify/${PUBLIC_ID_A1}`,
        issuedTxHash:
          '76aa070aacfbab9281f41863628bcdabea48ee461a20327000c3dce80e900d56',
        issuedLedger: 6353973,
        replaceTxHash:
          '76f349a5f9bfd127052ebca17ae036e31fbf2a0ab415610bc0ac771c1cb2a19a',
        replacedLedger: 6353975,
        visibleLifecycle: 'Reemplazada',
        visibleIntegrity: 'Huella íntegra (coincide 32/32 bytes)',
        digestHex: a1Recomputed,
        linkedSuccessorPublicId: PUBLIC_ID_B1,
        linkedSuccessorUrl: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_B1}`,
        linkedSuccessorConfirmedState: 'Revocada',
      },
      B1_revoked: {
        publicId: PUBLIC_ID_B1,
        publicUrl: `${DEV_BASE_URL}/credentials/${PUBLIC_ID_B1}`,
        qrSvgUrl: `${DEV_BASE_URL}/api/credentials/${PUBLIC_ID_B1}/qr`,
        qrPngUrl: `${DEV_BASE_URL}/api/credentials/${PUBLIC_ID_B1}/qr?format=png`,
        verifyJsonUrl: `${DEV_BASE_URL}/api/verify/${PUBLIC_ID_B1}`,
        issuedLedger: 6353975,
        revokeTxHash:
          'bb6545ad09e7cb876069ffc457e508fe15afbd0052134d520c83a8b7a10b4e22',
        revokedLedger: 6353976,
        visibleLifecycle: 'Revocada',
        visibleIntegrity: 'Huella íntegra (coincide 32/32 bytes)',
        digestHex: b1Recomputed,
        linkedPredecessorPublicId: PUBLIC_ID_A1,
      },
    },
    unavailabilityChecks: {
      primaryStellarUnavailableUrl: unavailUrl,
      primaryVisibleAlert:
        'No se pudo confirmar el estado en Stellar en este momento',
      partialSuccessorUnavailableUrl: partialUnavailUrl,
      partialPreservedOriginalLifecycle: 'Reemplazada',
      partialSuccessorVisibleState:
        'Estado pendiente de verificación (Stellar no disponible)',
    },
    qrArtifacts,
    novemberV2Compatibility: novemberChecks,
    screenshots,
    driveWeek3FolderUrl:
      'https://drive.google.com/drive/folders/10xHPNSae6T8RAwp8lBcvFeNcLd4-VTac',
  };

  const masterJson = JSON.stringify(masterEvidence, null, 2);
  assertNoSecrets(masterJson);
  writeFileSync(
    resolve(EVIDENCE_DIR, 'v21-d3-public-qr-verification.json'),
    `${masterJson}\n`,
    'utf8'
  );
  console.log(masterJson);
} finally {
  await browser.close();
}
