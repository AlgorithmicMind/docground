function pad2(n: number): string {
  return n.toString().padStart(2, "0");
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
  const s = dateStr.trim();
  if (!s) return null;

  // Already ISO-8601; validate that the values are a real date.
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    // Catch impossible days like 2024-02-30.
    const date = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
    if (date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
    return s;
  }

  // Year-first formats.
  const yearFirst = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (yearFirst) {
    const [, y, m, d] = yearFirst;
    const month = Number(m);
    const day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${y}-${pad2(month)}-${pad2(day)}`;
  }

  // Day/month/year or month/day/year formats.
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (!dmy) return null;

  const first = Number(dmy[1]);
  const second = Number(dmy[2]);
  const year = dmy[3];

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

  if (day < 1 || day > 31 || month < 1 || month > 12) return null;

  return `${year}-${pad2(month)}-${pad2(day)}`;
}
