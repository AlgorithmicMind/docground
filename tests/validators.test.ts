import { describe, it, expect } from "vitest";
import { InvariantEngine } from "../src/validators/invariants.js";

describe("InvariantEngine", () => {
  it("passes a simple balance check", () => {
    const engine = new InvariantEngine();
    engine.addCheck({ id: "balance", expression: "subtotal + tax === total" });

    const report = engine.check({
      subtotal: 1000,
      tax: 210,
      total: 1210,
    });

    expect(report.ok).toBe(true);
    expect(report.checks[0]?.passed).toBe(true);
    expect(report.confidenceScore).toBe(1);
    expect(report.discrepancies).toHaveLength(0);
  });

  it("flags an incorrect balance with exact diff", () => {
    const engine = new InvariantEngine();
    engine.addCheck({ id: "balance", expression: "subtotal + tax === total" });

    const report = engine.check({
      subtotal: 1000,
      tax: 210,
      total: 1200,
    });

    expect(report.ok).toBe(false);
    expect(report.checks[0]?.passed).toBe(false);
    expect(report.checks[0]?.diff).toBeCloseTo(10);
    expect(report.discrepancies[0]).toEqual({
      id: "balance",
      actual: 1210,
      expected: 1200,
      diff: 10,
    });
    expect(report.confidenceScore).toBeLessThan(1);
  });

  it("validates sum of table items", () => {
    const engine = new InvariantEngine();
    engine.addCheck({
      id: "items-total",
      expression: "sum(items.amount) === total",
    });

    const report = engine.check({
      items: [{ amount: 100 }, { amount: 250 }, { amount: 50 }],
      total: 400,
    });

    expect(report.ok).toBe(true);
    expect(report.checks[0]?.passed).toBe(true);
  });

  it("flags a mismatch between sum of items and total", () => {
    const engine = new InvariantEngine();
    engine.addCheck({
      id: "items-total",
      expression: "sum(items.amount) === total",
    });

    const report = engine.check({
      items: [{ amount: 100 }, { amount: 250 }, { amount: 50 }],
      total: 350,
    });

    expect(report.ok).toBe(false);
    expect(report.checks[0]?.passed).toBe(false);
    expect(report.checks[0]?.actual).toBe(400);
    expect(report.checks[0]?.expected).toBe(350);
    expect(report.checks[0]?.diff).toBe(50);
  });

  it("computes a confidence score with multiple checks", () => {
    const engine = new InvariantEngine();
    engine.addCheck({ id: "a", expression: "x === y" });
    engine.addCheck({ id: "b", expression: "total >= 0" });

    const report = engine.check({
      x: 10,
      y: 10,
      total: 100,
    });

    expect(report.ok).toBe(true);
    expect(report.confidenceScore).toBe(1);
  });

  it("computes a lower confidence score when some checks fail", () => {
    const engine = new InvariantEngine();
    engine.addCheck({ id: "a", expression: "x === y" });
    engine.addCheck({ id: "b", expression: "total === 0" });

    const report = engine.check({
      x: 10,
      y: 9,
      total: 100,
    });

    expect(report.ok).toBe(false);
    expect(report.confidenceScore).toBeGreaterThanOrEqual(0);
    expect(report.confidenceScore).toBeLessThan(1);
    expect(report.checks).toHaveLength(2);
    expect(report.checks[0]?.passed).toBe(false);
    expect(report.checks[1]?.passed).toBe(false);
  });

  it("supports count and avg aggregations", () => {
    const engine = new InvariantEngine();
    engine.addCheck({
      id: "avg-equals",
      expression: "avg(items.score) === 50",
    });
    engine.addCheck({
      id: "count-equals",
      expression: "count(items) === 3",
    });

    const report = engine.check({
      items: [{ score: 40 }, { score: 50 }, { score: 60 }],
    });

    expect(report.ok).toBe(true);
    expect(report.checks[0]?.passed).toBe(true);
    expect(report.checks[1]?.passed).toBe(true);
  });

  it("respects a custom numeric tolerance", () => {
    const engine = new InvariantEngine();
    engine.addCheck({
      id: "float-balance",
      expression: "a + b === c",
      tolerance: 0.001,
    });

    const report = engine.check({
      a: 0.1,
      b: 0.2,
      c: 0.3000001,
    });

    expect(report.ok).toBe(true);
  });
});
