'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireActorFromSession } from '@/infrastructure/auth/getActorFromSession';
import { createAuthBundle } from '@/infrastructure/auth/factory';
import {
  CredentialV21LifecycleService,
  type SessionCredentialOptionV21,
  type SessionParticipationOptionV21,
  type V21IssueOperationResult,
  type V21ReplaceOperationResult,
  type V21RevokeOperationResult,
} from '@/infrastructure/credentials/v21/CredentialV21LifecycleService';
import {
  getCurrentDemoOrganizerSession,
  getDemoWriteQuotaStatus,
  provisionIsolatedDemoOrganizerSession,
  type DemoOrganizerSessionRecord,
  type DemoWriteQuotaStatus,
} from '@/infrastructure/credentials/v21/DemoControlsService';

export interface OrganizerV21SessionSnapshot {
  demoSession: DemoOrganizerSessionRecord | null;
  quota: DemoWriteQuotaStatus;
  participations: SessionParticipationOptionV21[];
  credentials: SessionCredentialOptionV21[];
}

export async function startDemoOrganizerSessionAction(): Promise<void> {
  const provisioned = await provisionIsolatedDemoOrganizerSession();
  const cookieStore = await cookies();
  const isSecure =
    process.env.NODE_ENV === 'production' &&
    (process.env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://');

  cookieStore.set('culturago_session', provisioned.sessionToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    path: '/',
    maxAge: 2 * 60 * 60,
  });

  redirect('/organizer');
}

export async function endDemoOrganizerSessionAction(): Promise<void> {
  const cookieStore = await cookies();
  const existing = cookieStore.get('culturago_session')?.value;
  if (existing) {
    try {
      const auth = createAuthBundle();
      await auth.sessions.revoke(existing);
    } catch {
      // Ignore cleanup errors on already-expired cookies
    }
  }
  cookieStore.delete('culturago_session');
  redirect('/organizer');
}

export async function getOrganizerV21SessionSnapshot(): Promise<OrganizerV21SessionSnapshot> {
  const actor = await requireActorFromSession();
  const demoSession = await getCurrentDemoOrganizerSession();
  const service = new CredentialV21LifecycleService();

  const [quota, participations, credentials] = await Promise.all([
    getDemoWriteQuotaStatus(demoSession?.sessionId ?? null),
    service.listParticipationsForSession({ actor, demoSession }),
    service.listCredentialsForSession({ actor, demoSession }),
  ]);

  return {
    demoSession,
    quota,
    participations,
    credentials,
  };
}

export async function issueSyntheticCredentialV21FromOrganizer(input: {
  participationId: string;
  participationMode?: 'solo' | 'group';
}): Promise<{
  result: V21IssueOperationResult;
  snapshot: OrganizerV21SessionSnapshot;
}> {
  const actor = await requireActorFromSession();
  const demoSession = await getCurrentDemoOrganizerSession();
  const service = new CredentialV21LifecycleService();

  const result = await service.issueSyntheticCredentialV21({
    actor,
    demoSession,
    participationId: input.participationId,
    participationMode: input.participationMode,
  });

  try {
    revalidatePath('/organizer');
  } catch {
    // Safe outside Next.js request render context (e.g. direct Vitest invocation)
  }

  const snapshot = await getOrganizerV21SessionSnapshot();
  return { result, snapshot };
}

export async function replaceCredentialV21FromOrganizer(input: {
  publicId: string;
  presetId: string;
  expectedOriginalDigest?: string;
}): Promise<{
  result: V21ReplaceOperationResult;
  snapshot: OrganizerV21SessionSnapshot;
}> {
  const actor = await requireActorFromSession();
  const demoSession = await getCurrentDemoOrganizerSession();
  const service = new CredentialV21LifecycleService();

  const result = await service.replaceSyntheticCredentialV21({
    actor,
    demoSession,
    publicId: input.publicId,
    presetId: input.presetId,
    expectedOriginalDigest: input.expectedOriginalDigest,
  });

  try {
    revalidatePath('/organizer');
  } catch {
    // Safe in direct unit/integration tests
  }

  const snapshot = await getOrganizerV21SessionSnapshot();
  return { result, snapshot };
}

export async function revokeCredentialV21FromOrganizer(input: {
  publicId: string;
  reasonPresetId: string;
  expectedOriginalDigest?: string;
}): Promise<{
  result: V21RevokeOperationResult;
  snapshot: OrganizerV21SessionSnapshot;
}> {
  const actor = await requireActorFromSession();
  const demoSession = await getCurrentDemoOrganizerSession();
  const service = new CredentialV21LifecycleService();

  const result = await service.revokeSyntheticCredentialV21({
    actor,
    demoSession,
    publicId: input.publicId,
    reasonPresetId: input.reasonPresetId,
    expectedOriginalDigest: input.expectedOriginalDigest,
  });

  try {
    revalidatePath('/organizer');
  } catch {
    // Safe in direct unit/integration tests
  }

  const snapshot = await getOrganizerV21SessionSnapshot();
  return { result, snapshot };
}

export type UiActionResponse<T> =
  | { ok: true; result: T; snapshot: OrganizerV21SessionSnapshot }
  | {
      ok: false;
      code: string;
      message: string;
      quota?: DemoWriteQuotaStatus;
    };

async function toUiActionError(
  err: unknown,
  fallbackMessage: string
): Promise<{
  ok: false;
  code: string;
  message: string;
  quota?: DemoWriteQuotaStatus;
}> {
  let quota: DemoWriteQuotaStatus | undefined;
  try {
    const demoSession = await getCurrentDemoOrganizerSession();
    quota = await getDemoWriteQuotaStatus(demoSession?.sessionId ?? null);
  } catch {
    quota = undefined;
  }

  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string' &&
    err instanceof Error
  ) {
    return {
      ok: false,
      code: (err as { code: string }).code,
      message: err.message,
      ...(quota ? { quota } : {}),
    };
  }
  return {
    ok: false,
    code: 'INTERNAL',
    message: err instanceof Error ? err.message : fallbackMessage,
    ...(quota ? { quota } : {}),
  };
}

export async function submitIssueV21UiAction(input: {
  participationId: string;
  participationMode?: 'solo' | 'group';
}): Promise<UiActionResponse<V21IssueOperationResult>> {
  try {
    const res = await issueSyntheticCredentialV21FromOrganizer(input);
    return { ok: true, ...res };
  } catch (err) {
    return await toUiActionError(
      err,
      'No fue posible emitir la credencial sintética V2.1.'
    );
  }
}

export async function submitReplaceV21UiAction(input: {
  publicId: string;
  presetId: string;
  expectedOriginalDigest?: string;
}): Promise<UiActionResponse<V21ReplaceOperationResult>> {
  try {
    const res = await replaceCredentialV21FromOrganizer(input);
    return { ok: true, ...res };
  } catch (err) {
    return await toUiActionError(
      err,
      'No fue posible completar el reemplazo V2.1.'
    );
  }
}

export async function submitRevokeV21UiAction(input: {
  publicId: string;
  reasonPresetId: string;
  expectedOriginalDigest?: string;
}): Promise<UiActionResponse<V21RevokeOperationResult>> {
  try {
    const res = await revokeCredentialV21FromOrganizer(input);
    return { ok: true, ...res };
  } catch (err) {
    return await toUiActionError(
      err,
      'No fue posible completar la revocación V2.1.'
    );
  }
}
