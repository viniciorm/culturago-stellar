import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FlaskConical, QrCode, GitCompareArrows, ShieldCheck } from 'lucide-react';
import { PublicLayout } from '@/components/PublicLayout';
import { BrandIsotipo } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { isPersistenceConfigured, getPublicConfig } from '@/infrastructure/config/env';
import { getActorFromSession } from '@/infrastructure/auth/getActorFromSession';
import { assertRole } from '@/infrastructure/auth/actorContext';
import {
  getDedicatedDemoTestnetSignerConfig,
  getV21RegistryContractId,
  isDemoOrganizerSessionBootstrapAllowed,
} from '@/infrastructure/credentials/v21/DemoControlsService';
import { listEntities, listCredentials } from '@/app/dashboard/credenciales/actions';
import { checkIn } from './actions';
import { listConfirmedParticipationsForOperator } from './credential-v2-actions';
import {
  getOrganizerV21SessionSnapshot,
  startDemoOrganizerSessionAction,
} from './credential-v21-actions';
import IssueCredentialForm from './IssueCredentialForm';
import IssueCredentialV2Form from './IssueCredentialV2Form';
import OrganizerV21LifecyclePanel from './OrganizerV21LifecyclePanel';
import RevokeCredentialForm from './RevokeCredentialForm';

interface PageProps {
  searchParams?: Promise<{ ok?: string; error?: string }> | { ok?: string; error?: string };
}

export default async function OrganizerPanel({ searchParams }: PageProps) {
  const actor = await getActorFromSession();
  const demoBootstrapAllowed = isDemoOrganizerSessionBootstrapAllowed();

  if (!actor) {
    if (!demoBootstrapAllowed) {
      redirect('/login');
    }

    const config = getPublicConfig();
    let v21ContractId: string | null = null;
    try {
      v21ContractId = getV21RegistryContractId();
    } catch {
      v21ContractId = config.credentialRegistryV21ContractId ?? null;
    }

    return (
      <PublicLayout>
        <div className="max-w-3xl mx-auto space-y-6 py-2 sm:py-6">
          <div className="space-y-2">
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#5B3FD0]/10 border border-[#5B3FD0]/25 text-xs font-semibold text-[#5B3FD0]">
                <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                Demo Autoservicio · Stellar Testnet V2.1
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#20B7A6]/12 border border-[#20B7A6]/30 text-[11px] font-semibold text-[#117A6E]">
                Sin invitación · Sin passkey
              </span>
            </div>
            <h1 className="font-sans text-2xl sm:text-3xl font-bold tracking-tight text-[#171A2C]">
              Panel del organizador — Demo Autoservicio en Stellar Testnet
            </h1>
            <p className="text-[#171A2C]/70 text-xs sm:text-sm break-all">
              Red: <code className="font-mono text-[#171A2C]">{config.environment}</code> · Registro Soroban V2.1:{' '}
              <code className="font-mono text-[#171A2C] break-all">
                {v21ContractId ?? 'no configurado'}
              </code>
            </p>
          </div>

          <section
            data-testid="d2-start-demo-session-card"
            className="bg-[#171A2C] text-[#FAF9F6] border border-[#5B3FD0]/35 rounded-2xl overflow-hidden shadow-lg"
          >
            <div className="h-1.5 bg-linear-to-r from-[#5B3FD0] via-[#E65378] to-[#20B7A6]" />
            <div className="p-5 sm:p-8 space-y-5 relative">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <h2 className="font-sans font-bold text-lg sm:text-xl text-[#FAF9F6]">
                    Iniciar sesión demo sintética aislada en Stellar Testnet
                  </h2>
                  <p className="text-xs sm:text-sm text-[#FAF9F6]/80 leading-relaxed">
                    Inicia inmediatamente sin código de invitación, passkey ni asistencia del equipo. Cada sesión recibe participaciones sintéticas exclusivas para{' '}
                    <strong className="text-white">Agrupación Danza Viva Sintética</strong>, opera únicamente sobre sus propias credenciales mediante un firmante dedicado de Testnet con envíos serializados y respeta cuotas de escritura por sesión y por día.
                  </p>
                </div>
                <div className="hidden sm:flex w-10 h-10 rounded-xl bg-white/8 border border-white/15 items-center justify-center shrink-0">
                  <BrandIsotipo variant="invertido" className="w-6 h-6" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-white/6 border border-white/12 p-3.5 space-y-1">
                  <div className="font-semibold text-[#20B7A6] flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    1. Emitir A y guardar QR
                  </div>
                  <p className="text-[#FAF9F6]/75 leading-relaxed">
                    Emite una credencial sintética A y descarga o copia su QR original antes de modificarla.
                  </p>
                </div>
                <div className="rounded-xl bg-white/6 border border-white/12 p-3.5 space-y-1">
                  <div className="font-semibold text-[#E65378] flex items-center gap-1.5">
                    <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
                    2. Reemplazar A → B y revocar B
                  </div>
                  <p className="text-[#FAF9F6]/75 leading-relaxed">
                    Sustituye A por B en una transacción Soroban atómica y luego revoca la sucesora B.
                  </p>
                </div>
                <div className="rounded-xl bg-white/6 border border-white/12 p-3.5 space-y-1">
                  <div className="font-semibold text-indigo-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    3. Verificar QR sin sesión
                  </div>
                  <p className="text-[#FAF9F6]/75 leading-relaxed">
                    Abre el QR original de A en otro navegador sin sesión: verás A reemplazada y B revocada.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-wrap pt-1">
                <form action={startDemoOrganizerSessionAction}>
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    data-testid="d2-start-demo-session-button"
                  >
                    Iniciar sesión demo sintética aislada
                  </Button>
                </form>
                <Link
                  href="/verify"
                  className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/16 border border-white/15 text-[#FAF9F6] text-sm font-medium transition-colors"
                >
                  Abrir validador público QR
                </Link>
                <Link
                  href="/login"
                  className="px-4 py-2 rounded-lg bg-transparent hover:bg-white/8 border border-white/15 text-[#FAF9F6]/80 text-sm transition-colors"
                >
                  Acceder con passkey de operador
                </Link>
              </div>
            </div>
          </section>
        </div>
      </PublicLayout>
    );
  }

  assertRole(actor, 'admin', 'organizer', 'operator');

  const config = getPublicConfig();
  const persistence = isPersistenceConfigured();
  const resolvedParams = searchParams ? await Promise.resolve(searchParams) : undefined;

  const message = resolvedParams?.ok ? `Acción completada: ${resolvedParams.ok}` : null;
  const error = resolvedParams?.error ? resolvedParams.error : null;

  let v21ContractId: string | null = config.credentialRegistryV21ContractId ?? null;
  try {
    v21ContractId = getV21RegistryContractId();
  } catch {
    // Not configured in V2-only runs
  }

  let dedicatedSignerAddress: string | null =
    process.env.STELLAR_TESTNET_DEMO_SIGNER_ADDRESS?.trim() ||
    process.env.STELLAR_TESTNET_OPERATOR_ADDRESS?.trim() ||
    null;
  let mutationsEnabled = process.env.CULTURAGO_ALLOW_TESTNET_MUTATIONS === 'true';
  try {
    const signer = getDedicatedDemoTestnetSignerConfig();
    dedicatedSignerAddress = signer.signerAddress;
    mutationsEnabled = true;
  } catch {
    // Read-only or simulated environment
  }

  const v21Snapshot = persistence
    ? await getOrganizerV21SessionSnapshot()
    : null;
  const isDemoSession = Boolean(v21Snapshot?.demoSession);

  const confirmedParticipations =
    persistence && !isDemoSession
      ? await listConfirmedParticipationsForOperator()
      : [];
  const entities =
    persistence && !isDemoSession && actor.role === 'admin'
      ? await listEntities()
      : [];
  const credentials =
    persistence && !isDemoSession && actor.role === 'admin'
      ? await listCredentials()
      : [];

  const people = entities.filter((e) => e.type === 'person');
  const organizations = entities.filter((e) => e.type === 'organization');
  const events = entities.filter((e) => e.type === 'event');

  return (
    <PublicLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="bg-[#171A2C] text-[#FAF9F6] rounded-2xl p-5 sm:p-6 border border-[#171A2C]/15 shadow-sm">
          <h1 className="font-sans text-xl sm:text-2xl font-bold mb-1.5">
            Panel del organizador
          </h1>
          <p className="text-[#FAF9F6]/75 text-xs sm:text-sm break-all leading-relaxed">
            Red: <code className="font-mono text-white">{config.environment}</code> · Operador:{' '}
            <code className="font-mono text-white">{actor.role}</code> · Contrato V2:{' '}
            <code className="font-mono text-white break-all">
              {config.credentialRegistryContractId ?? 'no configurado'}
            </code>
            {v21ContractId ? (
              <>
                {' · '}Contrato V2.1:{' '}
                <code className="font-mono text-white break-all">{v21ContractId}</code>
              </>
            ) : (
              ''
            )}
          </p>
        </div>

        {!persistence && (
          <div className="p-4 bg-amber-950 border border-amber-700 rounded-xl text-amber-100 text-sm">
            El panel del organizador requiere <code className="font-mono">DATABASE_URL</code> y las tablas de identidad (0002).
            Mientras tanto, usa las páginas de <em>Dashboard</em> para gestionar personas y credenciales.
          </div>
        )}

        {message && (
          <div className="p-4 bg-emerald-950 border border-emerald-700 rounded-xl text-emerald-100 text-sm">
            {message}
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-950 border border-red-700 rounded-xl text-red-100 text-sm">
            {error}
          </div>
        )}

        {v21Snapshot && (isDemoSession || Boolean(v21ContractId)) && (
          <OrganizerV21LifecyclePanel
            initialSnapshot={v21Snapshot}
            v21ContractId={v21ContractId}
            dedicatedSignerAddress={dedicatedSignerAddress}
            mutationsEnabled={mutationsEnabled}
            demoBootstrapAllowed={demoBootstrapAllowed}
          />
        )}

        {!isDemoSession && (
          <div className="text-slate-100 space-y-6">
            <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-6">
              <h2 className="font-semibold text-lg mb-1">
                Emisión Credential V2 — Familia Participant
              </h2>
              <p className="text-sm text-slate-400 mb-4">
                Seleccioná una participación confirmada vinculada a tu organización emisora. El servidor valida tu sesión de operador, el emisor, el sujeto, el evento y la evidencia antes de emitir.
              </p>
              <IssueCredentialV2Form
                participations={confirmedParticipations}
                disabled={!persistence}
              />
            </section>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-slate-900 rounded-xl p-5 sm:p-6">
                <h2 className="font-semibold mb-2">Check-in / Confirmar</h2>
                <p className="text-sm text-slate-400">Confirma la participación de una persona en un evento.</p>
                <form action={checkIn} className="mt-4 space-y-3">
                  <select name="subjectId" required disabled={!persistence} className="w-full bg-slate-800 rounded p-2 text-sm disabled:opacity-50">
                    <option value="">Sujeto (persona)</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>{p.display_name}</option>
                    ))}
                  </select>
                  <select name="eventId" required disabled={!persistence} className="w-full bg-slate-800 rounded p-2 text-sm disabled:opacity-50">
                    <option value="">Evento</option>
                    {events.map((e) => (
                      <option key={e.id} value={e.id}>{e.display_name}</option>
                    ))}
                  </select>
                  <button type="submit" disabled={!persistence} className="w-full px-4 py-2 bg-slate-800 rounded hover:bg-slate-700 disabled:opacity-50">
                    Confirmar
                  </button>
                </form>
              </div>

              <div className="bg-slate-900 rounded-xl p-5 sm:p-6">
                <h2 className="font-semibold mb-2">Emitir credencial (V1 Legacy)</h2>
                <p className="text-sm text-slate-400">Prepara y registra la emisión de una credencial V1.</p>
                <IssueCredentialForm
                  environment={config.environment}
                  walletAddress={actor.walletAddress ?? ''}
                  people={people}
                  organizations={organizations}
                  events={events}
                  disabled={!persistence}
                />
              </div>

              <div className="bg-slate-900 rounded-xl p-5 sm:p-6">
                <h2 className="font-semibold mb-2">Revocar</h2>
                <p className="text-sm text-slate-400">Revoca una credencial vigente con motivo.</p>
                <RevokeCredentialForm
                  environment={config.environment}
                  walletAddress={actor.walletAddress ?? ''}
                  credentials={credentials.map((c) => ({
                    id: c.id,
                    title: c.title,
                    subject_name: c.subjectEntity?.display_name,
                  }))}
                  disabled={!persistence}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
