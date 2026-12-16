import React from 'react';

export type BrandLogoVariant = 'light' | 'dark';

export type BrandIsotipoVariant =
  | 'principal'
  | 'color'
  | 'monocromo'
  | 'invertido'
  | 'app-icon'
  | 'sello'
  | 'minimal';

const LOGO_SOURCES: Record<BrandLogoVariant, string> = {
  light: '/brand/logos/CulturaGO_Logo_Fondo_Claro_Reconstruccion.svg',
  dark: '/brand/logos/CulturaGO_Logo_Fondo_Oscuro_Reconstruccion.svg',
};

const ISOTIPO_SOURCES: Record<BrandIsotipoVariant, string> = {
  principal: '/brand/isotipos/01_CulturaGO_Isotipo_Principal_Reconstruccion.svg',
  color: '/brand/isotipos/02_CulturaGO_Isotipo_Color_Reconstruccion.svg',
  monocromo: '/brand/isotipos/03_CulturaGO_Isotipo_Monocromo_Reconstruccion.svg',
  invertido: '/brand/isotipos/04_CulturaGO_Isotipo_Invertido_Reconstruccion.svg',
  'app-icon': '/brand/isotipos/05_CulturaGO_Isotipo_Icono_App_Reconstruccion.svg',
  sello: '/brand/isotipos/06_CulturaGO_Isotipo_Sello_Reconstruccion.svg',
  minimal: '/brand/isotipos/07_CulturaGO_Isotipo_Minimal_Reconstruccion.svg',
};

interface BrandLogoProps {
  variant?: BrandLogoVariant;
  className?: string;
  alt?: string;
}

/**
 * Renders the official CulturaGO full logo SVG asset without altering vector paths
 * or colliding internal SVG gradient/clipPath IDs across multiple DOM instances.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  className = 'h-8 w-auto',
  alt = 'CulturaGO',
}) => {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={LOGO_SOURCES[variant]}
      alt={alt}
      width={1010}
      height={288}
      decoding="async"
      className={className}
    />
  );
};

interface BrandIsotipoProps {
  variant?: BrandIsotipoVariant;
  className?: string;
  alt?: string;
}

/**
 * Renders an official CulturaGO isotipo SVG variant from the brand kit.
 */
export const BrandIsotipo: React.FC<BrandIsotipoProps> = ({
  variant = 'color',
  className = 'w-8 h-8',
  alt = '',
}) => {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={ISOTIPO_SOURCES[variant]}
      alt={alt}
      width={64}
      height={64}
      aria-hidden={alt === '' ? true : undefined}
      decoding="async"
      className={className}
    />
  );
};
