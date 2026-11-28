const DEFAULT_TOLERANCE = 1e-9;
const MAX_EXPR_LENGTH = 2048;
const MAX_TOKENS = 512;
const MAX_AST_DEPTH = 32;

const FORBIDDEN_PROPS = new Set(["__proto__", "constructor", "prototype"]);
const ALLOWED_FUNCTIONS = new Set(["sum", "avg", "count", "abs"]);
const COMPARISON_OPS = new Set(["===", "==", ">=", "<=", ">", "<"]);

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

type TokenType =
  | "number"
  | "string"
  | "boolean"
  | "null"
  | "ident"
  | "op"
  | "paren"
  | "bracket"
  | "dot"
  | "comma";

interface Token {
  type: TokenType;
  value: string;
}

type AstNode =
  | { kind: "literal"; value: number | string | boolean | null }
  | { kind: "ident"; name: string }
  | { kind: "member"; object: AstNode; property: string }
  | { kind: "index"; object: AstNode; index: AstNode }
  | { kind: "unary"; op: "!" | "-" | "+"; arg: AstNode }
  | { kind: "binary"; op: string; left: AstNode; right: AstNode }
  | { kind: "call"; name: string; args: AstNode[] };

function safeGet(obj: unknown, prop: unknown): unknown {
  if (obj === null || obj === undefined) return undefined;
  if (typeof prop === "string" && FORBIDDEN_PROPS.has(prop)) {
    return undefined;
  }
  if (Array.isArray(obj)) {
    if (prop === "length") return obj.length;
    if (typeof prop === "number" && Number.isInteger(prop) && prop >= 0 && prop < obj.length) {
      return obj[prop];
    }
    return undefined;
  }
  if (typeof obj === "string") {
    if (prop === "length") return obj.length;
    return undefined;
  }
  if (typeof obj === "object") {
    const key = String(prop);
    if (FORBIDDEN_PROPS.has(key)) return undefined;
    if (Object.hasOwn(obj, key)) {
      return (obj as Record<string, unknown>)[key];
    }
  }
  return undefined;
}

const THREE_CHAR_OPS = new Set(["===", "!=="]);
const TWO_CHAR_OPS = new Set(["==", "!=", ">=", "<=", "&&", "||"]);
const ONE_CHAR_OPS = new Set(["+", "-", "*", "/", "%", ">", "<", "!"]);

function tokenize(expr: string): Token[] {
  if (typeof expr !== "string") {
    throw new Error("Expression must be a string.");
  }
  if (expr.length === 0) {
    throw new Error("Expression cannot be empty.");
  }
  if (expr.length > MAX_EXPR_LENGTH) {
    throw new Error(`Expression exceeds maximum length of ${MAX_EXPR_LENGTH} characters.`);
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i]!;

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (tokens.length >= MAX_TOKENS) {
      throw new Error(`Expression exceeds maximum token count of ${MAX_TOKENS}.`);
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let str = "";
      let closed = false;
      while (i < expr.length) {
        const c = expr[i]!;
        if (c === "\\") {
          i++;
          if (i >= expr.length) throw new Error("Unterminated string escape.");
          const esc = expr[i]!;
          switch (esc) {
            case "n":
              str += "\n";
              break;
            case "t":
              str += "\t";
              break;
            case "r":
              str += "\r";
              break;
            case "\\":
              str += "\\";
              break;
            case "'":
              str += "'";
              break;
            case '"':
              str += '"';
              break;
            default:
              str += esc;
          }
          i++;
          continue;
        }
        if (c === quote) {
          closed = true;
          i++;
          break;
        }
        str += c;
        i++;
      }
      if (!closed) throw new Error("Unterminated string literal.");
      tokens.push({ type: "string", value: str });
      continue;
    }

    // Numbers (digits or '.' followed by digit)
    if (/[0-9]/.test(ch) || (ch === "." && i + 1 < expr.length && /[0-9]/.test(expr[i + 1]!))) {
      const slice = expr.slice(i);
      const match = slice.match(/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/);
      if (!match) {
        throw new Error(`Invalid numeric literal near position ${i}.`);
      }
      tokens.push({ type: "number", value: match[0] });
      i += match[0].length;
      continue;
    }

    // Identifiers and keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const slice = expr.slice(i);
      const match = slice.match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
      const word = match![0];
      i += word.length;
      if (word === "true" || word === "false") {
        tokens.push({ type: "boolean", value: word });
      } else if (word === "null") {
        tokens.push({ type: "null", value: word });
      } else {
        tokens.push({ type: "ident", value: word });
      }
      continue;
    }

    // Multi-character operators
    const three = expr.slice(i, i + 3);
    if (THREE_CHAR_OPS.has(three)) {
      tokens.push({ type: "op", value: three });
      i += 3;
      continue;
    }

    const two = expr.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }

    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }

    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
      continue;
    }
    if (ch === "[" || ch === "]") {
      tokens.push({ type: "bracket", value: ch });
      i++;
      continue;
    }
    if (ch === ".") {
      tokens.push({ type: "dot", value: ch });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", value: ch });
      i++;
      continue;
    }

    throw new Error(`Unsupported character "${ch}" at position ${i}.`);
  }

  return tokens;
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    if (!tok) throw new Error("Unexpected end of expression.");
    this.pos++;
    return tok;
  }

  private match(type: TokenType, value?: string): boolean {
    const tok = this.peek();
    if (!tok || tok.type !== type) return false;
    if (value !== undefined && tok.value !== value) return false;
    this.pos++;
    return true;
  }

  private checkDepth(depth: number) {
    if (depth > MAX_AST_DEPTH) {
      throw new Error(`Expression exceeds maximum nesting depth of ${MAX_AST_DEPTH}.`);
    }
  }

  parse(): AstNode {
    const node = this.parseOr(0);
    if (this.pos < this.tokens.length) {
      const extra = this.tokens[this.pos]!;
      throw new Error(`Unexpected token "${extra.value}".`);
    }
    return node;
  }

  private parseOr(depth: number): AstNode {
    this.checkDepth(depth);
    let left = this.parseAnd(depth + 1);
    while (this.match("op", "||")) {
      const right = this.parseAnd(depth + 1);
      left = { kind: "binary", op: "||", left, right };
    }
    return left;
  }

  private parseAnd(depth: number): AstNode {
    this.checkDepth(depth);
    let left = this.parseEquality(depth + 1);
    while (this.match("op", "&&")) {
      const right = this.parseEquality(depth + 1);
      left = { kind: "binary", op: "&&", left, right };
    }
    return left;
  }

  private parseEquality(depth: number): AstNode {
    this.checkDepth(depth);
    let left = this.parseRelational(depth + 1);
    while (
      this.match("op", "===") ||
      this.match("op", "!==") ||
      this.match("op", "==") ||
      this.match("op", "!=")
    ) {
      const op = this.tokens[this.pos - 1]!.value;
      const right = this.parseRelational(depth + 1);
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseRelational(depth: number): AstNode {
    this.checkDepth(depth);
    let left = this.parseAdditive(depth + 1);
    while (
      this.match("op", ">=") ||
      this.match("op", "<=") ||
      this.match("op", ">") ||
      this.match("op", "<")
    ) {
      const op = this.tokens[this.pos - 1]!.value;
      const right = this.parseAdditive(depth + 1);
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseAdditive(depth: number): AstNode {
    this.checkDepth(depth);
    let left = this.parseMultiplicative(depth + 1);
    while (this.match("op", "+") || this.match("op", "-")) {
      const op = this.tokens[this.pos - 1]!.value;
      const right = this.parseMultiplicative(depth + 1);
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseMultiplicative(depth: number): AstNode {
    this.checkDepth(depth);
    let left = this.parseUnary(depth + 1);
    while (this.match("op", "*") || this.match("op", "/") || this.match("op", "%")) {
      const op = this.tokens[this.pos - 1]!.value;
      const right = this.parseUnary(depth + 1);
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseUnary(depth: number): AstNode {
    this.checkDepth(depth);
    if (this.match("op", "!") || this.match("op", "-") || this.match("op", "+")) {
      const op = this.tokens[this.pos - 1]!.value as "!" | "-" | "+";
      const arg = this.parseUnary(depth + 1);
      return { kind: "unary", op, arg };
    }
    return this.parsePostfix(depth + 1);
  }

  private parsePostfix(depth: number): AstNode {
    this.checkDepth(depth);
    let node = this.parsePrimary(depth + 1);

    while (true) {
      if (this.match("dot")) {
        const tok = this.consume();
        if (tok.type !== "ident") {
          throw new Error(`Expected property name after ".", got "${tok.value}".`);
        }
        if (FORBIDDEN_PROPS.has(tok.value)) {
          throw new Error(`Access to property "${tok.value}" is forbidden.`);
        }
        node = { kind: "member", object: node, property: tok.value };
        continue;
      }
      if (this.match("bracket", "[")) {
        const index = this.parseOr(depth + 1);
        if (!this.match("bracket", "]")) {
          throw new Error('Expected closing "]".');
        }
        node = { kind: "index", object: node, index };
        continue;
      }
      if (this.match("paren", "(")) {
        throw new Error("Arbitrary function calls are not allowed.");
      }
      break;
    }

    return node;
  }

  private parsePrimary(depth: number): AstNode {
    this.checkDepth(depth);
    const tok = this.peek();
    if (!tok) {
      throw new Error("Unexpected end of expression.");
    }

    if (tok.type === "number") {
      this.consume();
      const num = Number(tok.value);
      if (!Number.isFinite(num)) {
        throw new Error(`Non-finite numeric literal "${tok.value}".`);
      }
      return { kind: "literal", value: num };
    }

    if (tok.type === "string") {
      this.consume();
      return { kind: "literal", value: tok.value };
    }

    if (tok.type === "boolean") {
      this.consume();
      return { kind: "literal", value: tok.value === "true" };
    }

    if (tok.type === "null") {
      this.consume();
      return { kind: "literal", value: null };
    }

    if (tok.type === "paren" && tok.value === "(") {
      this.consume();
      const inner = this.parseOr(depth + 1);
      if (!this.match("paren", ")")) {
        throw new Error('Expected closing ")".');
      }
      return inner;
    }

    if (tok.type === "ident") {
      this.consume();
      if (FORBIDDEN_PROPS.has(tok.value)) {
        throw new Error(`Identifier "${tok.value}" is forbidden.`);
      }
      if (this.match("paren", "(")) {
        if (!ALLOWED_FUNCTIONS.has(tok.value)) {
          throw new Error(`Function "${tok.value}" is not allowed.`);
        }
        const args: AstNode[] = [];
        if (!this.match("paren", ")")) {
          do {
            args.push(this.parseOr(depth + 1));
          } while (this.match("comma"));
          if (!this.match("paren", ")")) {
            throw new Error(`Expected closing ")" in call to "${tok.value}".`);
          }
        }
        return { kind: "call", name: tok.value, args };
      }
      return { kind: "ident", name: tok.value };
    }

    throw new Error(`Unexpected token "${tok.value}".`);
  }
}

function extractMemberChain(node: AstNode): string[] | null {
  const parts: string[] = [];
  let cur: AstNode = node;
  while (cur.kind === "member") {
    parts.unshift(cur.property);
    cur = cur.object;
  }
  if (cur.kind === "ident") {
    parts.unshift(cur.name);
    return parts;
  }
  return null;
}

function resolveAggregateCollection(
  arg: AstNode,
  ctx: Record<string, unknown>
): { items: unknown[]; prop?: string } {
  const chain = extractMemberChain(arg);
  if (chain && chain.length >= 2) {
    // Check if prefix resolves to an array (e.g. `items.price` or `order.items.price`).
    let prefixVal: unknown = ctx;
    for (let i = 0; i < chain.length - 1; i++) {
      prefixVal = safeGet(prefixVal, chain[i]!);
    }
    if (Array.isArray(prefixVal)) {
      return { items: prefixVal, prop: chain[chain.length - 1]! };
    }
  }

  const direct = evalAst(arg, ctx);
  if (Array.isArray(direct)) {
    return { items: direct };
  }
  return { items: [] };
}

function evalAst(node: AstNode, ctx: Record<string, unknown>): unknown {
  switch (node.kind) {
    case "literal":
      return node.value;
    case "ident":
      return safeGet(ctx, node.name);
    case "member":
      return safeGet(evalAst(node.object, ctx), node.property);
    case "index": {
      const target = evalAst(node.object, ctx);
      const idx = evalAst(node.index, ctx);
      return safeGet(target, idx);
    }
    case "unary": {
      const val = evalAst(node.arg, ctx);
      if (node.op === "!") return !val;
      if (node.op === "-") return -Number(val);
      return +Number(val);
    }
    case "binary": {
      if (node.op === "&&") {
        const l = evalAst(node.left, ctx);
        return l ? evalAst(node.right, ctx) : l;
      }
      if (node.op === "||") {
        const l = evalAst(node.left, ctx);
        return l ? l : evalAst(node.right, ctx);
      }
      const l = evalAst(node.left, ctx);
      const r = evalAst(node.right, ctx);
      switch (node.op) {
        case "+":
          return Number(l) + Number(r);
        case "-":
          return Number(l) - Number(r);
        case "*":
          return Number(l) * Number(r);
        case "/":
          return Number(l) / Number(r);
        case "%":
          return Number(l) % Number(r);
        case "===":
          return l === r;
        case "!==":
          return l !== r;
        case "==":
          return l == r;
        case "!=":
          return l != r;
        case ">=":
          return Number(l) >= Number(r);
        case "<=":
          return Number(l) <= Number(r);
        case ">":
          return Number(l) > Number(r);
        case "<":
          return Number(l) < Number(r);
        default:
          throw new Error(`Unsupported operator "${node.op}".`);
      }
    }
    case "call": {
      if (node.args.length !== 1) {
        throw new Error(`Function "${node.name}" expects exactly 1 argument.`);
      }
      const arg = node.args[0]!;
      if (node.name === "abs") {
        return Math.abs(Number(evalAst(arg, ctx)));
      }
      if (node.name === "count") {
        const val = evalAst(arg, ctx);
        return Array.isArray(val) ? val.length : 0;
      }
      const { items, prop } = resolveAggregateCollection(arg, ctx);
      if (items.length === 0) return 0;
      const total = items.reduce<number>((acc, item) => {
        const v = prop ? safeGet(item, prop) : item;
        const n = Number(v ?? 0);
        return acc + (Number.isFinite(n) ? n : 0);
      }, 0);
      if (node.name === "sum") return total;
      if (node.name === "avg") return total / items.length;
      throw new Error(`Unsupported function "${node.name}".`);
    }
  }
}

function formatAst(node: AstNode): string {
  switch (node.kind) {
    case "literal":
      return JSON.stringify(node.value);
    case "ident":
      return node.name;
    case "member":
      return `${formatAst(node.object)}.${node.property}`;
    case "index":
      return `${formatAst(node.object)}[${formatAst(node.index)}]`;
    case "unary":
      return `${node.op}${formatAst(node.arg)}`;
    case "binary":
      return `${formatAst(node.left)} ${node.op} ${formatAst(node.right)}`;
    case "call":
      return `${node.name}(${node.args.map(formatAst).join(", ")})`;
  }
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
      const tolerance =
        typeof check.tolerance === "number" && Number.isFinite(check.tolerance) && check.tolerance >= 0
          ? check.tolerance
          : DEFAULT_TOLERANCE;

      let passed = false;
      let actual: number | undefined;
      let expected: number | undefined;
      let diff: number | undefined;
      let message: string | undefined;

      try {
        const tokens = tokenize(check.expression);
        const ast = new Parser(tokens).parse();

        if (ast.kind === "binary" && COMPARISON_OPS.has(ast.op)) {
          actual = Number(evalAst(ast.left, data));
          expected = Number(evalAst(ast.right, data));
          if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
            passed = false;
            message = "Evaluation produced a non-finite number.";
          } else {
            diff = actual - expected;
            passed = within(actual, expected, ast.op, tolerance);
            message = passed
              ? undefined
              : `Expected ${formatAst(ast.left)} ${ast.op} ${formatAst(ast.right)}; got ${actual} vs ${expected}`;
          }
        } else {
          const raw = evalAst(ast, data);
          passed = Boolean(raw);
          actual = Number(raw);
          expected = 1;
          diff = Number.isFinite(actual) ? actual - expected : undefined;
          message = passed ? undefined : `Expression evaluated to ${String(raw)}`;
        }
      } catch (err) {
        passed = false;
        message = `Evaluation error: ${err instanceof Error ? err.message : String(err)}`;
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

    const penalty =
      discrepancies.reduce((sum, d) => {
        const expectedAbs = Math.abs(d.expected) || 1;
        return sum + Math.min(Math.abs(d.diff) / expectedAbs, 1);
      }, 0) / totalCount;

    const confidenceScore = Math.max(0, Math.min(1, passedCount / totalCount - penalty));

    return { ok, checks: results, discrepancies, confidenceScore };
  }
}
