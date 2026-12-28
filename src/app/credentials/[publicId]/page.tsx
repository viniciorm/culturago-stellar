import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Building,
  Calendar,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  GitCompareArrows,
  Info,
  Layers,
  MapPin,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { PublicLayout } from '@/components/PublicLayout';
import { explorerUrlForContract, explorerUrlForTx } from '@/infrastructure/config/env';
import {
  CredentialV2Service,
  type PublicCredentialView,
} from '@/infrastructure/credentials/v2/CredentialV2Service';
import {
  applySyntheticDevDemoVariant,
  isDevEnvironmentForPublicDemo,
  recomputePresentedDigestV2,
  verifyPresentedCredentialV2,
  type PublicIntegrityStateV21,
  type PublicLifecycleStateV21,
  type PublicSuccessorVerificationV21,
  type PublicVerificationStateV2,
} from '@/infrastructure/credentials/v2/publicVerification';

export const dynamic = 'force-dynamic';

const ROLE_LABELS_ES: Record<string, string> = {
  dancer: 'Bailarina / Intérprete',
  teacher: 'Profesora',
  director: 'Directora',
  group_leader: 'Líder de grupo',
  photographer: 'Fotógrafo Oficial',
  cameraman: 'Camarógrafo Oficial',
  production: 'Producción',
  organizer: 'Organización',
};

function formatRoleLabelEs(role: string): string {
  return ROLE_LABELS_ES[role] ?? role;
}

interface StatusPresentationConfig {
  badgeClasses: string;
  panelClasses: string;
  explanation: string;
  icon: React.ReactNode;
}

function getVerificationPresentation(
  state: PublicVerificationStateV2
): StatusPresentationConfig {
  switch (state) {
    case 'confirmed':
      return {
        badgeClasses:
          'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold',
        panelClasses: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
        explanation:
          'La credencial se encuentra Activa en el almacenamiento persistente de Soroban y su huella SHA-256 recalculada coincide byte a byte (32 bytes) con el registro confirmado en Stellar Testnet.',
        icon: <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />,
      };
    case 'replaced':
      return {
        badgeClasses:
          'bg-indigo-50 border-indigo-200 text-indigo-900 font-semibold',
        panelClasses: 'bg-indigo-50/70 border-indigo-200 text-indigo-950',
        explanation:
          'Esta credencial original fue sustituida atómicamente en el registro Soroban V2.1 y ya no se encuentra vigente. Revisa abajo la credencial sucesora vinculada y su propio estado actual confirmado en Stellar.',
        icon: (
          <GitCompareArrows className="w-5 h-5 text-indigo-700 shrink-0" />
        ),
      };
    case 'mismatch':
      return {
        badgeClasses: 'bg-rose-50 border-rose-200 text-rose-800 font-semibold',
        panelClasses: 'bg-rose-50/70 border-rose-200 text-rose-950',
        explanation:
          'La huella SHA-256 recalculada desde el contenido presentado en esta ficha no coincide con el registro de 32 bytes leído desde Stellar Testnet.',
        icon: <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />,
      };
    case 'revoked':
      return {
        badgeClasses: 'bg-rose-50 border-rose-200 text-rose-700 font-semibold',
        panelClasses: 'bg-rose-50/70 border-rose-200 text-rose-950',
        explanation:
          'Esta credencial figura como revocada y ya no se encuentra vigente. Su integridad histórica de huella se evalúa por separado del estado de vigencia.',
        icon: <XCircle className="w-5 h-5 text-rose-600 shrink-0" />,
      };
    case 'pending':
      return {
        badgeClasses:
          'bg-amber-50 border-amber-300 text-amber-900 font-semibold',
        panelClasses: 'bg-amber-50/70 border-amber-200 text-amber-950',
        explanation:
          'Existe una operación de emisión en curso o pendiente de confirmación en Stellar Testnet. Este estado no invalida la credencial ni equivale a una coincidencia confirmada.',
        icon: <Clock className="w-5 h-5 text-amber-700 shrink-0" />,
      };
    case 'absent':
      return {
        badgeClasses:
          'bg-amber-50 border-amber-300 text-amber-900 font-semibold',
        panelClasses: 'bg-amber-50/70 border-amber-200 text-amber-950',
        explanation:
          'La consulta de solo lectura a Stellar Testnet respondió válidamente sin encontrar un registro activo para el identificador de esta credencial.',
        icon: <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />,
      };
    case 'unavailable':
      return {
        badgeClasses:
          'bg-amber-50 border-amber-300 text-amber-950 font-semibold',
        panelClasses: 'bg-amber-50/80 border-amber-300 text-amber-950',
        explanation:
          'No se pudo confirmar el estado actual en Stellar Testnet en este momento (fallo de consulta RPC o respuesta inválida del registro Soroban). No es posible confirmar vigencia ni coincidencia en cadena hasta reintentar.',
        icon: <RefreshCw className="w-5 h-5 text-amber-700 shrink-0" />,
      };
    case 'draft':
      return {
        badgeClasses:
          'bg-stone-100 border-stone-300 text-stone-700 font-medium',
        panelClasses: 'bg-stone-50 border-stone-200 text-stone-800',
        explanation:
          'Este registro corresponde a un borrador local en CulturaGO y aún no ha sido emitido ni registrado en Stellar Testnet.',
        icon: <Clock className="w-5 h-5 text-stone-500 shrink-0" />,
      };
    case 'local':
    default:
      return {
        badgeClasses:
          'bg-stone-100 border-stone-300 text-stone-700 font-medium',
        panelClasses: 'bg-stone-50 border-stone-200 text-stone-800',
        explanation:
          'Esta credencial se encuentra registrada localmente en CulturaGO sin una operación de anclaje confirmada en Stellar Testnet.',
        icon: <Clock className="w-5 h-5 text-stone-500 shrink-0" />,
      };
  }
}

function getLifecyclePillClasses(state: PublicLifecycleStateV21): string {
  switch (state) {
    case 'active':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 'revoked':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case 'replaced':
      return 'bg-indigo-100 text-indigo-900 border-indigo-300';
    case 'unavailable':
    case 'absent':
    case 'pending':
      return 'bg-amber-100 text-amber-950 border-amber-300';
    default:
      return 'bg-stone-200 text-stone-800 border-stone-300';
  }
}

function getIntegrityPillClasses(state: PublicIntegrityStateV21): string {
  switch (state) {
    case 'intact':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 'mismatch':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case 'unverified':
    default:
      return 'bg-stone-200 text-stone-800 border-stone-300';
  }
}

function getSuccessorCardTheme(
  state: PublicSuccessorVerificationV21['verificationState']
): {
  cardClasses: string;
  pillClasses: string;
  icon: React.ReactNode;
} {
  switch (state) {
    case 'active':
      return {
        cardClasses: 'bg-emerald-50/75 border-emerald-300 text-emerald-950',
        pillClasses: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        icon: <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />,
      };
    case 'revoked':
      return {
        cardClasses: 'bg-rose-50/80 border-rose-300 text-rose-950',
        pillClasses: 'bg-rose-100 text-rose-900 border-rose-300',
        icon: <XCircle className="w-4 h-4 text-rose-700 shrink-0" />,
      };
    case 'replaced':
      return {
        cardClasses: 'bg-indigo-50/75 border-indigo-300 text-indigo-950',
        pillClasses: 'bg-indigo-100 text-indigo-900 border-indigo-300',
        icon: (
          <GitCompareArrows className="w-4 h-4 text-indigo-700 shrink-0" />
        ),
      };
    case 'unavailable':
    case 'absent':
    default:
      return {
        cardClasses: 'bg-amber-50/85 border-amber-300 text-amber-950',
        pillClasses: 'bg-amber-100 text-amber-950 border-amber-300',
        icon: <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />,
      };
  }
}

export async function CredentialV2PublicView({
  credential,
  demoModeParam,
}: {
  credential: PublicCredentialView;
  demoModeParam?: string | null;
}) {
  const isDev = isDevEnvironmentForPublicDemo();
  const demoResolution = applySyntheticDevDemoVariant(
    credential,
    demoModeParam
  );
  const effectiveView = demoResolution.view;

  // Ensure single-source integrity: if a synthetic DEV variant is active OR if the
  // presented view fields diverge from the precomputed verification digest, re-verify
  // directly from `effectiveView` so display and digest calculation never diverge.
  const currentCheck = recomputePresentedDigestV2(effectiveView);
  const needsLiveReverification =
    demoResolution.activeDemoMode !== null ||
    !effectiveView.stellar ||
    effectiveView.stellar.recomputedDigest !== currentCheck.recomputedDigest;

  const { presentedPayload, stellar } = needsLiveReverification
    ? await verifyPresentedCredentialV2(
        effectiveView,
        effectiveView.historicalOperation ??
          (effectiveView.stellar
            ? {
                phase: effectiveView.stellar.phase,
                txHash: effectiveView.stellar.txHash,
                ledger:
                  effectiveView.stellar.historicalLedger ??
                  effectiveView.stellar.ledger,
                expectedDigest: effectiveView.stellar.historicalExpectedDigest,
              }
            : null),
        {
          contractId:
            effectiveView.registryContractId ??
            effectiveView.stellar?.contractId ??
            undefined,
          simulateUnavailableForSyntheticDemo:
            demoResolution.activeDemoMode === 'unavailable',
          simulateSuccessorUnavailableForSyntheticDemo:
            demoResolution.activeDemoMode === 'successor-unavailable',
        }
      )
    : {
        presentedPayload: currentCheck.presentedPayload,
        stellar: effectiveView.stellar!,
      };

  const statusUi = getVerificationPresentation(stellar.verificationState);
  const qrUrl = `/api/credentials/${encodeURIComponent(presentedPayload.public_id)}/qr`;
  const pdfUrl = `/api/credentials/${encodeURIComponent(presentedPayload.public_id)}/pdf`;

  const contractExplorerUrl = stellar.contractId
    ? explorerUrlForContract(stellar.contractId)
    : null;
  const issueTxExplorerUrl = stellar.txHash
    ? explorerUrlForTx(stellar.txHash)
    : null;
  const replaceTxExplorerUrl = stellar.replaceTxHash
    ? explorerUrlForTx(stellar.replaceTxHash)
    : null;
  const revokeTxExplorerUrl = stellar.revokeTxHash
    ? explorerUrlForTx(stellar.revokeTxHash)
    : null;

  // Render every covered field strictly from `presentedPayload` (the exact object hashed)
  const subjectDisplayName = presentedPayload.subject.artistic_name
    ? `${presentedPayload.subject.display_name} ("${presentedPayload.subject.artistic_name}")`
    : presentedPayload.subject.display_name;

  // Pair covered evidence items with optional non-covered descriptive notes
  const notesByKey = new Map<string, { id: string; notes: string | null }>();
  for (const ev of effectiveView.evidences) {
    const key = `${ev.sourceType}|${ev.sourceId}|${ev.evidenceRole}`;
    if (!notesByKey.has(key)) {
      notesByKey.set(key, { id: ev.id, notes: ev.notes ?? null });
    }
  }
  const hasAdditionalEvidenceNotes = effectiveView.evidences.some((ev) =>
    Boolean(ev.notes)
  );

  const openDetailsByDefault =
    demoResolution.activeDemoMode !== null ||
    stellar.verificationState === 'mismatch' ||
    stellar.verificationState === 'unavailable' ||
    stellar.verificationState === 'replaced' ||
    stellar.verificationState === 'revoked';

  const lifecycleSummaryText = (() => {
    switch (stellar.lifecycleState) {
      case 'active':
        return `Vigente en Stellar Testnet${
          stellar.ledger ? ` · emitida en ledger ${stellar.ledger}` : ''
        } (revoked = false${
          stellar.protocolVersion === 'v2.1'
            ? ', sin sucesora en get_successor'
            : ''
        }).`;
      case 'revoked':
        if (stellar.revokedOnChain) {
          return `No vigente — revocación confirmada en Soroban${
            stellar.revokedLedger ? ` en el ledger ${stellar.revokedLedger}` : ''
          }${
            stellar.ledger
              ? ` (emitida originalmente en ledger ${stellar.ledger})`
              : ''
          }.`;
        }
        return 'No vigente — credencial marcada como revocada.';
      case 'replaced':
        return `No vigente — sustituida en Soroban${
          stellar.replacedLedger ? ` en el ledger ${stellar.replacedLedger}` : ''
        }${
          stellar.successor?.publicId
            ? ` por ${stellar.successor.publicId}`
            : ''
        } (get_successor confirmado).`;
      case 'unavailable':
        return 'En este momento no se pudo confirmar en Stellar si la credencial está activa, reemplazada o revocada.';
      case 'absent':
        return 'El contrato en Stellar Testnet no devolvió un registro para este identificador.';
      case 'pending':
        return 'Operación de emisión en curso o pendiente de confirmación en Stellar Testnet.';
      case 'draft':
        return 'Borrador local aún no emitido en Stellar Testnet.';
      case 'local':
      default:
        return 'Registro local sin confirmación en Stellar Testnet.';
    }
  })();

  const integritySummaryText = (() => {
    if (stellar.integrityState === 'intact') {
      return stellar.isCurrentlyValid
        ? 'La huella SHA-256 recalculada desde esta ficha coincide byte a byte (32/32 B) con metadata_hash en Soroban.'
        : 'La huella SHA-256 recalculada coincide byte a byte (32/32 B) con metadata_hash en Soroban: el contenido histórico permanece íntegro aunque la credencial ya no esté vigente.';
    }
    if (stellar.integrityState === 'mismatch') {
      return 'El contenido visible difiere del digest SHA-256 de 32 bytes registrado en el almacenamiento de Soroban.';
    }
    return 'No se pudo contrastar la huella de 32 bytes contra el contrato en Stellar Testnet en esta consulta.';
  })();

  return (
    <PublicLayout>
      <div className="max-w-4xl mx-auto space-y-6 pb-12">
        {/* Environment banner if dev */}
        {isDev && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-wide uppercase px-2 py-0.5 rounded-md bg-amber-200 text-amber-950 text-xs">
                  DEV
                </span>
                <span>
                  Ambiente de Desarrollo / Pruebas — CulturaGO Stellar Testnet
                </span>
              </div>
              <span className="text-xs text-amber-700 font-mono">
                {presentedPayload.public_id}
              </span>
            </div>
            {demoResolution.activeDemoMode === 'mismatch' && (
              <div
                data-testid="dev-synthetic-demo-banner"
                className="text-xs rounded-lg bg-amber-100/90 border border-amber-300 p-2.5 text-amber-950"
              >
                <strong>Variante sintética de demostración (Discrepancia de huella):</strong>{' '}
                se alteró en memoria el campo visible cubierto{' '}
                <code className="font-mono font-semibold">
                  {demoResolution.alteredField}
                </code>{' '}
                (valor original:{' '}
                <span className="font-mono">
                  &ldquo;{demoResolution.originalValue}&rdquo;
                </span>
                ) sin modificar la base de datos ni el registro en Stellar
                Testnet.
              </div>
            )}
            {demoResolution.activeDemoMode === 'unavailable' && (
              <div
                data-testid="dev-synthetic-demo-banner"
                className="text-xs rounded-lg bg-amber-100/90 border border-amber-300 p-2.5 text-amber-950"
              >
                <strong>Simulación controlada de indisponibilidad de Stellar RPC:</strong>{' '}
                fallo de lectura RPC acotado únicamente a esta consulta sintética
                de demostración; la credencial base y el servicio general
                permanecen operativos.
              </div>
            )}
            {demoResolution.activeDemoMode === 'successor-unavailable' && (
              <div
                data-testid="dev-synthetic-demo-banner"
                className="text-xs rounded-lg bg-amber-100/90 border border-amber-300 p-2.5 text-amber-950"
              >
                <strong>
                  Simulación controlada de fallo parcial RPC (lectura de sucesora):
                </strong>{' '}
                la credencial original se lee normalmente desde Soroban Testnet
                confirmando su reemplazo, mientras se simula un fallo RPC
                únicamente al consultar el estado actual de la credencial
                sucesora.
              </div>
            )}
          </div>
        )}

        {/* Explicit Stellar Unavailable Notice */}
        {stellar.verificationState === 'unavailable' && (
          <div
            data-testid="stellar-unavailable-alert"
            role="alert"
            className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5 shadow-xs space-y-2 text-amber-950"
          >
            <div className="flex items-center gap-2.5 font-bold text-sm sm:text-base">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
              <span>
                No se pudo confirmar el estado en Stellar en este momento
              </span>
            </div>
            <p className="text-xs sm:text-sm leading-relaxed text-amber-900">
              Falló la consulta de solo lectura al almacenamiento persistente de
              Soroban en Stellar Testnet (
              <code className="font-mono text-xs bg-amber-100 px-1.5 py-0.5 rounded">
                {stellar.failureKind ?? 'rpc_error'}
              </code>
              ). Mientras Stellar no esté disponible, esta ficha no puede
              confirmar si la credencial{' '}
              <code className="font-mono font-semibold">
                {presentedPayload.public_id}
              </code>{' '}
              permanece activa, fue reemplazada o fue revocada, ni verificar su
              huella contra el contrato.
            </p>
          </div>
        )}

        {/* Status Header */}
        <div className="p-6 rounded-2xl bg-white border border-stone-200/80 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs uppercase font-semibold text-stone-600 tracking-wider">
                  Verificación pública de credencial
                </span>
                <span
                  data-testid="credential-protocol-badge"
                  className="text-xs font-mono font-semibold text-[#5B3FD0] px-2 py-0.5 bg-[#5B3FD0]/10 border border-[#5B3FD0]/20 rounded-md"
                >
                  Registro {stellar.protocolVersion.toUpperCase()}
                </span>
                <span className="text-xs font-mono text-stone-600 px-2 py-0.5 bg-stone-100 rounded-md">
                  {presentedPayload.schema_version}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-serif font-bold text-stone-900">
                {presentedPayload.claim.display_label}
              </h1>
              <p
                data-testid="presented-display-subtitle"
                className="text-stone-600 text-sm sm:text-base"
              >
                {presentedPayload.claim.display_subtitle}
              </p>
              <div className="text-xs text-stone-500 pt-0.5">
                Credencial consultada:{' '}
                <code
                  data-testid="queried-credential-public-id"
                  className="font-mono font-semibold text-stone-800 bg-stone-100 px-1.5 py-0.5 rounded"
                >
                  {presentedPayload.public_id}
                </code>
              </div>
            </div>

            <div className="shrink-0">
              <div
                data-testid="public-verification-status"
                data-verification-state={stellar.verificationState}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm ${statusUi.badgeClasses}`}
              >
                {statusUi.icon}
                <span>{stellar.publicStatusLabel}</span>
              </div>
            </div>
          </div>

          <div
            data-testid="public-verification-explanation"
            className={`rounded-xl border p-3.5 text-xs sm:text-sm leading-relaxed ${statusUi.panelClasses}`}
          >
            {statusUi.explanation}
          </div>

          {/* Orthogonal Integrity vs Lifecycle Validity Grid */}
          <div
            data-testid="integrity-and-validity-grid"
            className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1"
          >
            {/* Card 1: Vigencia / Estado en Stellar */}
            <div
              data-testid="credential-lifecycle-card"
              className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  1. Vigencia en Stellar ({presentedPayload.public_id})
                </span>
                <span
                  data-testid="credential-lifecycle-badge"
                  data-lifecycle-state={stellar.lifecycleState}
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${getLifecyclePillClasses(
                    stellar.lifecycleState
                  )}`}
                >
                  {stellar.lifecycleLabel}
                </span>
              </div>
              <p className="text-xs text-stone-700 leading-relaxed">
                {lifecycleSummaryText}
              </p>
            </div>

            {/* Card 2: Integridad de la Huella del Contenido */}
            <div
              data-testid="credential-integrity-card"
              className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  2. Integridad de huella ({presentedPayload.public_id})
                </span>
                <span
                  data-testid="credential-integrity-badge"
                  data-integrity-state={stellar.integrityState}
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${getIntegrityPillClasses(
                    stellar.integrityState
                  )}`}
                >
                  {stellar.integrityLabel}
                </span>
              </div>
              <p className="text-xs text-stone-700 leading-relaxed">
                {integritySummaryText}
              </p>
            </div>
          </div>
        </div>

        {/* Visually Distinct Replacement Lineage Panel (A1 -> B1) */}
        {stellar.lifecycleState === 'replaced' && stellar.successor && (
          <section
            data-testid="credential-replacement-lineage"
            className="rounded-2xl bg-white border-2 border-indigo-200 shadow-sm p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <GitCompareArrows className="w-5 h-5 text-indigo-700 shrink-0" />
                <h2 className="text-base sm:text-lg font-bold text-stone-900">
                  Trazabilidad de reemplazo en Stellar (dos credenciales distintas)
                </h2>
              </div>
              {stellar.replacedLedger && (
                <span className="text-xs font-mono text-indigo-900 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">
                  Reemplazo atómico · Ledger {stellar.replacedLedger}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-11 gap-4 items-stretch">
              {/* Box A: Original Queried Credential (A1) */}
              <div
                data-testid="lineage-original-card"
                className="lg:col-span-5 rounded-xl border border-indigo-200 bg-indigo-50/55 p-4 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-900">
                      Credencial de este QR (original)
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">
                      Reemplazada
                    </span>
                  </div>
                  <div className="font-mono text-sm font-bold text-stone-900 break-all">
                    {presentedPayload.public_id}
                  </div>
                  <p className="text-xs text-stone-700 leading-relaxed">
                    {presentedPayload.claim.display_subtitle}
                    {stellar.ledger ? ` · Emitida en ledger ${stellar.ledger}` : ''}.
                    Dejó de estar vigente al registrarse el puntero{' '}
                    <code className="font-mono text-[11px] bg-white/80 px-1 py-0.5 rounded">
                      get_successor
                    </code>{' '}
                    en Soroban.
                  </p>
                </div>
                <div className="text-[11px] text-indigo-950 font-medium pt-2 border-t border-indigo-200/70">
                  Integridad histórica de {presentedPayload.public_id}:{' '}
                  <strong>{stellar.integrityLabel}</strong>
                </div>
              </div>

              {/* Directional Arrow Connector */}
              <div className="lg:col-span-1 flex items-center justify-center py-1">
                <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700">
                  <ArrowRight className="w-4 h-4 text-indigo-700" />
                </div>
              </div>

              {/* Box B: Linked Successor Credential (B1) confirmed by its OWN Soroban readback */}
              {(() => {
                const succ = stellar.successor!;
                const succTheme = getSuccessorCardTheme(succ.verificationState);
                return (
                  <div
                    data-testid="lineage-successor-card"
                    className={`lg:col-span-5 rounded-xl border p-4 space-y-3 flex flex-col justify-between ${succTheme.cardClasses}`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wider">
                          Credencial sucesora (lectura propia en Soroban)
                        </span>
                        <span
                          data-testid="successor-lifecycle-badge"
                          data-successor-state={succ.verificationState}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${succTheme.pillClasses}`}
                        >
                          {succTheme.icon}
                          <span>{succ.lifecycleLabel}</span>
                        </span>
                      </div>

                      <div
                        data-testid="successor-public-id"
                        className="font-mono text-sm font-bold break-all"
                      >
                        {succ.publicId ?? succ.credentialIdHex}
                      </div>

                      {succ.displaySubtitle && (
                        <div className="text-xs font-medium opacity-90">
                          {succ.displaySubtitle}
                        </div>
                      )}

                      {succ.verificationState === 'revoked' && (
                        <p className="text-xs leading-relaxed">
                          Confirmado mediante lectura independiente del registro de{' '}
                          <code className="font-mono font-semibold">
                            {succ.publicId ?? 'la sucesora'}
                          </code>{' '}
                          en Soroban: emitida en el ledger{' '}
                          <strong>{succ.issuedLedger ?? 'n/d'}</strong> y{' '}
                          <strong>
                            revocada en el ledger {succ.revokedLedger ?? 'n/d'}
                          </strong>
                          . Ninguna de las dos credenciales se encuentra vigente.
                        </p>
                      )}

                      {succ.verificationState === 'active' && (
                        <p className="text-xs leading-relaxed">
                          Confirmado mediante lectura independiente en Soroban:
                          emitida en el ledger{' '}
                          <strong>{succ.issuedLedger ?? 'n/d'}</strong> y
                          actualmente <strong>Activa</strong> (vigente).
                        </p>
                      )}

                      {succ.verificationState === 'replaced' && (
                        <p className="text-xs leading-relaxed">
                          Confirmado en Soroban: esta credencial sucesora fue a
                          su vez reemplazada posteriormente por otro registro.
                        </p>
                      )}

                      {succ.verificationState === 'absent' && (
                        <p className="text-xs leading-relaxed">
                          El puntero <code className="font-mono">get_successor</code>{' '}
                          existe en la credencial original, pero no se encontró
                          el registro de la sucesora en Soroban.
                        </p>
                      )}

                      {succ.verificationState === 'unavailable' && (
                        <div
                          data-testid="successor-unavailable-alert"
                          role="alert"
                          className="rounded-lg bg-amber-100/90 border border-amber-300 p-2.5 text-xs leading-relaxed text-amber-950"
                        >
                          <strong>
                            Reemplazo confirmado · estado actual de la sucesora
                            pendiente de verificación:
                          </strong>{' '}
                          se confirmó en Soroban que{' '}
                          <code className="font-mono font-semibold">
                            {presentedPayload.public_id}
                          </code>{' '}
                          fue reemplazada por{' '}
                          <code className="font-mono font-semibold">
                            {succ.publicId ?? succ.credentialIdHex.slice(0, 16)}
                          </code>
                          , pero falló la consulta RPC al leer el registro de la
                          sucesora ({succ.failureKind ?? 'rpc_error'}).
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-current/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                      <span>
                        Integridad sucesora:{' '}
                        <strong>{succ.integrityLabel}</strong>
                      </span>
                      {succ.publicUrl && (
                        <Link
                          href={succ.publicUrl}
                          data-testid="successor-credential-link"
                          className="inline-flex items-center gap-1 font-bold underline underline-offset-2 hover:opacity-80"
                        >
                          Abrir ficha de {succ.publicId}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>
        )}

        {/* Predecessor Provenance Notice when viewing a successor credential (such as B1) */}
        {stellar.predecessor && (
          <div
            data-testid="credential-predecessor-lineage"
            className="rounded-2xl bg-white border border-stone-200/90 shadow-xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-stone-700"
          >
            <div className="space-y-1">
              <div className="font-semibold text-stone-900 flex items-center gap-2">
                <GitCompareArrows className="w-4 h-4 text-[#5B3FD0] shrink-0" />
                <span>
                  Credencial sucesora (emitida por reemplazo atómico en Soroban
                  V2.1)
                </span>
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                El vínculo inverso{' '}
                <code className="font-mono bg-stone-100 px-1 py-0.5 rounded">
                  get_predecessor
                </code>{' '}
                en Soroban confirma que{' '}
                <code className="font-mono font-semibold text-stone-800">
                  {presentedPayload.public_id}
                </code>{' '}
                sustituyó a la credencial original{' '}
                <code className="font-mono font-semibold text-stone-800">
                  {stellar.predecessor.publicId ??
                    `${stellar.predecessor.credentialIdHex.slice(0, 16)}…`}
                </code>
                {stellar.predecessor.replacedLedger
                  ? ` en el ledger ${stellar.predecessor.replacedLedger}`
                  : ''}
                . El estado actual mostrado arriba (
                <strong>{stellar.lifecycleLabel}</strong>) pertenece a esta
                credencial sucesora.
              </p>
            </div>
            {stellar.predecessor.publicUrl && (
              <Link
                href={stellar.predecessor.publicUrl}
                data-testid="predecessor-credential-link"
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200/80 text-stone-800 font-semibold text-xs transition-colors"
              >
                Ver credencial original ({stellar.predecessor.publicId})
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        )}

        {/* Certificate Card */}
        <div className="rounded-2xl bg-white border border-stone-200/80 shadow-sm overflow-hidden">
          {/* Decorative header */}
          <div className="h-3 bg-linear-to-r from-[#5C061E] via-[#8A1434] to-[#C5A880]" />

          <div className="p-6 sm:p-8 space-y-8">
            {/* Subject Hero */}
            <div className="border-b border-stone-100 pb-6 space-y-2">
              <span className="text-xs uppercase font-semibold text-stone-600 tracking-wider flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#5C061E]" />
                Otorgado a
              </span>
              <div
                data-testid="presented-subject-name"
                className="text-2xl sm:text-3xl font-serif font-bold text-stone-900"
              >
                {subjectDisplayName}
              </div>
              {presentedPayload.claim.roles.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-stone-600 font-medium">
                    Rol(es):
                  </span>
                  {presentedPayload.claim.roles.map((r) => (
                    <span
                      key={r}
                      className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#5C061E]/5 text-[#5C061E] border border-[#5C061E]/15"
                    >
                      {formatRoleLabelEs(r)}
                    </span>
                  ))}
                  {presentedPayload.participation_mode && (
                    <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-stone-100 text-stone-600">
                      Modalidad:{' '}
                      {presentedPayload.participation_mode === 'solo'
                        ? 'Solista'
                        : presentedPayload.participation_mode === 'group'
                          ? 'Grupal'
                          : 'Institucional'}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Event & Organization Details Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-2">
                <span className="text-xs uppercase font-semibold text-stone-600 tracking-wider flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-[#5C061E]" />
                  Evento Cultural
                </span>
                <div className="font-semibold text-stone-800 text-lg">
                  {presentedPayload.event.name}
                  {presentedPayload.event.year
                    ? ` (${presentedPayload.event.year})`
                    : ''}
                </div>
                {presentedPayload.event.location && (
                  <div className="text-xs text-stone-600 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {presentedPayload.event.location}
                  </div>
                )}
                {presentedPayload.event.start_date && (
                  <div className="text-xs text-stone-600 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {presentedPayload.event.start_date}
                    {presentedPayload.event.end_date &&
                      ` al ${presentedPayload.event.end_date}`}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <span className="text-xs uppercase font-semibold text-stone-600 tracking-wider flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-[#5C061E]" />
                  Entidad Emisora
                </span>
                <div className="font-semibold text-stone-800 text-lg">
                  {presentedPayload.issuer.display_name}
                </div>
                <div className="text-xs text-stone-600">
                  Tipo:{' '}
                  <span className="font-medium capitalize">
                    {presentedPayload.issuer.kind}
                  </span>
                </div>
                {presentedPayload.claim.organization_name && (
                  <div className="text-xs text-stone-600 pt-1">
                    Agrupación / Escuela:{' '}
                    <span className="font-semibold text-stone-800">
                      {presentedPayload.claim.organization_name}
                    </span>
                  </div>
                )}
                {presentedPayload.claim.presentation_code && (
                  <div className="text-xs text-stone-600">
                    Código de Presentación:{' '}
                    <span className="font-mono font-semibold text-stone-800">
                      {presentedPayload.claim.presentation_code}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Evidences summary */}
            {presentedPayload.claim.evidences.length > 0 && (
              <div className="border-t border-stone-100 pt-6 space-y-3">
                <span className="text-xs uppercase font-semibold text-stone-600 tracking-wider flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[#5C061E]" />
                  Evidencias de Respaldo ({presentedPayload.claim.evidences.length})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {presentedPayload.claim.evidences.map((ev, i) => {
                    const extra = notesByKey.get(
                      `${ev.source_type}|${ev.source_id}|${ev.evidence_role}`
                    );
                    return (
                      <div
                        key={extra?.id || `${ev.source_id}-${i}`}
                        className="p-3 rounded-xl bg-stone-50 border border-stone-200/60 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-stone-800 capitalize">
                            {ev.evidence_role}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 bg-white border border-stone-200 rounded-md font-mono text-stone-600">
                            {ev.source_type}
                          </span>
                        </div>
                        <div className="font-mono text-stone-600 text-[11px] truncate">
                          ID: {ev.source_id}
                        </div>
                        {extra?.notes && (
                          <div className="pt-1 border-t border-stone-200/60 text-stone-600 text-[11px] space-y-0.5">
                            <div className="italic">{extra.notes}</div>
                            <div className="text-[10px] text-stone-500">
                              Nota descriptiva complementaria (fuera del digest
                              canónico)
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Actions & QR */}
            <div className="border-t border-stone-100 pt-6 flex flex-col sm:flex-row items-center justify-between gap-6">
              <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
                <a
                  href={pdfUrl}
                  download
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#5C061E] hover:bg-[#4A0518] text-white font-medium text-sm transition-colors shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  Descargar Certificado (PDF)
                </a>

                <a
                  href={qrUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 font-medium text-sm transition-colors"
                >
                  <QrCode className="w-4 h-4 text-stone-500" />
                  Ver Código QR
                </a>
              </div>

              {/* Inline QR preview */}
              <div className="flex items-center gap-4 bg-stone-50 border border-stone-200/60 p-3 rounded-xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrUrl}
                  alt={`QR ${presentedPayload.public_id}`}
                  className="w-20 h-20 bg-white rounded-lg p-1 border border-stone-200 shadow-2xs"
                />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-stone-800">
                    Código QR de consulta
                  </div>
                  <div className="text-stone-600">
                    Escanea para abrir esta ficha pública de verificación
                  </div>
                  <div className="font-mono text-stone-600 text-[11px]">
                    {presentedPayload.public_id}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Scope & Proof Limits Disclosure */}
        <div
          data-testid="verification-scope-and-limits"
          className="rounded-2xl bg-white border border-stone-200/80 shadow-xs p-6 space-y-3 text-xs sm:text-sm text-stone-700"
        >
          <div className="flex items-center gap-2 text-stone-900 font-semibold text-sm">
            <Info className="w-4 h-4 text-[#5C061E] shrink-0" />
            <span>Alcance y límites de la verificación</span>
          </div>
          <ul className="space-y-2 list-disc pl-5 leading-relaxed">
            <li>
              <strong>Integridad de los datos cubiertos por la huella:</strong>{' '}
              la coincidencia en Stellar Testnet acredita únicamente que los
              campos cubiertos por el esquema canónico{' '}
              <code className="font-mono text-xs bg-stone-100 px-1 py-0.5 rounded">
                culturago.credential.v2
              </code>{' '}
              (identificador público, familia, modalidad, emisor, sujeto,
              evento, reclamo/roles, referencias de evidencia y fecha de
              emisión) mantienen exactamente la misma huella SHA-256 de 32 bytes
              registrada en el contrato, evaluada por separado de su vigencia
              actual (activa, reemplazada o revocada).
            </li>
            <li>
              <strong>Respaldo de la participación cultural:</strong> la
              participación o rol cultural descrito es declarado y respaldado
              por la <strong>entidad emisora</strong> (
              {presentedPayload.issuer.display_name}); la comparación
              criptográfica del hash por sí sola no verifica de manera
              independiente la ocurrencia material del evento.
            </li>
            <li>
              <strong>
                Límites sobre identidad legal y acreditación del emisor:
              </strong>{' '}
              este resultado <strong>no certifica la identidad legal civil</strong>{' '}
              de la persona o agrupación ni constituye{' '}
              <strong>
                acreditación oficial o gubernamental de la autoridad del emisor
              </strong>
              . Stellar Testnet es una red de pruebas sujeta a expiración TTL y
              reinicios periódicos.
            </li>
            <li>
              <strong>Metadatos adicionales fuera de la huella:</strong>{' '}
              {hasAdditionalEvidenceNotes
                ? 'las notas descriptivas de evidencia visibles arriba, junto con '
                : ''}
              las referencias operativas de auditoría (hash de transacción,
              ledger, huella persistida en base de datos, estado de operación) y
              las representaciones descargables (PDF/QR) son metadatos
              complementarios que no forman parte del cálculo del digest de 32
              bytes.
            </li>
          </ul>
        </div>

        {/* Cryptographic & Technical Integrity Section */}
        <details
          open={openDetailsByDefault}
          className="group rounded-2xl bg-white border border-stone-200/80 shadow-xs overflow-hidden"
        >
          <summary className="flex items-center justify-between p-5 cursor-pointer select-none hover:bg-stone-50 transition-colors">
            <div className="flex items-center gap-2 text-stone-800 font-semibold text-sm">
              <ShieldCheck className="w-5 h-5 text-[#5C061E]" />
              <span>Detalles Técnicos e Integridad Criptográfica</span>
            </div>
            <ChevronDown className="w-4 h-4 text-stone-400 group-open:rotate-180 transition-transform" />
          </summary>

          <div className="p-6 border-t border-stone-100 bg-stone-50/50 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="text-stone-600 font-medium">
                  Versión de Esquema / Registro:
                </span>
                <div className="font-mono font-semibold text-stone-800 mt-0.5">
                  {presentedPayload.schema_version} (hash_schema = 2 ·{' '}
                  {stellar.protocolVersion.toUpperCase()})
                </div>
              </div>
              <div>
                <span className="text-stone-600 font-medium">
                  Algoritmo de Canonicalización:
                </span>
                <div className="font-mono font-semibold text-stone-800 mt-0.5">
                  RFC 8785 (JSON Canonicalization Scheme - JCS)
                </div>
              </div>
              <div>
                <span className="text-stone-600 font-medium">
                  Algoritmo de Resumen (Digest):
                </span>
                <div className="font-mono font-semibold text-stone-800 mt-0.5">
                  SHA-256 con Domain Separator
                </div>
              </div>
              <div>
                <span className="text-stone-600 font-medium">
                  Fecha de Emisión (UTC):
                </span>
                <div className="font-mono text-stone-800 mt-0.5">
                  {presentedPayload.issued_at}
                </div>
              </div>
            </div>

            <div>
              <span className="text-stone-600 font-medium">
                Huella recalculada desde el contenido presentado (SHA-256, 32
                bytes):
              </span>
              <div
                data-testid="recomputed-digest"
                className="font-mono break-all p-2.5 rounded-lg bg-stone-100 text-stone-900 border border-stone-200 mt-1 select-all"
              >
                {stellar.recomputedDigest}
              </div>
            </div>

            {stellar.readbackDigest && (
              <div>
                <span className="text-stone-600 font-medium">
                  Digest leído del contrato en Stellar Testnet (32 bytes):
                </span>
                <div
                  data-testid="contract-readback-digest"
                  className={`font-mono break-all p-2.5 rounded-lg border mt-1 select-all ${
                    stellar.digestMatches
                      ? 'bg-emerald-50 text-emerald-950 border-emerald-200'
                      : 'bg-rose-50 text-rose-950 border-rose-200'
                  }`}
                >
                  {stellar.readbackDigest}
                </div>
              </div>
            )}

            <div>
              <span className="text-stone-600 font-medium">
                Huella persistida en base de datos (referencia de auditoría):
              </span>
              <div
                data-testid="persisted-audit-digest"
                className="font-mono break-all p-2.5 rounded-lg bg-stone-100 text-stone-700 border border-stone-200 mt-1 select-all"
              >
                {stellar.persistedDigest}
              </div>
            </div>

            {(stellar.confirmed ||
              stellar.verificationState === 'replaced' ||
              (stellar.verificationState === 'revoked' &&
                stellar.readbackDigest !== null)) && (
              <div className="p-3.5 rounded-xl bg-white border border-stone-200 space-y-2">
                <div className="font-semibold text-stone-900">
                  {stellar.confirmed
                    ? 'Anclaje Soroban Confirmado (Stellar Testnet)'
                    : 'Registro Soroban leído en Stellar Testnet (almacenamiento persistente)'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-stone-800">
                  {stellar.ledger != null && (
                    <div>
                      <span className="text-stone-600 font-medium">
                        Ledger de emisión:
                      </span>{' '}
                      <span className="font-mono font-semibold">
                        {stellar.ledger}
                      </span>
                    </div>
                  )}
                  {stellar.replacedLedger != null && (
                    <div>
                      <span className="text-stone-600 font-medium">
                        Ledger de reemplazo:
                      </span>{' '}
                      <span className="font-mono font-semibold">
                        {stellar.replacedLedger}
                      </span>
                    </div>
                  )}
                  {stellar.revokedLedger != null && (
                    <div>
                      <span className="text-stone-600 font-medium">
                        Ledger de revocación:
                      </span>{' '}
                      <span className="font-mono font-semibold">
                        {stellar.revokedLedger}
                      </span>
                    </div>
                  )}
                  {stellar.contractId && (
                    <div className="break-all">
                      <span className="text-stone-600 font-medium">
                        Contrato:
                      </span>{' '}
                      {contractExplorerUrl ? (
                        <a
                          href={contractExplorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-[#5B3FD0] hover:underline inline-flex items-center gap-1"
                        >
                          {stellar.contractId}
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="font-mono">{stellar.contractId}</span>
                      )}
                    </div>
                  )}
                </div>
                {stellar.txHash && (
                  <div className="break-all">
                    <span className="text-stone-600 font-medium">
                      Tx Emisión:
                    </span>{' '}
                    {issueTxExplorerUrl ? (
                      <a
                        href={issueTxExplorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[#5B3FD0] hover:underline"
                      >
                        {stellar.txHash}
                      </a>
                    ) : (
                      <span className="font-mono text-stone-900">
                        {stellar.txHash}
                      </span>
                    )}
                  </div>
                )}
                {stellar.replaceTxHash && (
                  <div className="break-all">
                    <span className="text-stone-600 font-medium">
                      Tx Reemplazo:
                    </span>{' '}
                    {replaceTxExplorerUrl ? (
                      <a
                        href={replaceTxExplorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[#5B3FD0] hover:underline"
                      >
                        {stellar.replaceTxHash}
                      </a>
                    ) : (
                      <span className="font-mono text-stone-900">
                        {stellar.replaceTxHash}
                      </span>
                    )}
                  </div>
                )}
                {stellar.revokeTxHash && (
                  <div className="break-all">
                    <span className="text-stone-600 font-medium">
                      Tx Revocación:
                    </span>{' '}
                    {revokeTxExplorerUrl ? (
                      <a
                        href={revokeTxExplorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[#5B3FD0] hover:underline"
                      >
                        {stellar.revokeTxHash}
                      </a>
                    ) : (
                      <span className="font-mono text-stone-900">
                        {stellar.revokeTxHash}
                      </span>
                    )}
                  </div>
                )}
                {stellar.revokedReasonHash && (
                  <div className="break-all">
                    <span className="text-stone-600 font-medium">
                      Hash de motivo de revocación (32 B):
                    </span>{' '}
                    <span className="font-mono text-stone-800">
                      {stellar.revokedReasonHash}
                    </span>
                  </div>
                )}
              </div>
            )}

            {!stellar.confirmed &&
              stellar.verificationState !== 'replaced' &&
              !(
                stellar.verificationState === 'revoked' &&
                stellar.readbackDigest !== null
              ) &&
              (stellar.txHash ||
                stellar.historicalLedger != null ||
                stellar.contractId ||
                stellar.phase) && (
                <div className="p-3.5 rounded-xl bg-stone-100 border border-stone-200 space-y-1.5 text-stone-800">
                  <div className="font-semibold text-stone-900">
                    Referencias operativas e históricas de auditoría (sin
                    confirmación actual en Stellar)
                  </div>
                  {stellar.phase && (
                    <div>
                      <span className="text-stone-600 font-medium">
                        Fase operación histórica:
                      </span>{' '}
                      <span className="font-mono">{stellar.phase}</span>
                    </div>
                  )}
                  {stellar.historicalLedger != null && (
                    <div>
                      <span className="text-stone-600 font-medium">
                        Ledger histórico registrado:
                      </span>{' '}
                      <span className="font-mono">
                        {stellar.historicalLedger}
                      </span>
                    </div>
                  )}
                  {stellar.contractId && (
                    <div className="break-all">
                      <span className="text-stone-600 font-medium">
                        Contrato consultado:
                      </span>{' '}
                      <span className="font-mono">{stellar.contractId}</span>
                    </div>
                  )}
                  {stellar.txHash && (
                    <div className="break-all">
                      <span className="text-stone-600 font-medium">
                        Tx Hash histórico:
                      </span>{' '}
                      <span className="font-mono">{stellar.txHash}</span>
                    </div>
                  )}
                  {stellar.failureKind && (
                    <div>
                      <span className="text-stone-600 font-medium">
                        Diagnóstico de consulta:
                      </span>{' '}
                      <span className="font-mono">{stellar.failureKind}</span>
                    </div>
                  )}
                </div>
              )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-stone-700">
              <div className="break-all">
                <span className="text-stone-600 font-medium">
                  Identificador en contrato (credential_id):
                </span>{' '}
                <span className="font-mono">{stellar.credentialIdHex}</span>
              </div>
              {stellar.scopeIdHex && (
                <div className="break-all">
                  <span className="text-stone-600 font-medium">
                    Alcance V2 (scope_id):
                  </span>{' '}
                  <span className="font-mono">{stellar.scopeIdHex}</span>
                </div>
              )}
              {stellar.successorIdHex && (
                <div className="break-all">
                  <span className="text-stone-600 font-medium">
                    get_successor (32 B):
                  </span>{' '}
                  <span className="font-mono">{stellar.successorIdHex}</span>
                </div>
              )}
              {stellar.predecessorIdHex && (
                <div className="break-all">
                  <span className="text-stone-600 font-medium">
                    get_predecessor (32 B):
                  </span>{' '}
                  <span className="font-mono">{stellar.predecessorIdHex}</span>
                </div>
              )}
            </div>

            <div>
              <span className="text-stone-600 font-medium">
                Canonical Payload Presentado (JSON):
              </span>
              <pre className="mt-1 p-3 rounded-lg bg-stone-900 text-stone-100 font-mono text-[11px] overflow-x-auto max-h-72 select-all leading-relaxed">
                {JSON.stringify(presentedPayload, null, 2)}
              </pre>
            </div>
          </div>
        </details>
      </div>
    </PublicLayout>
  );
}

interface CredentialPageProps {
  params: Promise<{ publicId: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function CredentialV2PublicPage({
  params,
  searchParams,
}: CredentialPageProps) {
  const { publicId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const rawDemo = resolvedSearchParams?.demo;
  const demoModeParam = Array.isArray(rawDemo) ? rawDemo[0] : rawDemo;

  const service = new CredentialV2Service();
  const cred = await service.getCredentialByPublicId(publicId, {
    skipStellarReadback: Boolean(demoModeParam),
  });

  if (!cred) {
    notFound();
  }

  return CredentialV2PublicView({ credential: cred, demoModeParam });
}
