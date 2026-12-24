/**
 * Resolves user-entered credential codes or scanned QR URLs into their
 * sessionless public verification path in CulturaGO.
 *
 * Supports:
 *   - V2 and V2.1 public IDs (`cg2_...`) -> `/credentials/<publicId>`
 *   - Full or relative QR URLs (`https://.../credentials/cg2_...`, `/verify/...`, `/credencial/...`)
 *   - Legacy V1 credential codes (`CRED-...`) -> `/credencial/<credentialCode>`
 */

const V2_PUBLIC_ID_PATTERN = /^cg2_[A-Za-z0-9_-]{6,64}$/;
const ALLOWED_DEMO_MODES = new Set([
  'mismatch',
  'unavailable',
  'successor-unavailable',
]);

export function isV2OrV21PublicId(candidate: string): boolean {
  return V2_PUBLIC_ID_PATTERN.test(candidate.trim());
}

export interface ParsedPublicValidatorInput {
  code: string;
  kind: 'v2_or_v21' | 'v1';
  targetPath: string;
  demoParam: string | null;
}

export function parsePublicValidatorInput(
  rawInput: string
): ParsedPublicValidatorInput | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return null;
  }

  let extractedCode = trimmed;
  let extractedDemo: string | null = null;

  // Handle full URLs (`https://dev.culturago.cl/credentials/cg2_...`) or relative paths (`/credentials/cg2_...`)
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('/credentials/') ||
    trimmed.startsWith('/credencial/') ||
    trimmed.startsWith('/verify/')
  ) {
    try {
      const url = /^https?:\/\//i.test(trimmed)
        ? new URL(trimmed)
        : new URL(trimmed, 'https://culturago.local');
      const pathMatch =
        /^\/(?:credentials|credencial|verify)\/([^/?#]+)/i.exec(url.pathname);
      if (pathMatch?.[1]) {
        extractedCode = decodeURIComponent(pathMatch[1]).trim();
        const rawDemo = url.searchParams.get('demo')?.trim().toLowerCase();
        if (rawDemo && ALLOWED_DEMO_MODES.has(rawDemo)) {
          extractedDemo = rawDemo;
        }
      }
    } catch {
      // Fall back to direct code evaluation if URL parsing fails
    }
  }

  if (!extractedCode) {
    return null;
  }

  if (isV2OrV21PublicId(extractedCode)) {
    const querySuffix = extractedDemo
      ? `?demo=${encodeURIComponent(extractedDemo)}`
      : '';
    return {
      code: extractedCode,
      kind: 'v2_or_v21',
      targetPath: `/credentials/${encodeURIComponent(extractedCode)}${querySuffix}`,
      demoParam: extractedDemo,
    };
  }

  return {
    code: extractedCode,
    kind: 'v1',
    targetPath: `/credencial/${encodeURIComponent(extractedCode)}`,
    demoParam: null,
  };
}

export function resolvePublicValidatorTarget(rawInput: string): string | null {
  return parsePublicValidatorInput(rawInput)?.targetPath ?? null;
}
