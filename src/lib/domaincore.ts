// Pure domain rules: what to ask the user to set in DNS, and what a DNS answer means.
import { parse } from "tldts";
import { z } from "zod";

// Plain DNS names only, so nothing typed here can inject Caddyfile syntax.
export const HOSTNAME_RULE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const MAX_DOMAINS_PER_APP = 20;

/** Accepts what people paste ("https://Shop.com/", "shop.com.") and returns the bare hostname. */
export const Hostname = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) =>
    v
      .replace(/^[a-z]+:\/\//, "")
      .replace(/[/?#].*$/, "")
      .replace(/:\d+$/, "")
      .replace(/\.$/, ""),
  )
  .pipe(z.string().regex(HOSTNAME_RULE, "Enter a domain like shop.com or app.shop.com"));

export type DomainParts = {
  /** The registrable domain (shop.com, shop.co.uk). */
  apex: string;
  /** Whether the hostname is the registrable domain itself. */
  isApex: boolean;
  /** What to type in the DNS provider's "Name" field: "@" for the apex, else the subdomain part. */
  recordName: string;
};

export function domainParts(hostname: string): DomainParts | null {
  const p = parse(hostname);
  if (!p.domain || !p.isIcann) return null;
  const isApex = hostname === p.domain;
  return { apex: p.domain, isApex, recordName: isApex ? "@" : (p.subdomain ?? "") };
}

export type DnsRecord = { type: "A" | "CNAME"; name: string; value: string };

/** What the user should add: A records for an apex (CNAME isn't allowed there), CNAME otherwise. */
export function recommendedRecords(hostname: string, server: { ipv4: string[]; cnameTarget: string | null }): DnsRecord[] {
  const parts = domainParts(hostname);
  const name = parts?.recordName ?? hostname;
  if (parts && !parts.isApex && server.cnameTarget) return [{ type: "CNAME", name, value: server.cnameTarget }];
  return server.ipv4.map((ip) => ({ type: "A" as const, name, value: ip }));
}

export type DnsAnswer = { a: string[]; aaaa: string[]; cname: string | null };

export type DnsVerdict =
  | { ok: true; message: string }
  | { ok: false; state: "pending" | "misconfigured"; message: string };

// Cloudflare's published proxy ranges: an A record into these means the orange cloud is on, so
// traffic (and the certificate check) never reaches this server directly.
const CLOUDFLARE_V4 = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
  "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] ?? 0) * 2 ** 24 + (parts[1] ?? 0) * 2 ** 16 + (parts[2] ?? 0) * 2 ** 8 + (parts[3] ?? 0)) >>> 0;
}

export function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/");
  const a = ipv4ToInt(ip);
  const b = ipv4ToInt(base ?? "");
  const bits = Number(bitsText);
  if (a === null || b === null || !Number.isInteger(bits)) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

export const isCloudflare = (ip: string) => CLOUDFLARE_V4.some((c) => inCidr(ip, c));

const list = (ips: string[]) => ips.join(", ");

/** Decides whether a hostname's DNS points at this server, and if not, says exactly what to fix. */
export function judgeDns(answer: DnsAnswer, server: { ipv4: string[]; ipv6: string[] }): DnsVerdict {
  const { a, aaaa } = answer;
  if (a.length === 0 && aaaa.length === 0) {
    return { ok: false, state: "pending", message: "No DNS record found yet. Add the record below; it can take a few minutes to show up." };
  }
  if (a.length > 0 && a.every(isCloudflare)) {
    return {
      ok: false,
      state: "misconfigured",
      message: "This goes through Cloudflare's proxy (orange cloud). Switch the record to \"DNS only\" (grey cloud) so HTTPS can be set up here.",
    };
  }
  if (a.length === 0) {
    return { ok: false, state: "misconfigured", message: `Only an IPv6 (AAAA) record was found (${list(aaaa)}). Add the A record below.` };
  }
  const wrong = a.filter((ip) => !server.ipv4.includes(ip));
  if (wrong.length === a.length) {
    return { ok: false, state: "misconfigured", message: `Points to ${list(wrong)}, not this server (${list(server.ipv4)}). Change the record below.` };
  }
  if (wrong.length > 0) {
    return {
      ok: false,
      state: "misconfigured",
      message: `Also points to ${list(wrong)}. Remove ${wrong.length === 1 ? "that record" : "those records"}, or visitors are sent to the wrong server at random.`,
    };
  }
  const wrong6 = aaaa.filter((ip) => !server.ipv6.includes(ip));
  if (wrong6.length > 0) {
    return {
      ok: false,
      state: "misconfigured",
      message: `Has an IPv6 (AAAA) record pointing elsewhere (${list(wrong6)}). Remove it: the HTTPS certificate check prefers IPv6 and would fail.`,
    };
  }
  return { ok: true, message: answer.cname ? `Points here through ${answer.cname}.` : "Points to this server." };
}
