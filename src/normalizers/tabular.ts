function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

/**
 * Parse an ambiguous international date string into ISO-8601 `YYYY-MM-DD`.
 *
 * Supported formats:
 * - `2024-03-15`, `2024/03/15`, `2024.03.15`
 * - `15/03/2024`, `15-03-2024`, `15.03.2024`
 * - `03/15/2024` (US)
 *
 * When the day and month are both <= 12 and ambiguous, the `locale` parameter decides:
 * - `"international"` (default) assumes DD/MM/YYYY.
 * - `"us"` assumes MM/DD/YYYY.
 *
 * Returns `null` if the string cannot be parsed or is invalid.
 */
export function parseISODate(
  dateStr: string,
  locale: "international" | "us" = "international"
): string | null {
  if (typeof dateStr !== "string") return null;
  const s = dateStr.trim();
  if (!s) return null;

  // Already ISO-8601; validate that the values are a real date.
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso && iso[1] && iso[2] && iso[3]) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return s;
  }

  // Year-first formats.
  const yearFirst = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (yearFirst && yearFirst[1] && yearFirst[2] && yearFirst[3]) {
    const year = Number(yearFirst[1]);
    const month = Number(yearFirst[2]);
    const day = Number(yearFirst[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${yearFirst[1]}-${pad2(month)}-${pad2(day)}`;
  }

  // Day/month/year or month/day/year formats.
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (!dmy || !dmy[1] || !dmy[2] || !dmy[3]) return null;

  const first = Number(dmy[1]);
  const second = Number(dmy[2]);
  const yearStr = dmy[3];
  const year = Number(yearStr);

  if (first < 1 || first > 31 || second < 1 || second > 31) return null;

  let day: number;
  let month: number;

  if (first > 12) {
    // First token is unambiguously the day.
    day = first;
    month = second;
  } else if (second > 12) {
    // Second token is unambiguously the day.
    month = first;
    day = second;
  } else {
    // Ambiguous: both could be day or month.
    if (locale === "us") {
      month = first;
      day = second;
    } else {
      day = first;
      month = second;
    }
  }

  if (!isValidCalendarDate(year, month, day)) return null;

  return `${yearStr}-${pad2(month)}-${pad2(day)}`;
}
