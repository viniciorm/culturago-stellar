'use client';

import React, { useState, useTransition } from 'react';
import {
  V21_REPLACEMENT_PRESETS,
  V21_REVOCATION_PRESETS,
} from '@/domain/credentials/v21PresetCatalog';
import type {
  V21IssueOperationResult,
  V21ReplaceOperationResult,
  V21RevokeOperationResult,
} from '@/infrastructure/credentials/v21/CredentialV21LifecycleService';
import {
  endDemoOrganizerSessionAction,
  startDemoOrganizerSessionAction,
  submitIssueV21UiAction,
  submitReplaceV21UiAction,
  submitRevokeV21UiAction,
  type OrganizerV21SessionSnapshot,
} from './credential-v21-actions';

interface OrganizerV21LifecyclePanelProps {
  initialSnapshot: OrganizerV21SessionSnapshot;
  v21ContractId: string | null;
  dedicatedSignerAddress: string | null;
  mutationsEnabled: boolean;
  demoBootstrapAllowed: boolean;
}

type LifecycleActionKind = 'replace' | 'revoke';
type LifecycleConfirmedResult =
  | V21ReplaceOperationResult
  | V21RevokeOperationResult;

export default function OrganizerV21LifecyclePanel({
  initialSnapshot,
  v21ContractId,
  dedicatedSignerAddress,
  mutationsEnabled,
  demoBootstrapAllowed,
}: OrganizerV21LifecyclePanelProps) {
  const [snapshot, setSnapshot] =
    useState<OrganizerV21SessionSnapshot>(initialSnapshot);

  // Sync if server props refresh externally
  const [prevInitial, setPrevInitial] =
    useState<OrganizerV21SessionSnapshot>(initialSnapshot);
  if (initialSnapshot !== prevInitial) {
    setPrevInitial(initialSnapshot);
    setSnapshot(initialSnapshot);
  }

  const [isIssuing, startIssueTransition] = useTransition();
  const [isMutatingLifecycle, startLifecycleTransition] = useTransition();

  // --- Issuance form state (strictly synchronized with eligible options) ---
  const eligibleParticipations = snapshot.participations.filter(
    (p) => !p.activeCredentialPublicId
  );
  const [rawParticipationId, setRawParticipationId] = useState<string>(
    eligibleParticipations[0]?.participationId ?? ''
  );
  const effectiveParticipationId = eligibleParticipations.some(
    (p) => p.participationId === rawParticipationId
  )
    ? rawParticipationId
    : (eligibleParticipations[0]?.participationId ?? '');
  const selectedParticipation =
    eligibleParticipations.find(
      (p) => p.participationId === effectiveParticipationId
    ) ?? null;

  const [issueMode, setIssueMode] = useState<'solo' | 'group'>('solo');
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issueResult, setIssueResult] = useState<V21IssueOperationResult | null>(
    null
  );

  // --- Lifecycle form state (strictly synchronized with eligible active credentials) ---
  const eligibleCredentials = snapshot.credentials.filter(
    (c) => c.status === 'issued'
  );
  const [rawSelectedPublicId, setRawSelectedPublicId] = useState<string>(
    eligibleCredentials[0]?.publicId ?? ''
  );
  const effectiveSelectedPublicId = eligibleCredentials.some(
    (c) => c.publicId === rawSelectedPublicId
  )
    ? rawSelectedPublicId
    : (eligibleCredentials[0]?.publicId ?? '');
  const selectedCredential =
    eligibleCredentials.find((c) => c.publicId === effectiveSelectedPublicId) ??
    null;

  const [actionKind, setActionKind] = useState<LifecycleActionKind>('replace');

  const eligibleReplacementPresets = V21_REPLACEMENT_PRESETS.filter(
    (preset) =>
      !selectedCredential ||
      preset.displaySubtitle !== selectedCredential.displaySubtitle ||
      preset.participationMode !== selectedCredential.participationMode
  );
  const [rawReplacementPresetId, setRawReplacementPresetId] = useState<string>(
    eligibleReplacementPresets[0]?.id ?? V21_REPLACEMENT_PRESETS[0].id
  );
  const effectiveReplacementPresetId = eligibleReplacementPresets.some(
    (p) => p.id === rawReplacementPresetId
  )
    ? rawReplacementPresetId
    : (eligibleReplacementPresets[0]?.id ?? V21_REPLACEMENT_PRESETS[0].id);
  const selectedReplacementPreset =
    eligibleReplacementPresets.find(
      (p) => p.id === effectiveReplacementPresetId
    ) ?? V21_REPLACEMENT_PRESETS[0];

  const [revocationPresetId, setRevocationPresetId] = useState<string>(
    V21_REVOCATION_PRESETS[0].id
  );
  const selectedRevocationPreset =
    V21_REVOCATION_PRESETS.find((p) => p.id === revocationPresetId) ??
    V21_REVOCATION_PRESETS[0];

  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [lifecycleResult, setLifecycleResult] =
    useState<LifecycleConfirmedResult | null>(null);

  // --- Server-side Cross-Session Ownership & Lifecycle Probe (Evaluator Verification) ---
  const [probeTargetPublicId, setProbeTargetPublicId] = useState<string>('');
  const [isProbingServer, startProbeTransition] = useTransition();
  const [probeServerOutcome, setProbeServerOutcome] = useState<{
    attemptedOperation: 'replace' | 'revoke';
    targetPublicId: string;
    ok: boolean;
    code: string;
    message: string;
    quotaText: string;
  } | null>(null);

  const handleServerIsolationProbe = (operation: 'replace' | 'revoke') => {
    const targetId = probeTargetPublicId.trim();
    if (!targetId) return;
    setProbeServerOutcome(null);

    startProbeTransition(async () => {
      if (operation === 'replace') {
        const res = await submitReplaceV21UiAction({
          publicId: targetId,
          presetId: V21_REPLACEMENT_PRESETS[0].id,
        });
        if (!res.ok) {
          const nextQuota = res.quota ?? snapshot.quota;
          if (res.quota) {
            setSnapshot((prev) => ({ ...prev, quota: res.quota! }));
          }
          setProbeServerOutcome({
            attemptedOperation: 'replace',
            targetPublicId: targetId,
            ok: false,
            code: res.code,
            message: res.message,
            quotaText: `${nextQuota.sessionUsed} / ${nextQuota.sessionLimit} usadas (${nextQuota.sessionRemaining} restantes)`,
          });
          return;
        }
        setSnapshot(res.snapshot);
        setProbeServerOutcome({
          attemptedOperation: 'replace',
          targetPublicId: targetId,
          ok: true,
          code: 'CONFIRMED',
          message: `Operación permitida en tu propia sesión (${res.result.original.publicId} → ${res.result.successor.publicId})`,
          quotaText: `${res.snapshot.quota.sessionUsed} / ${res.snapshot.quota.sessionLimit} usadas (${res.snapshot.quota.sessionRemaining} restantes)`,
        });
      } else {
        const res = await submitRevokeV21UiAction({
          publicId: targetId,
          reasonPresetId: V21_REVOCATION_PRESETS[0].id,
        });
        if (!res.ok) {
          const nextQuota = res.quota ?? snapshot.quota;
          if (res.quota) {
            setSnapshot((prev) => ({ ...prev, quota: res.quota! }));
          }
          setProbeServerOutcome({
            attemptedOperation: 'revoke',
            targetPublicId: targetId,
            ok: false,
            code: res.code,
            message: res.message,
            quotaText: `${nextQuota.sessionUsed} / ${nextQuota.sessionLimit} usadas (${nextQuota.sessionRemaining} restantes)`,
          });
          return;
        }
        setSnapshot(res.snapshot);
        setProbeServerOutcome({
          attemptedOperation: 'revoke',
          targetPublicId: targetId,
          ok: true,
          code: 'CONFIRMED',
          message: `Operación permitida en tu propia sesión (${res.result.credential.publicId} revocada)`,
          quotaText: `${res.snapshot.quota.sessionUsed} / ${res.snapshot.quota.sessionLimit} usadas (${res.snapshot.quota.sessionRemaining} restantes)`,
        });
      }
    });
  };

  const handleSelectCredentialChange = (nextPublicId: string) => {
    setRawSelectedPublicId(nextPublicId);
    setLifecycleError(null);
    const cred = eligibleCredentials.find((c) => c.publicId === nextPublicId);
    if (cred?.pendingOperation) {
      if (cred.pendingOperation.kind === 'replace') {
        setActionKind('replace');
        setRawReplacementPresetId(cred.pendingOperation.presetId);
      } else {
        setActionKind('revoke');
        setRevocationPresetId(cred.pendingOperation.presetId);
      }
    }
  };

  const handleIssueSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIssueError(null);
    setIssueResult(null);

    const formData = new FormData(e.currentTarget);
    const domParticipationId = String(
      formData.get('v21ParticipationId') ?? ''
    ).trim();
    const selectElement = e.currentTarget.elements.namedItem(
      'v21ParticipationId'
    ) as HTMLSelectElement | null;
    const selectDomValue = selectElement?.value?.trim() ?? '';

    if (
      !selectedParticipation ||
      !domParticipationId ||
      domParticipationId !== effectiveParticipationId ||
      selectDomValue !== effectiveParticipationId ||
      domParticipationId !== selectedParticipation.participationId
    ) {
      setIssueError(
        'Diferencia detectada entre la participación visible en el selector y el estado del formulario. Volvé a seleccionarla.'
      );
      return;
    }

        startIssueTransition(async () => {
      try {
        const res = await submitIssueV21UiAction({
          participationId: domParticipationId,
          participationMode: issueMode,
        });
        if (!res.ok) {
          if (res.quota) {
            setSnapshot((prev) => ({ ...prev, quota: res.quota! }));
          }
          setIssueError(res.message);
          return;
        }
        setSnapshot(res.snapshot);
        setIssueResult(res.result);
        setRawSelectedPublicId(res.result.credential.publicId);
      } catch (err) {
        setIssueError(
          err instanceof Error
            ? err.message
            : 'Error al emitir credencial sintética V2.1'
        );
      }
    });
  };

  const handleLifecycleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLifecycleError(null);
    setLifecycleResult(null);

    const formData = new FormData(e.currentTarget);
    const domSelectedPublicId = String(
      formData.get('selectedCredentialPublicId') ?? ''
    ).trim();
    const selectElement = e.currentTarget.elements.namedItem(
      'selectedCredentialPublicId'
    ) as HTMLSelectElement | null;
    const selectDomValue = selectElement?.value?.trim() ?? '';

    if (
      !selectedCredential ||
      !domSelectedPublicId ||
      domSelectedPublicId !== effectiveSelectedPublicId ||
      selectDomValue !== effectiveSelectedPublicId ||
      domSelectedPublicId !== selectedCredential.publicId
    ) {
      setLifecycleError(
        'Diferencia detectada entre la credencial visible en el selector y el estado interno del formulario. Operación bloqueada.'
      );
      return;
    }

    const expectedDigest = selectedCredential.payloadDigest;

    if (actionKind === 'replace') {
      const domPresetId = String(
        formData.get('replacementPresetId') ?? ''
      ).trim();
      if (!domPresetId || domPresetId !== effectiveReplacementPresetId) {
        setLifecycleError(
          'El preajuste de reemplazo visible no coincide con el estado del formulario.'
        );
        return;
      }

      startLifecycleTransition(async () => {
        try {
          const res = await submitReplaceV21UiAction({
            publicId: domSelectedPublicId,
            presetId: domPresetId,
            expectedOriginalDigest: expectedDigest,
          });
          if (!res.ok) {
            if (res.quota) {
              setSnapshot((prev) => ({ ...prev, quota: res.quota! }));
            }
            setLifecycleError(res.message);
            return;
          }
          setSnapshot(res.snapshot);
          setLifecycleResult(res.result);
          setRawSelectedPublicId(res.result.successor.publicId);
        } catch (err) {
          setLifecycleError(
            err instanceof Error
              ? err.message
              : 'Error al reemplazar credencial V2.1'
          );
        }
      });
    } else {
      const domReasonId = String(
        formData.get('revocationPresetId') ?? ''
      ).trim();
      if (!domReasonId || domReasonId !== selectedRevocationPreset.id) {
        setLifecycleError(
          'El motivo predefinido de revocación visible no coincide con el estado del formulario.'
        );
        return;
      }

      startLifecycleTransition(async () => {
        try {
          const res = await submitRevokeV21UiAction({
            publicId: domSelectedPublicId,
            reasonPresetId: domReasonId,
            expectedOriginalDigest: expectedDigest,
          });
          if (!res.ok) {
            if (res.quota) {
              setSnapshot((prev) => ({ ...prev, quota: res.quota! }));
            }
            setLifecycleError(res.message);
            return;
          }
          setSnapshot(res.snapshot);
          setLifecycleResult(res.result);
        } catch (err) {
          setLifecycleError(
            err instanceof Error
              ? err.message
              : 'Error al revocar credencial V2.1'
          );
        }
      });
    }
  };

  const quota = snapshot.quota;
  const demoSession = snapshot.demoSession;
  const quotaExhausted =
    (demoSession !== null && quota.sessionRemaining <= 0) ||
    quota.dailyRemaining <= 0;

  return (
    <div className="space-y-6 text-slate-100" data-testid="d2-organizer-v21-panel">
      {/* Demo Controls & Quotas Header */}
      <section
        data-testid="d2-demo-controls-banner"
        className="bg-[#171A2C] border border-slate-700 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm"
      >
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-semibold text-lg text-slate-100">
                Flujo V2.1 — Reemplazo con Preajustes, Revocación y Controles de Demo
              </h2>
              {demoSession ? (
                <span
                  data-testid="d2-session-code-badge"
                  className="px-2.5 py-0.5 rounded bg-indigo-950 border border-indigo-700 text-indigo-200 text-xs font-mono"
                >
                  Sesión aislada: {demoSession.sessionCode}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-300 text-xs">
                  Sesión de operador autenticada
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Las operaciones se registran en <code className="font-mono">stellar_operations</code> antes del envío serializado y solo actualizan el estado confirmado en PostgreSQL tras confirmación en ledger y lectura concordante del contrato Soroban V2.1.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {demoSession && (
              <form action={endDemoOrganizerSessionAction}>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs text-slate-200"
                >
                  Cerrar sesión demo
                </button>
              </form>
            )}
            {demoBootstrapAllowed && (
              <form action={startDemoOrganizerSessionAction}>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-indigo-800 hover:bg-indigo-700 text-xs text-white font-medium"
                >
                  {demoSession ? 'Nueva sesión demo limpia' : 'Iniciar sesión demo aislada'}
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-slate-400">Contrato Soroban V2.1</div>
            <div
              data-testid="d2-v21-contract-id"
              className="font-mono text-slate-200 truncate mt-0.5"
              title={v21ContractId ?? 'No configurado'}
            >
              {v21ContractId ?? 'No configurado'}
            </div>
          </div>

          <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-slate-400">Firmante Testnet dedicado</div>
            <div
              data-testid="d2-dedicated-signer"
              className="font-mono text-slate-200 truncate mt-0.5"
              title={dedicatedSignerAddress ?? 'Modo lectura (sin llave activa)'}
            >
              {dedicatedSignerAddress ?? 'Modo lectura'}
            </div>
          </div>

          <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-slate-400">Cuota de escritura por sesión</div>
            <div
              data-testid="d2-quota-session"
              className="font-semibold text-slate-100 mt-0.5"
            >
              {quota.sessionUsed} / {quota.sessionLimit} usadas ·{' '}
              <span
                className={
                  quota.sessionRemaining === 0
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }
              >
                {quota.sessionRemaining} restantes
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-slate-400">
              Cuota diaria Testnet ({quota.utcDay} UTC)
            </div>
            <div
              data-testid="d2-quota-daily"
              className="font-semibold text-slate-100 mt-0.5"
            >
              {quota.dailyUsed} / {quota.dailyLimit} usadas ·{' '}
              <span
                className={
                  quota.dailyRemaining === 0
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }
              >
                {quota.dailyRemaining} restantes
              </span>
            </div>
          </div>
        </div>

        {!mutationsEnabled && (
          <div className="p-3 rounded bg-amber-950/50 border border-amber-700/80 text-amber-200 text-xs">
            Escrituras en Testnet en pausa (<code className="font-mono">CULTURAGO_ALLOW_TESTNET_MUTATIONS=false</code>). Habilitá la ventana controlada de mutaciones en DEV para firmar y enviar transacciones al registro V2.1.
          </div>
        )}

        {quotaExhausted && (
          <div
            role="status"
            data-testid="d2-quota-exhausted-notice"
            className="p-3 rounded bg-amber-950/60 border border-amber-700 text-amber-100 text-xs font-medium"
          >
            {quota.dailyRemaining <= 0
              ? `Cuota diaria de escritura alcanzada (${quota.dailyUsed}/${quota.dailyLimit} operaciones hoy en Stellar Testnet).`
              : `Cuota de escritura por sesión alcanzada (${quota.sessionUsed}/${quota.sessionLimit} operaciones en esta sesión demo).`}
          </div>
        )}
      </section>

      {/* Step A: Issue synthetic V2.1 credential for this isolated session */}
      <section
        data-testid="d2-issue-v21-section"
        className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4"
      >
        <div>
          <h3 className="font-semibold text-base text-slate-100">
            Paso A · Emitir credencial sintética de participación en tu sesión (V2.1)
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Emití una credencial sintética inicial sobre el registro V2.1 para habilitar su reemplazo atómico o revocación en esta sesión aislada.
          </p>
        </div>

        <form onSubmit={handleIssueSubmit} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label
                htmlFor="d2-v21-participation-select"
                className="block text-xs text-slate-400 mb-1"
              >
                Participación sintética disponible en esta sesión
              </label>
              <select
                id="d2-v21-participation-select"
                name="v21ParticipationId"
                data-testid="d2-v21-participation-select"
                required
                value={effectiveParticipationId}
                onChange={(e) => {
                  setRawParticipationId(e.target.value);
                  setIssueError(null);
                }}
                disabled={isIssuing || eligibleParticipations.length === 0}
                className="w-full bg-slate-800 border border-slate-700 rounded p-2 text-sm text-slate-100 disabled:opacity-50"
              >
                {eligibleParticipations.length === 0 ? (
                  <option value="">
                    Todas las participaciones sintéticas de esta sesión ya tienen credencial activa
                  </option>
                ) : (
                  eligibleParticipations.map((p) => {
                    const code = p.presentationCode
                      ? `[${p.presentationCode}] `
                      : '';
                    const art = p.subjectArtisticName
                      ? ` ("${p.subjectArtisticName}")`
                      : '';
                    const retryTag = p.pendingIssuanceOperation
                      ? ' — [Operación previa lista para reconciliar]'
                      : '';
                    return (
                      <option key={p.participationId} value={p.participationId}>
                        {code}
                        {p.subjectDisplayName}
                        {art} — {p.eventName}
                        {retryTag}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="d2-v21-issue-mode"
                className="block text-xs text-slate-400 mb-1"
              >
                Modalidad inicial
              </label>
              <select
                id="d2-v21-issue-mode"
                name="v21IssueMode"
                value={issueMode}
                onChange={(e) =>
                  setIssueMode(e.target.value === 'group' ? 'group' : 'solo')
                }
                disabled={isIssuing || eligibleParticipations.length === 0}
                className="w-full bg-slate-800 border border-slate-700 rounded p-2 text-sm text-slate-100 disabled:opacity-50"
              >
                <option value="solo">Solista (solo)</option>
                <option value="group">Participación Grupal (group)</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            data-testid="d2-issue-v21-submit"
            disabled={isIssuing || !selectedParticipation}
            className="px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-medium disabled:opacity-50"
          >
            {isIssuing
              ? 'Anclando credencial sintética en Stellar Testnet...'
              : selectedParticipation?.pendingIssuanceOperation
                ? 'Reintentar y reconciliar emisión en Stellar Testnet'
                : 'Emitir credencial sintética V2.1'}
          </button>
        </form>

        {issueError && (
          <div
            role="alert"
            data-testid="d2-issue-v21-error"
            className="p-3 rounded bg-red-950/60 border border-red-700 text-red-200 text-xs"
          >
            {issueError}
          </div>
        )}

        {issueResult && (
          <div
            data-testid="d2-issue-v21-result"
            className="p-4 rounded-xl bg-slate-950 border border-emerald-800/70 text-xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-emerald-300">
                Credencial sintética emitida y confirmada: {issueResult.credential.publicId}
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-950 border border-emerald-700 text-emerald-200 font-medium">
                Confirmada en Stellar · Ledger {issueResult.ledger}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-start gap-4">
              <div className="bg-white p-2 rounded-lg border border-slate-700 shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/credentials/${encodeURIComponent(issueResult.credential.publicId)}/qr`}
                  alt={`QR original de ${issueResult.credential.publicId}`}
                  data-testid="d4-issued-qr-image"
                  className="w-24 h-24"
                />
              </div>

              <div className="space-y-2 min-w-0 flex-1">
                <div className="text-slate-300 break-all">
                  Subtítulo:{' '}
                  <span className="text-slate-100">
                    {issueResult.credential.displaySubtitle}
                  </span>{' '}
                  · Digest verificado (32/32 B):{' '}
                  <code className="font-mono text-slate-400">
                    {issueResult.credential.payloadDigest}
                  </code>
                </div>

                {issueResult.txHash && (
                  <div className="text-slate-400 break-all">
                    Tx Hash:{' '}
                    <code className="font-mono text-slate-200">
                      {issueResult.txHash}
                    </code>
                    {issueResult.explorerUrl && (
                      <>
                        {' · '}
                        <a
                          href={issueResult.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-300 underline"
                        >
                          Ver en Stellar Expert
                        </a>
                      </>
                    )}
                  </div>
                )}

                <div className="p-2.5 rounded-lg bg-indigo-950/50 border border-indigo-800/70 space-y-1.5">
                  <div className="font-semibold text-indigo-200">
                    Guarda ahora el QR original antes de reemplazar o revocar:
                  </div>
                  <div className="text-slate-300 break-all">
                    Destino público sin sesión:{' '}
                    <code
                      data-testid="d4-issued-qr-target-url"
                      className="font-mono text-white"
                    >
                      /credentials/{issueResult.credential.publicId}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <a
                      href={`/api/credentials/${encodeURIComponent(issueResult.credential.publicId)}/qr?format=png`}
                      download={`qr-original-${issueResult.credential.publicId}.png`}
                      data-testid="d4-download-issued-qr-png"
                      className="px-2.5 py-1 rounded bg-indigo-700 hover:bg-indigo-600 text-white font-medium"
                    >
                      Descargar QR original (PNG)
                    </a>
                    <a
                      href={`/api/credentials/${encodeURIComponent(issueResult.credential.publicId)}/qr`}
                      download={`qr-original-${issueResult.credential.publicId}.svg`}
                      data-testid="d4-download-issued-qr-svg"
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100"
                    >
                      Descargar QR (SVG)
                    </a>
                    <a
                      href={`/credentials/${encodeURIComponent(issueResult.credential.publicId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="d4-open-issued-qr-url"
                      className="px-2.5 py-1 rounded bg-emerald-900/70 hover:bg-emerald-800 border border-emerald-700 text-emerald-100 font-medium"
                    >
                      Abrir ficha pública del QR ↗
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Step B: Select active session credential -> Replace with preset OR Revoke */}
      <section
        data-testid="d2-lifecycle-v21-section"
        className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-5"
      >
        <div>
          <h3 className="font-semibold text-base text-slate-100">
            Paso B · Gestionar credencial de tu sesión: Reemplazar con datos predefinidos o Revocar
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Elegí una credencial sintética activa de tu sesión. El formulario verifica que la credencial visible en el selector coincida exactamente con el identificador y digest que recibe la operación.
          </p>
        </div>

        <form onSubmit={handleLifecycleSubmit} className="space-y-4">
          {/* 1. Selector + Selected Credential Card */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="d2-credential-select"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-300 mb-1"
              >
                1. Credencial sintética activa seleccionada
              </label>
              <select
                id="d2-credential-select"
                name="selectedCredentialPublicId"
                data-testid="d2-credential-select"
                required
                value={effectiveSelectedPublicId}
                onChange={(e) => handleSelectCredentialChange(e.target.value)}
                disabled={isMutatingLifecycle || eligibleCredentials.length === 0}
                className="w-full bg-slate-800 border border-slate-600 rounded p-2.5 text-sm text-slate-100 disabled:opacity-50"
              >
                {eligibleCredentials.length === 0 ? (
                  <option value="">
                    No hay credenciales sintéticas activas en esta sesión (emití una en el Paso A)
                  </option>
                ) : (
                  eligibleCredentials.map((cred) => {
                    const code = cred.presentationCode
                      ? `[${cred.presentationCode}] `
                      : '';
                    const art = cred.subjectArtisticName
                      ? ` ("${cred.subjectArtisticName}")`
                      : '';
                    const pendingSuffix = cred.pendingOperation
                      ? ` — [Reintento pendiente: ${cred.pendingOperation.kind}]`
                      : '';
                    return (
                      <option key={cred.publicId} value={cred.publicId}>
                        {cred.publicId} · {code}
                        {cred.subjectDisplayName}
                        {art} — {cred.displaySubtitle}
                        {pendingSuffix}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            {selectedCredential && (
              <div
                data-testid="d2-selected-credential-card"
                data-selected-public-id={selectedCredential.publicId}
                className="p-4 rounded-lg bg-slate-950 border border-indigo-800/70 text-xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="font-semibold text-indigo-200">
                    Credencial seleccionada:{' '}
                    <code
                      data-testid="d2-selected-credential-id"
                      className="font-mono text-white text-sm"
                    >
                      {selectedCredential.publicId}
                    </code>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-950 border border-emerald-700 text-emerald-200 font-medium">
                    Estado actual: Activa (issued · ledger{' '}
                    {selectedCredential.issuedLedger ?? 'pendiente'})
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-300">
                  <div>
                    Presentación:{' '}
                    <span className="text-slate-100 font-medium">
                      {selectedCredential.presentationCode ?? 'SINT'} —{' '}
                      {selectedCredential.subjectDisplayName}
                      {selectedCredential.subjectArtisticName
                        ? ` ("${selectedCredential.subjectArtisticName}")`
                        : ''}
                    </span>
                  </div>
                  <div>
                    Modalidad y categoría actual:{' '}
                    <span className="text-slate-100 font-medium">
                      {selectedCredential.participationMode} ·{' '}
                      {selectedCredential.displaySubtitle}
                    </span>
                  </div>
                </div>

                <div className="text-slate-400 break-all">
                  Digest SHA-256 actual:{' '}
                  <code
                    data-testid="d2-selected-credential-digest"
                    className="font-mono text-slate-300"
                  >
                    {selectedCredential.payloadDigest}
                  </code>
                </div>

                {selectedCredential.replacesPublicId && (
                  <div className="text-indigo-300">
                    Linaje V2.1: Sucesora directa de{' '}
                    <code className="font-mono">{selectedCredential.replacesPublicId}</code>
                  </div>
                )}

                {selectedCredential.pendingOperation && (
                  <div
                    data-testid="d2-pending-reconciliation-banner"
                    className="p-2 rounded bg-amber-950/60 border border-amber-700 text-amber-200"
                  >
                    Operación previa registrada en <code className="font-mono">stellar_operations</code> ({selectedCredential.pendingOperation.kind}, fase: {selectedCredential.pendingOperation.phase}). Al ejecutar la misma acción se reconciliará sin duplicar transacción ni sucesor.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Action Selection + Predefined Preset */}
          <div
            data-testid="d2-selected-action-card"
            className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3"
          >
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              2. Acción a ejecutar sobre la credencial seleccionada
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="d2-action-replace"
                onClick={() => {
                  setActionKind('replace');
                  setLifecycleError(null);
                }}
                disabled={isMutatingLifecycle || !selectedCredential}
                className={`p-3 rounded border text-left text-xs transition ${
                  actionKind === 'replace'
                    ? 'bg-indigo-950/80 border-indigo-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <div className="font-semibold text-sm">
                  Reemplazar con datos predefinidos
                </div>
                <div className="text-slate-400 mt-0.5">
                  Invoca <code className="font-mono">replace_credential</code> en una sola transacción atómica y vincula A ↔ B.
                </div>
              </button>

              <button
                type="button"
                data-testid="d2-action-revoke"
                onClick={() => {
                  setActionKind('revoke');
                  setLifecycleError(null);
                }}
                disabled={isMutatingLifecycle || !selectedCredential}
                className={`p-3 rounded border text-left text-xs transition ${
                  actionKind === 'revoke'
                    ? 'bg-rose-950/80 border-rose-500 text-white'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <div className="font-semibold text-sm">
                  Revocar credencial
                </div>
                <div className="text-slate-400 mt-0.5">
                  Invoca <code className="font-mono">revoke_credential</code> con motivo predefinido auditado en Soroban.
                </div>
              </button>
            </div>

            {actionKind === 'replace' ? (
              <div className="space-y-2 pt-1">
                <label
                  htmlFor="d2-replacement-preset-select"
                  className="block text-xs text-slate-300"
                >
                  Preajuste de corrección (sin texto libre)
                </label>
                <select
                  id="d2-replacement-preset-select"
                  name="replacementPresetId"
                  data-testid="d2-replacement-preset-select"
                  value={effectiveReplacementPresetId}
                  onChange={(e) => setRawReplacementPresetId(e.target.value)}
                  disabled={isMutatingLifecycle || !selectedCredential}
                  className="w-full bg-slate-800 border border-slate-700 rounded p-2 text-sm text-slate-100 disabled:opacity-50"
                >
                  {eligibleReplacementPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label} → {preset.displaySubtitle} ({preset.participationMode})
                    </option>
                  ))}
                </select>
                <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-300 space-y-1">
                  <div>
                    <span className="text-slate-400">Subtítulo sucesor:</span>{' '}
                    <span className="font-medium text-indigo-200">
                      {selectedReplacementPreset.displaySubtitle}
                    </span>{' '}
                    · <span className="text-slate-400">Modalidad:</span>{' '}
                    <code className="font-mono">{selectedReplacementPreset.participationMode}</code>
                  </div>
                  <div className="text-slate-400">
                    {selectedReplacementPreset.description}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                <label
                  htmlFor="d2-revocation-preset-select"
                  className="block text-xs text-slate-300"
                >
                  Motivo predefinido de revocación (sin texto libre)
                </label>
                <select
                  id="d2-revocation-preset-select"
                  name="revocationPresetId"
                  data-testid="d2-revocation-preset-select"
                  value={selectedRevocationPreset.id}
                  onChange={(e) => setRevocationPresetId(e.target.value)}
                  disabled={isMutatingLifecycle || !selectedCredential}
                  className="w-full bg-slate-800 border border-slate-700 rounded p-2 text-sm text-slate-100 disabled:opacity-50"
                >
                  {V21_REVOCATION_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      [{preset.code}] {preset.label}
                    </option>
                  ))}
                </select>
                <div className="p-2.5 rounded bg-slate-900 border border-slate-800 text-xs text-slate-400">
                  {selectedRevocationPreset.description}
                </div>
              </div>
            )}

            <button
              type="submit"
              data-testid="d2-lifecycle-submit"
              disabled={isMutatingLifecycle || !selectedCredential}
              className={`w-full px-4 py-2.5 rounded text-sm font-semibold text-white disabled:opacity-50 ${
                actionKind === 'replace'
                  ? 'bg-indigo-700 hover:bg-indigo-600'
                  : 'bg-rose-700 hover:bg-rose-600'
              }`}
            >
              {isMutatingLifecycle
                ? actionKind === 'replace'
                  ? 'Ejecutando reemplazo atómico y verificando lectura V2.1...'
                  : 'Ejecutando revocación y verificando lectura V2.1...'
                : !selectedCredential
                  ? 'Seleccioná una credencial activa'
                  : actionKind === 'replace'
                    ? `Reemplazar ${selectedCredential.publicId} con preajuste en Stellar Testnet`
                    : `Revocar ${selectedCredential.publicId} en Stellar Testnet`}
            </button>
          </div>
        </form>

        {lifecycleError && (
          <div
            role="alert"
            data-testid="d2-lifecycle-error"
            className="p-3 rounded bg-red-950/60 border border-red-700 text-red-200 text-xs"
          >
            {lifecycleError}
          </div>
        )}

        {/* 3. Confirmed Operation Result */}
        {lifecycleResult && (
          <div
            data-testid="d2-operation-result"
            className="p-4 rounded-lg bg-slate-950 border border-emerald-700 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-sm text-emerald-300">
                3. Resultado confirmado:{' '}
                {lifecycleResult.action === 'replace'
                  ? `Reemplazo atómico confirmado (${lifecycleResult.original.publicId} → ${lifecycleResult.successor.publicId})`
                  : `Revocación confirmada (${lifecycleResult.credential.publicId})`}
              </span>
              <span className="px-2.5 py-0.5 rounded bg-emerald-950 border border-emerald-700 text-emerald-200 font-medium">
                Fase: {lifecycleResult.phase} · Ledger {lifecycleResult.ledger}
              </span>
            </div>

            {lifecycleResult.reconciledFromExistingOperation && (
              <div
                data-testid="d2-reconciled-badge"
                className="p-2 rounded bg-indigo-950/70 border border-indigo-700 text-indigo-200 font-medium"
              >
                Reconciliado idempotentemente desde operación previa: una sola operación efectiva y sin duplicados.
              </div>
            )}

            <div className="space-y-1 text-slate-300">
              <div>
                Contrato V2.1:{' '}
                <code className="font-mono text-slate-200">
                  {lifecycleResult.contractId}
                </code>
              </div>
              {lifecycleResult.txHash && (
                <div className="break-all">
                  Tx Hash confirmada:{' '}
                  <code
                    data-testid="d2-result-tx-hash"
                    className="font-mono text-slate-100"
                  >
                    {lifecycleResult.txHash}
                  </code>
                  {lifecycleResult.explorerUrl && (
                    <>
                      {' · '}
                      <a
                        href={lifecycleResult.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-300 underline font-medium"
                      >
                        Ver transacción en Stellar Expert
                      </a>
                    </>
                  )}
                </div>
              )}
            </div>

            {lifecycleResult.action === 'replace' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded bg-slate-900 border border-amber-800/60 space-y-1">
                  <div className="font-semibold text-amber-300">
                    Credencial original reemplazada ({lifecycleResult.original.publicId})
                  </div>
                  <div>
                    Estado PostgreSQL:{' '}
                    <code className="font-mono text-amber-200">
                      {lifecycleResult.original.status}
                    </code>
                  </div>
                  <div className="break-all text-slate-400">
                    <code className="font-mono">get_successor</code>:{' '}
                    <code className="font-mono text-slate-200">
                      {lifecycleResult.original.successorIdHex}
                    </code>
                  </div>
                  <div className="text-emerald-300">
                    Vínculo forward A → B verificado (32/32 bytes)
                  </div>
                </div>

                <div className="p-3 rounded bg-slate-900 border border-emerald-800/60 space-y-1">
                  <div className="font-semibold text-emerald-300">
                    Credencial sucesora activa ({lifecycleResult.successor.publicId})
                  </div>
                  <div>
                    Estado PostgreSQL:{' '}
                    <code className="font-mono text-emerald-200">
                      {lifecycleResult.successor.status}
                    </code>{' '}
                    · Subtítulo: {lifecycleResult.successor.displaySubtitle}
                  </div>
                  <div className="break-all text-slate-400">
                    Digest leído:{' '}
                    <code className="font-mono text-slate-200">
                      {lifecycleResult.successor.readbackDigest}
                    </code>
                  </div>
                  <div className="break-all text-slate-400">
                    <code className="font-mono">get_predecessor</code>:{' '}
                    <code className="font-mono text-slate-200">
                      {lifecycleResult.successor.predecessorIdHex}
                    </code>
                  </div>
                  <div className="text-emerald-300">
                    Digest y vínculo reverse B → A verificados (32/32 bytes)
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded bg-slate-900 border border-rose-800/60 space-y-1">
                <div className="font-semibold text-rose-300">
                  Credencial revocada ({lifecycleResult.credential.publicId})
                </div>
                <div>
                  Estado PostgreSQL:{' '}
                  <code className="font-mono text-rose-200">
                    {lifecycleResult.credential.status}
                  </code>{' '}
                  · Motivo: {lifecycleResult.reasonLabel}
                </div>
                <div className="break-all text-slate-400">
                  <code className="font-mono">reason_hash</code>:{' '}
                  <code className="font-mono text-slate-200">
                    {lifecycleResult.reasonHash}
                  </code>
                </div>
                <div className="text-emerald-300">
                  Lectura on-chain <code className="font-mono">revoked == true</code> en ledger{' '}
                  {lifecycleResult.credential.revokedLedger} confirmada (digest 32/32 bytes)
                </div>
              </div>
            )}
          </div>
        )}

        {/* Session Credentials Lineage Table */}
        <div className="pt-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">
            Credenciales sintéticas de tu sesión ({snapshot.credentials.length})
          </h4>
          {snapshot.credentials.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aún no se emitieron credenciales sintéticas en esta sesión.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table
                data-testid="d2-session-credentials-table"
                className="w-full text-left text-xs border-collapse"
              >
                  <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3">ID Público</th>
                    <th className="py-2 pr-3">Presentación</th>
                    <th className="py-2 pr-3">Categoría / Subtítulo</th>
                    <th className="py-2 pr-3">Estado</th>
                    <th className="py-2 pr-3">Vínculos V2.1</th>
                    <th className="py-2 pr-3">Ledger</th>
                    <th className="py-2">QR / Ficha pública</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {snapshot.credentials.map((cred) => (
                    <tr key={cred.publicId} className="text-slate-200">
                      <td className="py-2 pr-3 font-mono whitespace-nowrap">
                        {cred.publicId}
                      </td>
                      <td className="py-2 pr-3">
                        {cred.presentationCode ?? 'SINT'} · {cred.subjectDisplayName}
                      </td>
                      <td className="py-2 pr-3">{cred.displaySubtitle}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {cred.status === 'issued' && (
                          <span className="px-2 py-0.5 rounded bg-emerald-950 border border-emerald-700 text-emerald-200">
                            Activa (issued)
                          </span>
                        )}
                        {cred.status === 'replaced' && (
                          <span className="px-2 py-0.5 rounded bg-amber-950 border border-amber-700 text-amber-200">
                            Reemplazada (replaced)
                          </span>
                        )}
                        {cred.status === 'revoked' && (
                          <span className="px-2 py-0.5 rounded bg-rose-950 border border-rose-700 text-rose-200">
                            Revocada (revoked)
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-400 whitespace-nowrap">
                        {cred.replacedByPublicId
                          ? `→ ${cred.replacedByPublicId}`
                          : cred.replacesPublicId
                            ? `← ${cred.replacesPublicId}`
                            : '—'}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-300 whitespace-nowrap">
                        {cred.status === 'revoked'
                          ? cred.revokedLedger ?? cred.issuedLedger ?? '—'
                          : cred.status === 'replaced'
                            ? cred.replacedLedger ?? cred.issuedLedger ?? '—'
                            : cred.issuedLedger ?? '—'}
                      </td>
                      <td className="py-2 whitespace-nowrap space-x-2">
                        <a
                          href={`/credentials/${encodeURIComponent(cred.publicId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-indigo-300 hover:text-indigo-200 underline"
                        >
                          Ficha ↗
                        </a>
                        <a
                          href={`/api/credentials/${encodeURIComponent(cred.publicId)}/qr?format=png`}
                          download={`qr-${cred.publicId}.png`}
                          className="text-emerald-300 hover:text-emerald-200 underline"
                        >
                          QR PNG
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Step C (Evaluator Security Check): Server-Side Session Ownership & State Isolation Probe */}
      {demoSession && (
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-6">
          <details data-testid="d4-isolation-verifier-details" className="group">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-slate-200">
              <span>
                Verificación en servidor de aislamiento entre sesiones y preservación de cuota ({demoSession.sessionCode})
              </span>
              <span className="text-xs font-normal text-indigo-300 group-open:hidden">
                Desplegar prueba ▾
              </span>
              <span className="text-xs font-normal text-slate-400 hidden group-open:inline">
                Ocultar ▴
              </span>
            </summary>

            <div className="mt-3 pt-3 border-t border-slate-800 space-y-3 text-xs">
              <p className="text-slate-400 leading-relaxed">
                Pegá el <code className="font-mono text-slate-200">cg2_...</code> de una credencial emitida en otra sesión sintética (ya sea reemplazada, revocada o activa de control) para comprobar que el servidor rechaza la operación con <code className="font-mono text-amber-300">UNAUTHORIZED</code> sin consumir cuota ni alterar su estado en PostgreSQL o Soroban, distinguiéndolo de <code className="font-mono text-rose-300">INVALID_STATE_TRANSITION</code> sobre una credencial ya revocada de esta misma sesión.
              </p>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  data-testid="d4-isolation-target-public-id"
                  value={probeTargetPublicId}
                  onChange={(e) => setProbeTargetPublicId(e.target.value)}
                  placeholder="Ej. cg2_... de otra sesión demo"
                  disabled={isProbingServer}
                  className="flex-1 bg-slate-950 border border-slate-700 rounded px-3 py-2 text-xs sm:text-sm text-slate-100 font-mono"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="d4-isolation-probe-replace"
                    disabled={isProbingServer || !probeTargetPublicId.trim()}
                    onClick={() => handleServerIsolationProbe('replace')}
                    className="px-3 py-2 rounded bg-indigo-800 hover:bg-indigo-700 text-white font-medium disabled:opacity-50"
                  >
                    Probar reemplazo en servidor
                  </button>
                  <button
                    type="button"
                    data-testid="d4-isolation-probe-revoke"
                    disabled={isProbingServer || !probeTargetPublicId.trim()}
                    onClick={() => handleServerIsolationProbe('revoke')}
                    className="px-3 py-2 rounded bg-rose-800 hover:bg-rose-700 text-white font-medium disabled:opacity-50"
                  >
                    Probar revocación en servidor
                  </button>
                </div>
              </div>

              {probeServerOutcome && (
                <div
                  role="status"
                  data-testid="d4-isolation-probe-result"
                  data-probe-code={probeServerOutcome.code}
                  className={`p-3 rounded-lg border space-y-1 ${
                    probeServerOutcome.ok
                      ? 'bg-emerald-950/60 border-emerald-700 text-emerald-100'
                      : 'bg-amber-950/60 border-amber-700 text-amber-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap font-semibold">
                    <span>
                      Respuesta del servidor ({probeServerOutcome.attemptedOperation} sobre{' '}
                      <code className="font-mono">{probeServerOutcome.targetPublicId}</code>):
                    </span>
                    <code
                      data-testid="d4-isolation-probe-code"
                      className="px-2 py-0.5 rounded bg-slate-950 border border-amber-600/70 font-mono text-amber-200"
                    >
                      {probeServerOutcome.code}
                    </code>
                  </div>
                  <div data-testid="d4-isolation-probe-message">
                    {probeServerOutcome.message}
                  </div>
                  <div className="text-slate-300">
                    Cuota actual de esta sesión tras la respuesta:{' '}
                    <strong data-testid="d4-isolation-probe-quota" className="text-white">
                      {probeServerOutcome.quotaText}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
