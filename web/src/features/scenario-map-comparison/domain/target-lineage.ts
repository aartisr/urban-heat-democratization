/**
 * Scenario records carry a reproducibility namespace (`city:checksum:cell`),
 * while browser GeoJSON keeps the source cell identifier (`cell`). Both are
 * the same governed evidence cell. Keeping this normalization in one module
 * prevents every map surface from inventing its own matching rule.
 */
export function targetLineageKey(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const parts = text.split(":");
  return parts[parts.length - 1] || text;
}

export function targetIdsMatch(left: unknown, right: unknown): boolean {
  const leftText = left == null ? null : String(left).trim();
  const rightText = right == null ? null : String(right).trim();
  if (!leftText || !rightText) return false;
  return leftText === rightText || targetLineageKey(leftText) === targetLineageKey(rightText);
}
