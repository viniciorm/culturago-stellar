/**
 * Shared client- and server-safe visibility helper for the Self-Service
 * Stellar Testnet Demo entry points (`/` home page, header nav, and `/login` hint).
 *
 * Active in DEV (`NEXT_PUBLIC_ENVIRONMENT === 'development'`) or when demo
 * sessions are explicitly enabled on Testnet, and hidden on production builds
 * where unauthenticated demo session bootstrap is disabled.
 */
export function isSelfServiceDemoEntryVisible(): boolean {
  const culturagoEnv = (process.env.NEXT_PUBLIC_CULTURAGO_ENV ?? 'demo').trim();
  if (culturagoEnv !== 'testnet') {
    return false;
  }

  if (
    process.env.NEXT_PUBLIC_DEMO_SESSIONS_ENABLED === 'false' ||
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED === 'false'
  ) {
    return false;
  }

  return (
    process.env.NEXT_PUBLIC_ENVIRONMENT === 'development' ||
    process.env.NEXT_PUBLIC_APP_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_DEMO_SESSIONS_ENABLED === 'true' ||
    process.env.CULTURAGO_DEMO_SESSIONS_ENABLED === 'true'
  );
}
