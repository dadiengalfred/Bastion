import "server-only";
import { timingSafeEqual } from "node:crypto";
import { sign } from "./crypto";

export const SESSION_COOKIE = "bastion_session";

export function macEquals(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Checks the cookie's signature only. Cheap enough for the proxy; it does not prove the session
 * is still live, so pages and routes must also call `loadSession`.
 */
export function readSessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const [id, mac] = token.split(".");
  if (!id || !mac) return null;
  return macEquals(sign(id, "session"), mac) ? id : null;
}
