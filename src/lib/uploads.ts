import "server-only";
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { env } from "./env";

export const MAX_UPLOAD_BYTES = 10 * 1024 ** 3;
const KEEP_MS = 24 * 3600_000;
const ID = /^[0-9a-f-]{36}$/;
export const DUMP_NAME = /\.(sql|dump|dmp|gz|tgz|tar|archive|bson|zst|bz2|xz)$/i;

// Absolute, because the engine reads the file by its path on the server.
const dir = () => resolve(env().BASTION_DATA_DIR, "imports");

/** Where an upload lives, or null for an id that isn't one of ours. */
export function uploadPath(id: string): string | null {
  return ID.test(id) ? join(dir(), id) : null;
}

export function removeUpload(id: string) {
  const p = uploadPath(id);
  if (p) rmSync(p, { force: true });
}

/** Uploads are only staging for a restore; anything a day old was abandoned. */
function sweep() {
  try {
    for (const f of readdirSync(dir())) {
      const p = join(dir(), f);
      if (Date.now() - statSync(p).mtimeMs > KEEP_MS) rmSync(p, { force: true });
    }
  } catch {
    // Nothing to sweep yet.
  }
}

/** Streams a request body to a private file without holding it in memory. */
export async function saveUpload(body: ReadableStream<Uint8Array>): Promise<{ id: string; size: number }> {
  sweep();
  mkdirSync(dir(), { recursive: true, mode: 0o700 });
  const id = randomUUID();
  const path = join(dir(), id);
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) return done(new Error("The file is larger than 10 GB"));
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]), limit, createWriteStream(path, { mode: 0o600 }));
  } catch (error) {
    rmSync(path, { force: true });
    throw error;
  }
  if (size === 0) {
    rmSync(path, { force: true });
    throw new Error("The file is empty");
  }
  return { id, size };
}
