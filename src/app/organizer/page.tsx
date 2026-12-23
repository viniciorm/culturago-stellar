import Link from 'next/link';
import { redirect } from 'next/navigation';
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
      <main className="min-h-screen bg-slate-950 text-slate-100 p-8">
        <div className="max-w-2xl mx-auto space-y-6">
          <div>
            <h1 className="text-2xl font-bold mb-2">
              Panel del organizador — Demo Sintética Aislada (D2)
            </h1>
            <p className="text-slate-400 text-sm">
              Red: <code className="font-mono">{config.environment}</code> · Registro V2.1:{' '}
              <code className="font-mono">{v21ContractId ?? 'no configurado'}</code>
            </p>
          </div>

          <section
            data-testid="d2-start-demo-session-card"
            className="bg-slate-900 border border-indigo-800/80 rounded-lg p-6 space-y-4"
          >
            <h2 className="font-semibold text-lg text-slate-100">
              Iniciar sesión demo sintética aislada en Stellar Testnet
            </h2>
            <p className="text-sm text-slate-300">
              Cada sesión recibe participaciones sintéticas propias para{' '}
              <strong>Agrupación Danza Viva Sintética</strong>, opera únicamente sobre sus
              propias credenciales mediante un firmante dedicado de Testnet con envíos
              serializados y respeta cuotas de escritura por sesión y por día.
            </p>
            <div className="flex items-center gap-3 flex-wrap pt-1">
              <form action={startDemoOrganizerSessionAction}>
                <button
                  type="submit"
                  data-testid="d2-start-demo-session-button"
                  className="px-4 py-2.5 rounded bg-indigo-700 hover:bg-indigo-600 text-white text-sm font-semibold"
                >
                  Iniciar sesión demo sintética aislada
                </button>
              </form>
              <Link
                href="/login"
                className="px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm"
              >
                Acceder con passkey de operador
              </Link>
            </div>
          </section>
        </div>
      </main>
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
    <main className="min-h-screen bg-slate-950 text-slate-100 p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold mb-2">Panel del organizador</h1>
          <p className="text-slate-400 text-sm">
            Red: {config.environment} · Operador: <code className="font-mono">{actor.role}</code> · Contrato V2:{' '}
            {config.credentialRegistryContractId ?? 'no configurado'}
            {v21ContractId ? ` · Contrato V2.1: ${v21ContractId}` : ''}
          </p>
        </div>

        {!persistence && (
          <div className="p-4 bg-amber-900/30 border border-amber-700 rounded text-amber-100 text-sm">
            El panel del organizador requiere <code className="font-mono">DATABASE_URL</code> y las tablas de identidad (0002).
            Mientras tanto, usa las páginas de <em>Dashboard</em> para gestionar personas y credenciales.
          </div>
        )}

        {message && (
          <div className="p-4 bg-emerald-900/30 border border-emerald-700 rounded text-emerald-100 text-sm">
            {message}
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-900/30 border border-red-700 rounded text-red-100 text-sm">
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
          <>
            <section className="bg-slate-900 border border-slate-800 rounded-lg p-6">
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
              <div className="bg-slate-900 rounded-lg p-6">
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

              <div className="bg-slate-900 rounded-lg p-6">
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

              <div className="bg-slate-900 rounded-lg p-6">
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
          </>
        )}
      </div>
    </main>
  );
}
