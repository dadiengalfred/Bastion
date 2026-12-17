import "server-only";
import { spawn } from "node:child_process";
import { type CatalogueEntry, LOGO_FILE, parseCatalogue } from "./enginecore";

const ENGINE_CONTAINER = "coolify";
const TEMPLATES = "/var/www/html/templates/service-templates.json";
const LOGOS = "/var/www/html/public/svgs";

/** Reads a file from inside the engine's container, so the catalogue always matches what it can install. */
function readEngineFile(path: string, maxBytes: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = spawn("docker", ["exec", ENGINE_CONTAINER, "cat", "--", path], { stdio: ["ignore", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.on("error", () => resolve(null));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 && size <= maxBytes ? Buffer.concat(chunks) : null);
    });
  });
}

type Cached = { at: number; list: CatalogueEntry[] };
const g = globalThis as typeof globalThis & { bastionCatalogue?: Cached; bastionLogos?: Map<string, Buffer | null> };

/** The engine's catalogue of ready-made apps. Cached for an hour; it only changes when the engine is upgraded. */
export async function catalogue(): Promise<CatalogueEntry[]> {
  const cached = g.bastionCatalogue;
  if (cached && Date.now() - cached.at < 60 * 60_000) return cached.list;
  const raw = await readEngineFile(TEMPLATES, 16 * 1024 * 1024);
  if (!raw) throw new Error("Couldn't read the app catalogue from the deployment engine.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new Error("The deployment engine's app catalogue isn't valid JSON.");
  }
  const list = parseCatalogue(parsed);
  g.bastionCatalogue = { at: Date.now(), list };
  return list;
}

export async function catalogueEntry(id: string): Promise<CatalogueEntry | null> {
  return (await catalogue()).find((c) => c.id === id) ?? null;
}

export async function catalogueLogo(file: string): Promise<Buffer | null> {
  if (!LOGO_FILE.test(file)) return null;
  const logos = (g.bastionLogos ??= new Map());
  if (logos.has(file)) return logos.get(file) ?? null;
  const data = await readEngineFile(`${LOGOS}/${file}`, 2 * 1024 * 1024);
  if (logos.size > 500) logos.clear();
  logos.set(file, data);
  return data;
}
