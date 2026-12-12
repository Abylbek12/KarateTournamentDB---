// Draw rules of a tournament («Правила жеребьёвки»). The draw itself is the same for every federation
// (seeding, separating club mates, byes); only these settings differ. Stored in Tournament.drawRules,
// cleaned by the server (sanitizeDrawRules). Checked by scripts/test-draw.ts.
import type { ThirdPlaceMode } from '../types/schema';

export type SeparationLevel = 'club' | 'city' | 'region' | 'country';
export type DrawPreset = 'neutral' | 'wkf' | 'skif' | 'custom';

export interface DrawRules {
  /** Which set of rules the organizer picked (only a label; the fields below are what counts). */
  preset: DrawPreset;
  /** Levels athletes are separated by (meet as late as possible). Levels where everyone is equal are skipped. */
  separate: SeparationLevel[];
  /** 'rank': the highest belts are seeded apart (1 and 2 only in the final) and get the byes. 'none': random. */
  seeding: 'none' | 'rank';
  /** Third places the preset suggests for all categories (each category may still have its own). */
  thirdPlace?: ThirdPlaceMode;
}

export const ALL_LEVELS: SeparationLevel[] = ['club', 'city', 'region', 'country'];

/** Neutral rules: no federation assumptions. Same draw as before this setting existed. */
export const NEUTRAL_DRAW_RULES: DrawRules = { preset: 'neutral', separate: [...ALL_LEVELS], seeding: 'none' };

export const DRAW_PRESETS: Record<Exclude<DrawPreset, 'custom'>, DrawRules> = {
  neutral: NEUTRAL_DRAW_RULES,
  wkf: { preset: 'wkf', separate: [...ALL_LEVELS], seeding: 'rank', thirdPlace: 'repechage' },
  skif: { preset: 'skif', separate: [...ALL_LEVELS], seeding: 'rank', thirdPlace: 'two_bronze' }
};

const THIRD: ThirdPlaceMode[] = ['two_bronze', 'repechage', 'bronze_match'];

/** Only valid values are kept; anything else becomes the neutral default. Used by the server and the client. */
export function sanitizeDrawRules(raw: unknown): DrawRules | undefined {
  if (raw == null || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const preset: DrawPreset = ['neutral', 'wkf', 'skif', 'custom'].includes(r.preset as string) ? (r.preset as DrawPreset) : 'custom';
  const separate = Array.isArray(r.separate) ? ALL_LEVELS.filter((l) => (r.separate as unknown[]).includes(l)) : [...ALL_LEVELS];
  const seeding = r.seeding === 'rank' ? 'rank' : 'none';
  const thirdPlace = THIRD.includes(r.thirdPlace as ThirdPlaceMode) ? (r.thirdPlace as ThirdPlaceMode) : undefined;
  return { preset, separate, seeding, ...(thirdPlace ? { thirdPlace } : {}) };
}

/** Rules of a tournament, neutral when none were chosen. */
export const drawRulesOf = (t?: { drawRules?: unknown } | null): DrawRules => sanitizeDrawRules(t?.drawRules) || NEUTRAL_DRAW_RULES;
