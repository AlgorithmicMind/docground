/**
 * Parse an accounting number in multi-region formats and return a plain number.
 *
 * Supported inputs:
 * - `$1,250.50` => 1250.5
 * - `1.250,50 €` => 1250.5
 * - `1,250` => 1250
 * - `(450.00)` => -450
 * - `-1.250,50` => -1250.5
 *
 * Returns `null` if the value cannot be parsed.
 */
export function parseAccountingNumber(val: string | number): number | null {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val !== "string") {
    return null;
  }

  let input = val.trim();
  if (input === "") return null;

  let negative = false;

  // Accounting parenthesis notation: (450.00) or (450,00)
  if (input.startsWith("(") && input.endsWith(")")) {
    negative = true;
    input = input.slice(1, -1);
  }

  // Strip common currency symbols and any surrounding whitespace/letters.
  input = input
    .replace(/[\$€£¥¢]/g, "")
    .replace(/[A-Za-z]/g, "")
    .replace(/\s+/g, "");

  // Detect explicit minus signs.
  if (input.startsWith("-") || input.endsWith("-")) {
    negative = true;
    input = input.replace(/^-|-$/g, "");
  }

  // If both . and , exist, the rightmost one with 1-2 trailing digits is the decimal separator.
  if (input.includes(".") && input.includes(",")) {
    const lastDot = input.lastIndexOf(".");
    const lastComma = input.lastIndexOf(",");

    if (lastComma > lastDot) {
      // e.g. 1.250,50 -> remove dots, comma is decimal
      input = input.replace(/\./g, "").replace(",", ".");
    } else {
      // e.g. 1,250.50 -> remove commas, dot is decimal
      input = input.replace(/,/g, "");
    }
  } else if (input.includes(",")) {
    // Decide whether the comma is a decimal or thousands separator.
    const parts = input.split(",");
    const afterLast = parts[parts.length - 1] ?? "";
    if (parts.length === 2 && (afterLast.length === 1 || afterLast.length === 2)) {
      // Most likely decimal (1,50 or 1,5)
      input = input.replace(",", ".");
    } else {
      // Thousands separator(s); drop all commas.
      input = input.replace(/,/g, "");
    }
  } else if (input.includes(".")) {
    // Decide whether the dot is a decimal or thousands separator.
    const parts = input.split(".");
    if (parts.length > 2) {
      // Multiple dots: the last one is decimal if it has 1-2 trailing digits.
      const afterLast = parts[parts.length - 1] ?? "";
      if (afterLast.length === 1 || afterLast.length === 2) {
        input = parts.slice(0, -1).join("").replace(/\./g, "") + "." + afterLast;
      } else {
        input = input.replace(/\./g, "");
      }
    } else {
      const before = parts[0] ?? "";
      const after = parts[1] ?? "";
      // Single dot with exactly 3 trailing digits and a short integer part
      // is usually a thousands separator (e.g. 1.000).
      if (after.length === 3 && before.length <= 3 && !before.startsWith("0")) {
        input = input.replace(/\./g, "");
      }
      // Otherwise keep dot as decimal.
    }
  }

  if (input === "") return null;

  const n = Number(input);
  if (!Number.isFinite(n)) return null;

  return negative ? -n : n;
}
