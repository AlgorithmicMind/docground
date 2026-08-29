const DEFAULT_TOLERANCE = 1e-9;

export interface InvariantCheck {
  id: string;
  expression: string;
  tolerance?: number;
}

export interface InvariantCheckResult {
  id: string;
  passed: boolean;
  actual?: number;
  expected?: number;
  diff?: number;
  message?: string;
}

export interface InvariantReport {
  ok: boolean;
  checks: InvariantCheckResult[];
  discrepancies: Array<{ id: string; actual: number; expected: number; diff: number }>;
  confidenceScore: number;
}

function getPathValue(obj: unknown, path: string): unknown {
  if (typeof obj !== "object" || obj === null) return undefined;
  return (obj as Record<string, unknown>)[path];
}

function resolveAggregates(expr: string, ctx: Record<string, unknown>): string {
  // sum(items.price)
  let result = expr.replace(/sum\(([^)]+)\)/g, (_, arg) => {
    const [arrName, propName] = arg.split(".").map((s: string) => s.trim());
    const arr = ctx[arrName];
    if (!Array.isArray(arr)) return "0";
    const total = arr.reduce((acc, item) => {
      const v = propName ? getPathValue(item, propName) : item;
      return acc + Number(v ?? 0);
    }, 0);
    return String(total);
  });

  // avg(items.price)
  result = result.replace(/avg\(([^)]+)\)/g, (_, arg) => {
    const [arrName, propName] = arg.split(".").map((s: string) => s.trim());
    const arr = ctx[arrName];
    if (!Array.isArray(arr) || arr.length === 0) return "0";
    const total = arr.reduce((acc, item) => {
      const v = propName ? getPathValue(item, propName) : item;
      return acc + Number(v ?? 0);
    }, 0);
    return String(total / arr.length);
  });

  // count(items)
  result = result.replace(/count\(([^)]+)\)/g, (_, arg) => {
    const arr = ctx[arg.trim()];
    return String(Array.isArray(arr) ? arr.length : 0);
  });

  return result;
}

function bindVariables(expr: string, ctx: Record<string, unknown>): string {
  const keys = Object.keys(ctx).sort((a, b) => b.length - a.length);
  let result = expr;
  for (const key of keys) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) continue;
    result = result.replace(new RegExp(`\\b${key}\\b`, "g"), `__ctx[${JSON.stringify(key)}]`);
  }
  return result;
}

function evaluate(expr: string, ctx: Record<string, unknown>): number | boolean {
  const source = `return (${expr});`;
  const fn = new Function("__ctx", source);
  return fn(ctx) as number | boolean;
}

function splitComparison(expr: string): { left: string; op: string; right: string } | null {
  const patterns = [
    /===/,
    /==/,
    />=/,
    /<=/,
    />/,
    /</,
  ];

  for (const pattern of patterns) {
    const match = expr.match(new RegExp(`^(.*?)(${pattern.source})(.*)$`));
    if (match) {
      return { left: match[1].trim(), op: match[2].trim(), right: match[3].trim() };
    }
  }
  return null;
}

function within(actual: number, expected: number, op: string, tolerance: number): boolean {
  switch (op) {
    case "===":
    case "==":
      return Math.abs(actual - expected) <= tolerance;
    case ">=":
      return actual >= expected - tolerance;
    case "<=":
      return actual <= expected + tolerance;
    case ">":
      return actual > expected + tolerance;
    case "<":
      return actual < expected - tolerance;
    default:
      return false;
  }
}

export class InvariantEngine {
  private checks: InvariantCheck[] = [];

  addCheck(check: InvariantCheck): this {
    this.checks.push(check);
    return this;
  }

  check(data: Record<string, unknown>): InvariantReport {
    const results: InvariantCheckResult[] = [];
    const discrepancies: Array<{ id: string; actual: number; expected: number; diff: number }> = [];

    for (const check of this.checks) {
      const tolerance = check.tolerance ?? DEFAULT_TOLERANCE;
      const withAggregates = resolveAggregates(check.expression, data);
      const bound = bindVariables(withAggregates, data);

      const comparison = splitComparison(bound);
      let passed = false;
      let actual: number | undefined;
      let expected: number | undefined;
      let diff: number | undefined;
      let message: string | undefined;

      if (comparison) {
        try {
          actual = Number(evaluate(comparison.left, data));
          expected = Number(evaluate(comparison.right, data));
          diff = actual - expected;
          passed = within(actual, expected, comparison.op, tolerance);
          message = passed
            ? undefined
            : `Expected ${comparison.left} ${comparison.op} ${comparison.right}; got ${actual} vs ${expected}`;
        } catch (err) {
          passed = false;
          message = `Evaluation error: ${err instanceof Error ? err.message : String(err)}`;
        }
      } else {
        try {
          const raw = evaluate(bound, data);
          passed = Boolean(raw);
          actual = Number(raw);
          expected = 1;
          diff = actual - expected;
          message = passed ? undefined : `Expression evaluated to ${raw}`;
        } catch (err) {
          passed = false;
          message = `Evaluation error: ${err instanceof Error ? err.message : String(err)}`;
        }
      }

      results.push({
        id: check.id,
        passed,
        actual,
        expected,
        diff,
        message,
      });

      if (!passed && actual !== undefined && expected !== undefined && diff !== undefined) {
        discrepancies.push({
          id: check.id,
          actual,
          expected,
          diff,
        });
      }
    }

    const ok = results.length === 0 || results.every((r) => r.passed);
    const passedCount = results.filter((r) => r.passed).length;
    const totalCount = results.length || 1;

    const penalty = discrepancies.reduce((sum, d) => {
      const expectedAbs = Math.abs(d.expected) || 1;
      return sum + Math.min(Math.abs(d.diff) / expectedAbs, 1);
    }, 0) / totalCount;

    const confidenceScore = Math.max(0, Math.min(1, passedCount / totalCount - penalty));

    return { ok, checks: results, discrepancies, confidenceScore };
  }
}
