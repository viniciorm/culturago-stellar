'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, ArrowRight, QrCode, ShieldCheck } from 'lucide-react';
import { PublicLayout } from '@/components/PublicLayout';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { resolvePublicValidatorTarget } from '@/domain/credentials/publicValidator';

export default function PublicVerifyLandingPage() {
  const router = useRouter();
  const [input, setInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = resolvePublicValidatorTarget(input);
    if (!target) {
      setErrorMessage(
        'Ingresa un identificador público válido (ej. cg2_...) o pega la URL completa del código QR.'
      );
      return;
    }
    setErrorMessage(null);
    router.push(target);
  };

  return (
    <PublicLayout>
      <div className="max-w-3xl mx-auto py-8 space-y-8">
        <div className="rounded-2xl bg-white border border-stone-200/80 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#20B7A6]/12 border border-[#20B7A6]/25 text-xs font-semibold text-[#148F81]">
              <QrCode className="w-3.5 h-3.5" />
              Consulta pública sin sesión ni llaves
            </div>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-stone-900">
              Validador Público de Credenciales Stellar
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              Acepta códigos de credencial <strong>V2</strong> y{' '}
              <strong>V2.1</strong> (<code className="font-mono">cg2_...</code>),
              URLs de códigos QR o códigos heredados V1. Verifica directamente en
              el almacenamiento persistente de Soroban la{' '}
              <strong>vigencia actual</strong> (activa, reemplazada o revocada),
              los <strong>vínculos de reemplazo</strong> y la{' '}
              <strong>integridad de la huella SHA-256</strong> sin requerir
              inicio de sesión, wallet ni passkey.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <Input
                data-testid="verify-page-input"
                placeholder="Ej. cg2_-5piGh6w7-LrIjGr o https://dev.culturago.cl/credentials/cg2_..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <Button
                type="submit"
                data-testid="verify-page-submit"
                variant="accent"
                className="shrink-0"
              >
                Verificar en Stellar
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            </div>
            {errorMessage && (
              <p className="text-xs text-rose-700 font-medium">{errorMessage}</p>
            )}
          </form>

          <div className="border-t border-stone-100 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-stone-600">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#148F81] shrink-0 mt-0.5" />
              <span>
                <strong>Integridad independiente de la vigencia:</strong> una
                credencial reemplazada o revocada conserva verificable la
                integridad de su huella histórica de 32 bytes.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Award className="w-4 h-4 text-[#5B3FD0] shrink-0 mt-0.5" />
              <span>
                <strong>Compatibilidad dual V2 y V2.1:</strong> preserva la
                lectura del contrato V2 original de noviembre y del registro
                V2.1 con reemplazo atómico.
              </span>
            </div>
          </div>
        </div>

        <div className="text-center">
          <Link
            href="/"
            className="text-xs font-semibold text-stone-600 hover:text-[#5B3FD0] transition-colors"
          >
            ← Volver al inicio de CulturaGO
          </Link>
        </div>
      </div>
    </PublicLayout>
  );
}
