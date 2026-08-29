import { describe, it, expect } from "vitest";
import { parseAccountingNumber } from "../src/normalizers/currency.js";
import { parseISODate } from "../src/normalizers/tabular.js";

describe("parseAccountingNumber", () => {
  it("parses US formatted currency", () => {
    expect(parseAccountingNumber("$1,250.50")).toBe(1250.5);
    expect(parseAccountingNumber("1,250.50")).toBe(1250.5);
  });

  it("parses European formatted currency", () => {
    expect(parseAccountingNumber("1.250,50 €")).toBe(1250.5);
    expect(parseAccountingNumber("1.250,50")).toBe(1250.5);
    expect(parseAccountingNumber("1,50")).toBe(1.5);
  });

  it("parses plain integers and floats", () => {
    expect(parseAccountingNumber("1250")).toBe(1250);
    expect(parseAccountingNumber("1250.50")).toBe(1250.5);
    expect(parseAccountingNumber(1250.5)).toBe(1250.5);
  });

  it("strips currency symbols and whitespace", () => {
    expect(parseAccountingNumber("  $ 1,250.50  ")).toBe(1250.5);
    expect(parseAccountingNumber("€1.250,50")).toBe(1250.5);
    expect(parseAccountingNumber("£ 1,000.00")).toBe(1000);
  });

  it("handles accounting negative numbers in parentheses", () => {
    expect(parseAccountingNumber("(450.00)")).toBe(-450);
    expect(parseAccountingNumber("(450,50)")).toBe(-450.5);
  });

  it("handles explicit negative signs", () => {
    expect(parseAccountingNumber("-1,250.50")).toBe(-1250.5);
    expect(parseAccountingNumber("1,250.50-")).toBe(-1250.5);
  });

  it("returns null for non-numeric values", () => {
    expect(parseAccountingNumber("abc")).toBeNull();
    expect(parseAccountingNumber("")).toBeNull();
    expect(parseAccountingNumber(NaN)).toBeNull();
  });
});

describe("parseISODate", () => {
  it("keeps already ISO dates", () => {
    expect(parseISODate("2024-03-15")).toBe("2024-03-15");
  });

  it("parses year-first dates", () => {
    expect(parseISODate("2024/03/15")).toBe("2024-03-15");
    expect(parseISODate("2024.03.15")).toBe("2024-03-15");
  });

  it("parses international DD/MM/YYYY dates", () => {
    expect(parseISODate("15/03/2024")).toBe("2024-03-15");
    expect(parseISODate("15-03-2024")).toBe("2024-03-15");
    expect(parseISODate("15.03.2024")).toBe("2024-03-15");
  });

  it("parses US MM/DD/YYYY dates", () => {
    expect(parseISODate("03/15/2024", "us")).toBe("2024-03-15");
  });

  it("resolves ambiguous dates with the default international locale", () => {
    // 05/03/2024 is ambiguous; international means DD/MM.
    expect(parseISODate("05/03/2024")).toBe("2024-03-05");
    // With US locale it should be interpreted as MM/DD.
    expect(parseISODate("05/03/2024", "us")).toBe("2024-05-03");
  });

  it("disambiguates by out-of-range values", () => {
    expect(parseISODate("25/03/2024")).toBe("2024-03-25");
    expect(parseISODate("03/25/2024")).toBe("2024-03-25");
  });

  it("returns null for invalid dates", () => {
    expect(parseISODate("2024-13-15")).toBeNull();
    expect(parseISODate("not a date")).toBeNull();
    expect(parseISODate("")).toBeNull();
  });
});
