import { readFileSync } from "fs";
import { promises as fs } from "fs";
import path from "path";

export function loadEnvFile(filePath = ".env"): void {
  try {
    const content = readFileSync(filePath, "utf-8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      const [key, ...valueParts] = trimmed.split("=");
      if (!key) continue;
      const value = valueParts.join("=").trim();
      if (process.env[key] === undefined) {
        process.env[key] = value.replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // .env is optional; process.env may already contain the keys.
  }
}

export function section(title: string, body: unknown) {
  console.log("\n" + "=".repeat(60));
  console.log(title);
  console.log("=".repeat(60));
  console.log(typeof body === "string" ? body : JSON.stringify(body, null, 2));
}

export async function loadFixture(relativePath: string) {
  const filePath = path.resolve(relativePath);
  const buffer = await fs.readFile(filePath);
  const stats = await fs.stat(filePath);
  return { filePath, buffer, size: stats.size };
}
