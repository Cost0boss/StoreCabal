// Variant (รุ่น/ออปชั่น) options for items split by variant, e.g. "EX 2 +12 2 รู".
// Change the ranges here if the game adds more levels.
export const EX_MAX = 8;     // EX 1 … EX 8
export const PLUS_MAX = 20;  // +1 … +20
export const SLOT_MAX = 3;   // 1 รู … 3 รู

export const EX_OPTIONS = Array.from({ length: EX_MAX }, (_, i) => i + 1);
export const PLUS_OPTIONS = Array.from({ length: PLUS_MAX }, (_, i) => i + 1);
export const SLOT_OPTIONS = Array.from({ length: SLOT_MAX }, (_, i) => i + 1);

/** Same normalisation the backend uses to decide "same variant = same queue" */
export const norm = (n) => String(n ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** ex / plus / slot: '' or 0 = none. → "EX 2 +12 2 รู" | "2 รู" | "" (blank = plain item) */
export function buildVariant(ex, plus, slot) {
  const parts = [];
  if (Number(ex) > 0) parts.push(`EX ${Number(ex)}`);
  if (Number(plus) > 0) parts.push(`+${Number(plus)}`);
  if (Number(slot) > 0) parts.push(`${Number(slot)} รู`);
  return parts.join(' ');
}
