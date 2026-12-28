'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Award, ShieldCheck, ArrowRight, Sparkles } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';
import { BrandIsotipo } from '../components/BrandMark';
import { getPublicEntities } from './actions';
import { resolvePublicValidatorTarget } from '@/domain/credentials/publicValidator';
import type { Entity } from '@/domain/types/entities';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

export default function HomePage() {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [entities, setEntities] = useState<Entity[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadEntities() {
      try {
        const data = await getPublicEntities();
        // filter out event itself to show only artists/orgs/providers
        setEntities(data.filter(e => e.type !== 'event'));
      } catch (e) {
        console.error('Error loading entities:', e);
      } finally {
        setIsLoading(false);
      }
    }
    loadEntities();
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery) return;

    // Find matching entity
    const query = searchQuery.toLowerCase().trim();
    const matched = entities.find(
      e => e.display_name.toLowerCase().includes(query) || e.slug.includes(query)
    );

    if (matched) {
      if (matched.type === 'person') router.push(`/p/${matched.slug}`);
      else if (matched.type === 'organization') router.push(`/o/${matched.slug}`);
      else if (matched.type === 'provider') router.push(`/proveedor/${matched.slug}`);
    } else {
      alert('No se encontró ningún pasaporte o perfil con ese nombre en este demo.');
    }
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = resolvePublicValidatorTarget(verifyCode);
    if (!target) return;
    router.push(target);
  };

  return (
    <PublicLayout>
      {/* Hero Section */}
      <section className="text-center py-12 md:py-20 max-w-4xl mx-auto space-y-6">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#5B3FD0]/10 border border-[#5B3FD0]/20 text-xs font-semibold text-[#5B3FD0]">
          <Sparkles className="w-3.5 h-3.5 text-[#E65378]" />
          Piloto Oficial: FDVC Chile 2026
        </div>

        <h1 className="font-sans text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight text-[#171A2C] leading-tight">
          Pasaportes Culturales <br />
          <span className="bg-linear-to-r from-[#5B3FD0] via-[#E65378] to-[#20B7A6] bg-clip-text text-transparent">
            Digitales y Verificables
          </span>
        </h1>

        <p className="text-base md:text-lg text-[#171A2C]/70 max-w-2xl mx-auto leading-relaxed">
          CulturaGO es la plataforma de acreditación verificable para artistas, academias, profesoras y proveedores de la cultura. Conectando identidades artísticas con validación blockchain transparente.
        </p>

        <div className="pt-4 flex flex-wrap justify-center gap-4">
          <Link href="/evento/fdvc-2026">
            <Button variant="primary" size="lg">
              Ver Festival FDVC 2026
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </Link>
          <a href="#verify-section">
            <Button variant="secondary" size="lg">
              Verificar Credencial
            </Button>
          </a>
        </div>
      </section>

      {/* Quick Search & Verification Section */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto py-8">
        {/* Search Passport */}
        <div className="bg-white/90 border border-[#171A2C]/10 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-sans font-bold tracking-tight text-[#171A2C] flex items-center gap-2">
              <Search className="w-5 h-5 text-[#5B3FD0]" />
              Buscar Pasaporte Cultural
            </h3>
            <p className="text-xs text-[#171A2C]/65 mt-1 mb-4">
              Encuentra el perfil público verificado de bailarinas, profesoras u organizaciones.
            </p>
          </div>
          <form onSubmit={handleSearchSubmit} className="flex gap-2">
            <Input
              placeholder="Ej. Bailarina Demo o escuela-demo"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <Button type="submit" variant="primary" className="h-9.5 shrink-0">
              Buscar
            </Button>
          </form>
        </div>

        {/* Verify Credential Code */}
        <div id="verify-section" className="bg-white/90 border border-[#171A2C]/10 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-sans font-bold tracking-tight text-[#171A2C] flex items-center gap-2">
              <Award className="w-5 h-5 text-[#20B7A6]" />
              Verificar Código de Credencial
            </h3>
            <p className="text-xs text-[#171A2C]/65 mt-1 mb-4">
              Ingresa un código V2 / V2.1 (<span className="font-mono">cg2_...</span>), la URL del QR o un código V1 para consultar su vigencia e integridad en Stellar sin iniciar sesión.
            </p>
          </div>
          <form onSubmit={handleVerifySubmit} className="flex gap-2">
            <Input
              data-testid="public-validator-input"
              placeholder="Ej. cg2_-5piGh6w7-LrIjGr o URL del QR"
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value)}
            />
            <Button
              type="submit"
              data-testid="public-validator-submit"
              variant="accent"
              className="h-9.5 shrink-0"
            >
              Validar
            </Button>
          </form>
        </div>
      </section>

      {/* Featured Pilot Card */}
      <section className="max-w-4xl mx-auto py-10">
        <div className="bg-[#171A2C] rounded-2xl text-[#FAF9F6] p-8 relative overflow-hidden shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="absolute -top-12 -right-12 w-48 h-48 opacity-15 pointer-events-none">
            <BrandIsotipo variant="color" className="w-full h-full" />
          </div>

          <div className="space-y-3 text-left max-w-xl relative z-10">
            <span className="text-xs uppercase font-bold tracking-widest text-[#20B7A6]">
              Primer Piloto Real Activo
            </span>
            <h3 className="font-sans text-2xl font-bold tracking-tight text-[#FAF9F6]">
              Festival Nacional Danza del Vientre Chile 2026
            </h3>
            <p className="text-xs text-[#FAF9F6]/80 leading-relaxed">
              El evento más grande de danza oriental en el país adoptará CulturaGO para acreditar la participación de escuelas, bailarinas solistas, directoras y certificar a sus proveedores oficiales con anclaje verificable en blockchain.
            </p>
          </div>

          <Link href="/evento/fdvc-2026" className="shrink-0 relative z-10">
            <Button variant="secondary" className="bg-[#F7F4ED] text-[#171A2C] border-none hover:bg-white py-3 px-5 font-semibold text-sm">
              Visitar Página del Evento
              <ArrowRight className="w-4 h-4 ml-2 text-[#5B3FD0]" />
            </Button>
          </Link>
        </div>
      </section>

      {/* Featured cultural credentials */}
      <section className="max-w-4xl mx-auto py-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-sans text-xl font-bold tracking-tight text-[#171A2C]">
            Artistas y Escuelas Destacadas
          </h3>
          <span className="text-xs text-[#171A2C]/55 font-medium">FDVC 2026</span>
        </div>

        {isLoading ? (
          <div className="text-[#171A2C]/55 py-8">Cargando portafolio...</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {entities.slice(0, 3).map((entity) => (
              <Link
                key={entity.id}
                href={
                  entity.type === 'person' ? `/p/${entity.slug}`
                  : entity.type === 'organization' ? `/o/${entity.slug}`
                  : `/proveedor/${entity.slug}`
                }
                className="bg-white hover:bg-white/95 border border-[#171A2C]/10 rounded-xl p-4 transition-all hover:border-[#5B3FD0]/40 hover:shadow-sm flex items-center justify-between group shadow-xs"
              >
                <div className="text-left">
                  <h4 className="text-sm font-bold text-[#171A2C] group-hover:text-[#5B3FD0] transition-colors leading-tight">
                    {entity.display_name}
                  </h4>
                  <span className="text-[10px] uppercase font-bold text-[#5B3FD0] tracking-wider mt-1 block">
                    {entity.type === 'person' ? 'Artista' : entity.type === 'organization' ? 'Escuela' : 'Proveedor'}
                  </span>
                </div>
                <div className="w-7 h-7 rounded-full bg-[#20B7A6]/12 border border-[#20B7A6]/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-[#148F81]" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </PublicLayout>
  );
}
