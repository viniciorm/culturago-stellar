import { domainError } from '../errors';
import type { ParticipationMode } from './v2';

export interface V21ReplacementPreset {
  id:
    | 'preset_solo_pro_category'
    | 'preset_group_ensemble_mode'
    | 'preset_artistic_honor_mention';
  label: string;
  description: string;
  participationMode: Extract<ParticipationMode, 'solo' | 'group'>;
  displayLabel: string;
  displaySubtitle: string;
  roles: readonly string[];
  evidenceRole: 'confirmed_solo_performance' | 'confirmed_group_performance';
}

export interface V21RevocationPreset {
  id:
    | 'revocation_duplicate_registration'
    | 'revocation_attendance_rectification'
    | 'revocation_administrative_annulment';
  code:
    | 'DUPLICATE_REGISTRATION'
    | 'ATTENDANCE_RECTIFICATION'
    | 'ADMINISTRATIVE_ANNULMENT';
  label: string;
  description: string;
}

export const V21_REPLACEMENT_PRESETS: readonly V21ReplacementPreset[] = [
  {
    id: 'preset_solo_pro_category',
    label: 'Corrección de categoría: Solista Profesional',
    description:
      'Sustituye la credencial por una versión corregida en categoría Solista Profesional para la misma presentación.',
    participationMode: 'solo',
    displayLabel: 'Participante',
    displaySubtitle: 'Solista Profesional — Categoría corregida',
    roles: ['dancer'],
    evidenceRole: 'confirmed_solo_performance',
  },
  {
    id: 'preset_group_ensemble_mode',
    label: 'Corrección de modalidad: Participación Grupal',
    description:
      'Rectifica la modalidad escénica a Participación Grupal preservando la presentación confirmada.',
    participationMode: 'group',
    displayLabel: 'Participante',
    displaySubtitle: 'Participación Grupal — Modalidad corregida',
    roles: ['dancer'],
    evidenceRole: 'confirmed_group_performance',
  },
  {
    id: 'preset_artistic_honor_mention',
    label: 'Corrección de mención: Intérprete Destacada',
    description:
      'Emite credencial sucesora incorporando mención artística Intérprete Destacada.',
    participationMode: 'solo',
    displayLabel: 'Participante',
    displaySubtitle: 'Solista — Mención Intérprete Destacada',
    roles: ['dancer'],
    evidenceRole: 'confirmed_solo_performance',
  },
] as const;

export const V21_REVOCATION_PRESETS: readonly V21RevocationPreset[] = [
  {
    id: 'revocation_duplicate_registration',
    code: 'DUPLICATE_REGISTRATION',
    label: 'Inscripción duplicada detectada por organización',
    description:
      'Revoca la credencial por duplicidad administrativa verificada por el comité organizador.',
  },
  {
    id: 'revocation_attendance_rectification',
    code: 'ATTENDANCE_RECTIFICATION',
    label: 'Rectificación de asistencia confirmada en acta',
    description:
      'Revoca la credencial tras rectificación formal del acta de presentación escénica.',
  },
  {
    id: 'revocation_administrative_annulment',
    code: 'ADMINISTRATIVE_ANNULMENT',
    label: 'Anulación administrativa del registro sintético',
    description:
      'Anula la validez activa del certificado dejando constancia auditable en Soroban.',
  },
] as const;

export function getReplacementPresetById(presetId: string): V21ReplacementPreset {
  const trimmed = presetId?.trim();
  const preset = V21_REPLACEMENT_PRESETS.find((p) => p.id === trimmed);
  if (!preset) {
    throw domainError(
      'INVALID_INPUT',
      `Preajuste de reemplazo inválido o no permitido: '${presetId}'`
    );
  }
  return preset;
}

export function getRevocationPresetById(reasonPresetId: string): V21RevocationPreset {
  const trimmed = reasonPresetId?.trim();
  const preset = V21_REVOCATION_PRESETS.find((p) => p.id === trimmed);
  if (!preset) {
    throw domainError(
      'INVALID_INPUT',
      `Motivo predefinido de revocación inválido o no permitido: '${reasonPresetId}'`
    );
  }
  return preset;
}
