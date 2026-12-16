'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { 
  LayoutDashboard, 
  Calendar, 
  Users, 
  Building2, 
  Truck, 
  Award, 
  Settings, 
  LogOut, 
  Menu, 
  X,
  Globe
} from 'lucide-react';
import { ActorContext } from '../infrastructure/auth/actorContext';
import { WalletStatus } from './WalletStatus';
import { BrandIsotipo } from './BrandMark';

interface DashboardLayoutProps {
  children: React.ReactNode;
  actor: ActorContext;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children, actor }) => {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  const menuItems = [
    { name: 'Inicio', href: '/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { name: 'Evento FDVC 2026', href: '/dashboard/eventos/fdvc-2026', icon: <Calendar className="w-4 h-4" /> },
    { name: 'Personas', href: '/dashboard/personas', icon: <Users className="w-4 h-4" /> },
    { name: 'Organizaciones', href: '/dashboard/organizaciones', icon: <Building2 className="w-4 h-4" /> },
    { name: 'Proveedores', href: '/dashboard/proveedores', icon: <Truck className="w-4 h-4" /> },
    { name: 'Credenciales', href: '/dashboard/credenciales', icon: <Award className="w-4 h-4" /> },
    { name: 'Configuración', href: '/dashboard/configuracion', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex bg-[#F7F4ED] text-[#171A2C]">
      {/* Sidebar for Desktop */}
      <aside className="hidden lg:flex lg:shrink-0 lg:w-64 lg:flex-col border-r border-[#171A2C]/10 bg-white/80">
        <div className="flex items-center gap-3 px-6 h-16 border-b border-[#171A2C]/10">
          <BrandIsotipo variant="app-icon" className="w-8 h-8 shrink-0" />
          <span className="font-sans text-base tracking-tight font-bold text-[#171A2C]">
            Panel CulturaGO
          </span>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto">
          {menuItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`
                  flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150
                  ${isActive 
                    ? 'bg-[#5B3FD0]/10 text-[#5B3FD0] border-l-4 border-[#5B3FD0]' 
                    : 'text-[#171A2C]/70 hover:bg-[#171A2C]/5 hover:text-[#171A2C]'
                  }
                `}
              >
                {item.icon}
                {item.name}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-stone-200 bg-stone-50/50 space-y-3">
          <WalletStatus actor={actor} />

          <Link
            href="/"
            className="flex items-center gap-3 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900 font-medium mb-2"
          >
            <Globe className="w-4 h-4 text-stone-400" />
            Ver Portal Público
          </Link>
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 px-4 py-2 rounded-lg text-sm text-rose-600 hover:bg-rose-50 font-medium transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Mobile Header */}
        <header className="lg:hidden flex items-center justify-between px-6 h-16 bg-white/90 border-b border-[#171A2C]/10">
          <div className="flex items-center gap-3">
            <BrandIsotipo variant="app-icon" className="w-8 h-8 shrink-0" />
            <span className="font-sans text-sm tracking-tight font-bold text-[#171A2C]">
              CulturaGO Admin
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-stone-500 hidden sm:inline" title={actor.accountId}>
              {actor.role}
            </span>
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100"
            >
              {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </header>

        {/* Mobile Nav Overlay */}
        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <div className="fixed inset-0 bg-stone-900/40 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
            <aside className="relative flex flex-col w-64 max-w-xs bg-[#F7F4ED] h-full shadow-xl">
              <div className="flex items-center justify-between px-6 h-16 border-b border-[#171A2C]/10">
                <span className="font-sans text-base tracking-tight font-bold text-[#171A2C]">
                  CulturaGO Admin
                </span>
                <button onClick={() => setMobileOpen(false)} className="text-stone-400 hover:text-stone-600">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto">
                {menuItems.map((item) => {
                  const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`
                        flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors
                        ${isActive 
                          ? 'bg-[#5B3FD0]/10 text-[#5B3FD0] border-l-4 border-[#5B3FD0]' 
                          : 'text-[#171A2C]/70 hover:bg-[#171A2C]/5'
                        }
                      `}
                    >
                      {item.icon}
                      {item.name}
                    </Link>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-stone-200">
                <Link
                  href="/"
                  className="flex items-center gap-3 px-4 py-2 rounded-lg text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900 font-medium mb-2"
                >
                  <Globe className="w-4 h-4 text-stone-400" />
                  Ver Portal Público
                </Link>
                <button
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 px-4 py-2 rounded-lg text-sm text-rose-600 hover:bg-rose-50 font-medium transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Cerrar Sesión
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Dashboard Pages Body */}
        <main className="flex-1 overflow-y-auto px-6 py-8">
          <div className="max-w-7xl mx-auto">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
