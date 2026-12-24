'use client';

import React from 'react';
import Link from 'next/link';
import { LogIn } from 'lucide-react';
import { BrandLogo, BrandIsotipo } from './BrandMark';

interface PublicLayoutProps {
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({ children }) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4ED] text-[#171A2C]">
      {/* Top brand spectrum line (Violeta -> Coral -> Turquesa) */}
      <div className="h-1 bg-linear-to-r from-[#5B3FD0] via-[#E65378] to-[#20B7A6]" />

      {/* Header */}
      <header className="sticky top-0 z-40 bg-[#F7F4ED]/92 backdrop-blur-md border-b border-[#171A2C]/10 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              aria-label="CulturaGO - Inicio"
              className="inline-flex items-center shrink-0 group focus:outline-none"
            >
              <BrandLogo
                variant="light"
                alt="CulturaGO"
                className="h-7 sm:h-8 w-auto transition-transform duration-200 group-hover:scale-[1.02]"
              />
            </Link>
            <span className="hidden sm:inline-block text-xs bg-white/80 text-[#171A2C]/75 px-2.5 py-0.5 rounded-md font-medium border border-[#171A2C]/10 whitespace-nowrap">
              FDVC 2026
            </span>
          </div>

          <nav className="flex items-center gap-3 sm:gap-6 shrink-0">
            <Link
              href="/verify"
              className="text-xs sm:text-sm font-medium text-[#171A2C]/75 hover:text-[#20B7A6] transition-colors whitespace-nowrap"
            >
              Verificar QR / Código
            </Link>
            <Link
              href="/evento/fdvc-2026"
              className="text-xs sm:text-sm font-medium text-[#171A2C]/75 hover:text-[#5B3FD0] transition-colors whitespace-nowrap"
            >
              Festival 2026
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#5B3FD0] hover:text-[#4B31B6] transition-colors bg-[#5B3FD0]/8 hover:bg-[#5B3FD0]/14 px-2.5 sm:px-3.5 py-1.5 rounded-lg border border-[#5B3FD0]/20 whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              Acceso Admin
            </Link>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-in fade-in duration-300">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-[#171A2C]/10 bg-white/55 py-8 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BrandIsotipo variant="color" className="w-5 h-5 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[#171A2C]/75">
              Verificado por CulturaGO
            </span>
          </div>
          <p className="text-xs text-[#171A2C]/60 text-center sm:text-right">
            Pasaportes culturales verificables • Piloto FDVC 2026 • © {new Date().getFullYear()} CulturaGO.
          </p>
        </div>
      </footer>
    </div>
  );
};
