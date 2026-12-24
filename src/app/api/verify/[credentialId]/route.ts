import { NextResponse } from 'next/server';
import { isV2OrV21PublicId } from '@/domain/credentials/publicValidator';
import { CredentialV2Service } from '@/infrastructure/credentials/v2/CredentialV2Service';
import {
  applySyntheticDevDemoVariant,
  verifyPresentedCredentialV2,
} from '@/infrastructure/credentials/v2/publicVerification';
import { PassportService, toPublicCredentialView } from '@/infrastructure/stellar/PassportService';
import { verifyCredentialOnChain } from '@/app/actions';
import { getPublicConfig } from '@/infrastructure/config/env';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ credentialId: string }> }
) {
  const { credentialId } = await params;
  const config = getPublicConfig();

  if (isV2OrV21PublicId(credentialId)) {
    const urlObj = new URL(request.url);
    const demoParam = urlObj.searchParams.get('demo');
    const v2Service = new CredentialV2Service();
    const snapshot = await v2Service.getCredentialByPublicId(
      credentialId.trim(),
      { skipStellarReadback: true }
    );
    if (!snapshot) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }

    const demoResolution = applySyntheticDevDemoVariant(snapshot, demoParam);
    const { presentedPayload, stellar } = await verifyPresentedCredentialV2(
      demoResolution.view,
      demoResolution.view.historicalOperation ?? null,
      {
        contractId: demoResolution.view.registryContractId ?? undefined,
        simulateUnavailableForSyntheticDemo:
          demoResolution.activeDemoMode === 'unavailable',
        simulateSuccessorUnavailableForSyntheticDemo:
          demoResolution.activeDemoMode === 'successor-unavailable',
      }
    );

    return NextResponse.json({
      publicId: presentedPayload.public_id,
      protocolVersion: stellar.protocolVersion,
      schemaVersion: presentedPayload.schema_version,
      network: config.environment,
      contractId: stellar.contractId,
      verificationState: stellar.verificationState,
      publicStatusLabel: stellar.publicStatusLabel,
      isCurrentlyValid: stellar.isCurrentlyValid,
      failureKind: stellar.failureKind,
      lifecycle: {
        state: stellar.lifecycleState,
        label: stellar.lifecycleLabel,
        issuedLedger: stellar.ledger ?? stellar.historicalLedger,
        txHash: stellar.txHash,
        revokedOnChain: stellar.revokedOnChain,
        revokedLedger: stellar.revokedLedger,
        revokedReasonHash: stellar.revokedReasonHash,
        revokeTxHash: stellar.revokeTxHash,
        replacedLedger: stellar.replacedLedger,
        replaceTxHash: stellar.replaceTxHash,
        replacementPresetId: stellar.replacementPresetId,
      },
      integrity: {
        state: stellar.integrityState,
        label: stellar.integrityLabel,
        digestMatches: stellar.digestMatches,
        scopeMatches: stellar.scopeMatches,
        schemaMatches: stellar.schemaMatches,
        familyMatches: stellar.familyMatches,
        recomputedDigest: stellar.recomputedDigest,
        readbackDigest: stellar.readbackDigest,
        persistedDigest: stellar.persistedDigest,
      },
      lineage: {
        credentialIdHex: stellar.credentialIdHex,
        scopeIdHex: stellar.scopeIdHex,
        successorIdHex: stellar.successorIdHex,
        predecessorIdHex: stellar.predecessorIdHex,
        successor: stellar.successor,
        predecessor: stellar.predecessor,
      },
      canonicalPayload: presentedPayload,
    });
  }

  const passport = new PassportService();
  const event = await passport.verifyIndexedCredential(credentialId);

  if (event) {
    const view = toPublicCredentialView(event);
    return NextResponse.json({
      ...view,
      credentialId,
      network: config.environment,
      contractId: config.credentialRegistryContractId ?? event.contractId,
    });
  }

  const chainResult = await verifyCredentialOnChain(credentialId);
  if (chainResult.status === 'not_found') {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const verifiedOnChain = Boolean(chainResult.exists && chainResult.matches);
  return NextResponse.json({
    credentialId: chainResult.credentialId,
    status: chainResult.status,
    dbStatus: chainResult.dbStatus ?? null,
    verifiedOnChain,
    onChain: {
      exists: chainResult.exists,
      matches: chainResult.matches,
      revoked: chainResult.revoked,
      ledger: chainResult.ledger,
    },
    ledger: chainResult.ledger,
    network: chainResult.network,
    contractId: chainResult.contractId ?? '',
    canonical: {
      digest: chainResult.metadataHash ?? null,
      schema: chainResult.hashSchema ?? null,
    },
  });
}
