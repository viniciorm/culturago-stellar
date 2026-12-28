'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialRequestOptionsJSON,
  type PublicKeyCredentialCreationOptionsJSON,
} from '@simplewebauthn/browser';
import { isSelfServiceDemoEntryVisible } from '@/domain/credentials/demoEntry';
import type { CulturaGoEnvironment } from '@/infrastructure/config/env';

function hasError(value: unknown): value is { error: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { error?: unknown }).error === 'string'
  );
}

interface LoginClientProps {
  env: CulturaGoEnvironment;
}

export default function LoginClient({ env }: LoginClientProps) {
  const router = useRouter();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [status, setStatus] = useState('');

  async function handleLogin() {
    setStatus('Iniciando autenticación...');
    try {
      const optionsRes = await fetch('/api/auth/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const rawOptions = await optionsRes.json();
      if (!optionsRes.ok || hasError(rawOptions)) {
        throw new Error(hasError(rawOptions) ? rawOptions.error : 'No se pudieron obtener las opciones de login');
      }
      const options = rawOptions as unknown as PublicKeyCredentialRequestOptionsJSON;

      const response = await startAuthentication({ optionsJSON: options });

      const verifyRes = await fetch('/api/auth/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response }),
      });
      const verify = await verifyRes.json();
      if (!verifyRes.ok || hasError(verify)) {
        throw new Error(hasError(verify) ? verify.error : 'No pudimos verificar tu passkey. Intenta nuevamente.');
      }

      // Query landing destination based on session role & assigned credentials
      const meRes = await fetch('/api/auth/me', { method: 'GET', cache: 'no-store' });
      const me = await meRes.json();
      const destination = meRes.ok && me.redirectTo ? me.redirectTo : '/dashboard';

      router.push(destination);
    } catch (error) {
      setStatus(`Error: ${error instanceof Error ? error.message : 'Error desconocido'}`);
    }
  }

  async function handleRegister() {
    setStatus('Registrando passkey...');
    try {
      const code = claimCode.trim();
      if (!code) {
        throw new Error('Se requiere un código de invitación para registrar el primer passkey');
      }
      if (!displayName.trim()) {
        throw new Error('Se requiere un nombre visible');
      }

      const claimRes = await fetch('/api/claim', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const claim = await claimRes.json();
      if (!claimRes.ok || hasError(claim)) {
        throw new Error(hasError(claim) ? claim.error : 'Código de invitación inválido o expirado');
      }

      const accountId = claim.accountId as string;

      const optionsRes = await fetch('/api/auth/register/options', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          displayName: displayName.trim(),
        }),
      });
      const rawOptions = await optionsRes.json();
      if (!optionsRes.ok || hasError(rawOptions)) {
        throw new Error(hasError(rawOptions) ? rawOptions.error : 'No se pudieron obtener las opciones de registro');
      }
      const options = rawOptions as unknown as PublicKeyCredentialCreationOptionsJSON;

      const response = await startRegistration({ optionsJSON: options });

      const verifyRes = await fetch('/api/auth/register/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, response }),
      });
      const verify = await verifyRes.json();
      if (!verifyRes.ok || hasError(verify)) {
        throw new Error(hasError(verify) ? verify.error : 'Verificación de registro fallida');
      }

      // Query landing destination and redirect to credential page or home
      const meRes = await fetch('/api/auth/me', { method: 'GET', cache: 'no-store' });
      const me = await meRes.json();
      const destination = meRes.ok && me.redirectTo ? me.redirectTo : '/login';

      setStatus('Passkey registrado exitosamente. Redirigiendo...');
      router.push(destination);
    } catch (error) {
      setStatus(`Error: ${error instanceof Error ? error.message : 'Error desconocido'}`);
    }
  }

  const showSelfServiceDemo = isSelfServiceDemoEntryVisible();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F4ED] text-[#171A2C] p-4">
      <div className="max-w-md w-full space-y-6">
        {showSelfServiceDemo && (
          <div
            data-testid="login-self-service-demo-callout"
            className="rounded-xl bg-white border-2 border-[#5B3FD0]/25 p-4 space-y-2 shadow-xs"
          >
            <div className="text-xs font-bold uppercase tracking-wider text-[#5B3FD0]">
              Demo Autoservicio en Stellar Testnet
            </div>
            <p className="text-xs text-[#171A2C]/80 leading-relaxed">
              ¿Estás evaluando la demo V2.1? No necesitas código de invitación ni passkey: puedes iniciar una sesión sintética aislada directamente en el panel del organizador.
            </p>
            <Link
              href="/organizer"
              className="inline-flex items-center text-xs font-semibold text-[#5B3FD0] hover:text-[#4B31B6] underline"
            >
              Ir a /organizer (Iniciar demo sin invitación ni passkey) →
            </Link>
          </div>
        )}

        <h2 className="font-sans text-2xl font-bold text-center">Acceder con passkey</h2>
        <p className="text-sm text-stone-500 text-center">
          {env === 'testnet'
            ? 'Entorno Testnet: inicio de sesión con WebAuthn.'
            : 'Entorno Mainnet: inicio de sesión con WebAuthn.'}
        </p>

        <div className="flex gap-2 justify-center">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`px-4 py-2 text-sm font-semibold rounded ${
              mode === 'login'
                ? 'bg-[#5C061E] text-white'
                : 'bg-stone-200 text-stone-700 hover:bg-stone-300'
            }`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`px-4 py-2 text-sm font-semibold rounded ${
              mode === 'register'
                ? 'bg-[#5C061E] text-white'
                : 'bg-stone-200 text-stone-700 hover:bg-stone-300'
            }`}
          >
            Registrar passkey
          </button>
        </div>

        {mode === 'login' ? (
          <div className="space-y-4">
            <p className="text-sm text-stone-500 text-center">
              Usá tu passkey registrada para entrar. No hace falta recordar un ID.
            </p>
            <button
              type="button"
              onClick={handleLogin}
              className="w-full px-4 py-2 text-sm font-semibold text-white bg-[#5C061E] rounded hover:bg-[#4A0518]"
            >
              Iniciar sesión con passkey
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="block text-sm font-medium">
              Nombre visible
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full px-3 py-2 border rounded bg-white"
                placeholder="Juan Pérez"
              />
            </label>
            <label className="block text-sm font-medium">
              Código de invitación
              <input
                type="text"
                value={claimCode}
                onChange={(e) => setClaimCode(e.target.value)}
                className="mt-1 w-full px-3 py-2 border rounded bg-white"
                placeholder="Pegá el código que recibiste"
              />
            </label>
            <button
              type="button"
              onClick={handleRegister}
              className="w-full px-4 py-2 text-sm font-semibold text-white bg-[#5C061E] rounded hover:bg-[#4A0518]"
            >
              Registrar passkey
            </button>
          </div>
        )}

        {status && (
          <p className="text-sm text-center text-stone-600">{status}</p>
        )}
      </div>
    </div>
  );
}
