import { createHash } from 'node:crypto';
import { buildDigestInput, canonicalizeJson } from '../../infrastructure/hashing/canonicalize';
import {
  V21_REPLACEMENT_PRESETS,
  V21_REVOCATION_PRESETS,
  getReplacementPresetById,
  getRevocationPresetById,
  type V21ReplacementPreset,
  type V21RevocationPreset,
} from './v21PresetCatalog';

export {
  V21_REPLACEMENT_PRESETS,
  V21_REVOCATION_PRESETS,
  getReplacementPresetById,
  getRevocationPresetById,
  type V21ReplacementPreset,
  type V21RevocationPreset,
};

/**
 * Deterministic 32-byte SHA-256 digest for predefined V2.1 revocation reasons:
 * SHA-256("CULTURAGO\0culturago.revocation.v21\0" || JCS({ code, preset_id }))
 */
export function computeRevocationReasonDigestV21(reasonPresetId: string): string {
  const preset = getRevocationPresetById(reasonPresetId);
  const canonical = canonicalizeJson({
    code: preset.code,
    preset_id: preset.id,
  });
  const input = buildDigestInput('culturago.revocation.v21', canonical);
  return createHash('sha256').update(input).digest('hex');
}
