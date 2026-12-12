import assert from "node:assert/strict";
import { test } from "node:test";
import {
  base32Decode,
  base32Encode,
  counterAt,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  totpCode,
  verifyTotp,
} from "../src/lib/totp.ts";

// RFC 6238 appendix B uses the ASCII secret "12345678901234567890" with SHA-1.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

test("matches the RFC 6238 test vectors (last 6 digits)", () => {
  const vectors: [number, string][] = [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ];
  for (const [seconds, code] of vectors) assert.equal(totpCode(RFC_SECRET, counterAt(seconds * 1000)), code);
});

test("base32 round-trips", () => {
  const bytes = Buffer.from("any bytes at all \u0000ÿ");
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
});

test("accepts one step of drift and refuses replays", () => {
  const now = 1_700_000_000_000;
  const prev = totpCode(RFC_SECRET, counterAt(now) - 1);
  const used = verifyTotp(RFC_SECRET, prev, now, null);
  assert.equal(used, counterAt(now) - 1);
  assert.equal(verifyTotp(RFC_SECRET, prev, now, used), null);
  const tooOld = totpCode(RFC_SECRET, counterAt(now) - 2);
  assert.equal(verifyTotp(RFC_SECRET, tooOld, now, null), null);
  assert.equal(verifyTotp(RFC_SECRET, "12345", now, null), null);
});

test("recovery codes are unique and normalise", () => {
  const codes = generateRecoveryCodes();
  assert.equal(new Set(codes).size, 10);
  const first = codes[0] ?? "";
  assert.match(first, /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
  assert.equal(normalizeRecoveryCode(` ${first.toUpperCase()} `), first.replace(/-/g, ""));
});
