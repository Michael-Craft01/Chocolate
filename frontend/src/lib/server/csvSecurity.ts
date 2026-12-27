/**
 * Neutralizes spreadsheet CSV formula injection (Excel, Google Sheets, LibreOffice Calc).
 * Prefixes cells whose first non-whitespace character (or leading control char) is one of
 * '=', '+', '-', '@', '\t', or '\r' with a single quote so spreadsheet engines treat the
 * value strictly as literal text.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (!str) return '';

  const firstChar = str[0];
  const trimmedLeading = str.replace(/^[ \t\r\n]+/, '');
  const firstMeaningful = trimmedLeading[0];

  if (
    firstChar === '\t' ||
    firstChar === '\r' ||
    firstChar === '=' ||
    firstChar === '+' ||
    firstChar === '-' ||
    firstChar === '@' ||
    firstMeaningful === '=' ||
    firstMeaningful === '+' ||
    firstMeaningful === '-' ||
    firstMeaningful === '@'
  ) {
    return `'${str}`;
  }

  return str;
}

/**
 * Safely parses and clamps positive integer query parameters (pagination page/limit).
 * Returns `fallback` when missing, non-numeric, or <= 0.
 */
export function parsePositiveIntParam(
  raw: string | null | undefined,
  options: { fallback: number; min: number; max: number }
): number {
  if (typeof raw !== 'string') return options.fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return options.fallback;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < options.min) {
    return options.fallback;
  }
  return Math.min(options.max, parsed);
}
