import assert from "node:assert/strict";
import { test } from "node:test";
import { caddySite } from "../src/lib/caddy.ts";
import { domainParts, Hostname, inCidr, isCloudflare, judgeDns, recommendedRecords } from "../src/lib/domaincore.ts";

const server = { ipv4: ["213.199.32.40"], ipv6: [], cnameTarget: "213-199-32-40.sslip.io" };

test("pasted URLs become bare hostnames; junk is refused", () => {
  assert.equal(Hostname.parse(" https://Shop.COM/path?x=1 "), "shop.com");
  assert.equal(Hostname.parse("app.shop.com."), "app.shop.com");
  assert.equal(Hostname.parse("shop.com:8443"), "shop.com");
  for (const bad of ["shop", "shop.com {", "a b.com", "shop.com\nimport /etc/passwd", "*.shop.com", "-x.com"]) {
    assert.equal(Hostname.safeParse(bad).success, false, bad);
  }
});

test("apex vs subdomain, including two-part suffixes", () => {
  assert.deepEqual(domainParts("shop.com"), { apex: "shop.com", isApex: true, recordName: "@" });
  assert.deepEqual(domainParts("www.shop.co.uk"), { apex: "shop.co.uk", isApex: false, recordName: "www" });
  assert.deepEqual(domainParts("a.b.shop.com.ng"), { apex: "shop.com.ng", isApex: false, recordName: "a.b" });
  assert.equal(domainParts("shop.notarealtld"), null);
});

test("apex gets an A record, a subdomain gets a CNAME", () => {
  assert.deepEqual(recommendedRecords("shop.com", server), [{ type: "A", name: "@", value: "213.199.32.40" }]);
  assert.deepEqual(recommendedRecords("app.shop.com", server), [{ type: "CNAME", name: "app", value: "213-199-32-40.sslip.io" }]);
  assert.deepEqual(recommendedRecords("app.shop.com", { ...server, cnameTarget: null }), [
    { type: "A", name: "app", value: "213.199.32.40" },
  ]);
});

test("DNS verdicts say exactly what's wrong", () => {
  const none = judgeDns({ a: [], aaaa: [], cname: null }, server);
  assert.equal(none.ok, false);
  assert.equal(!none.ok && none.state, "pending");

  assert.equal(judgeDns({ a: ["213.199.32.40"], aaaa: [], cname: null }, server).ok, true);
  const viaCname = judgeDns({ a: ["213.199.32.40"], aaaa: [], cname: "213-199-32-40.sslip.io" }, server);
  assert.ok(viaCname.ok && viaCname.message.includes("sslip.io"));

  const elsewhere = judgeDns({ a: ["76.76.21.21"], aaaa: [], cname: null }, server);
  assert.ok(!elsewhere.ok && elsewhere.state === "misconfigured" && elsewhere.message.includes("76.76.21.21"));

  const mixed = judgeDns({ a: ["213.199.32.40", "1.2.3.4"], aaaa: [], cname: null }, server);
  assert.ok(!mixed.ok && mixed.message.includes("Also points to 1.2.3.4"));

  const v6 = judgeDns({ a: ["213.199.32.40"], aaaa: ["2606:4700::1"], cname: null }, server);
  assert.ok(!v6.ok && v6.message.includes("AAAA"));

  const cf = judgeDns({ a: ["104.21.5.9", "172.67.1.2"], aaaa: [], cname: null }, server);
  assert.ok(!cf.ok && cf.message.includes("Cloudflare"));
});

test("CIDR matching", () => {
  assert.ok(inCidr("104.21.5.9", "104.16.0.0/13"));
  assert.ok(!inCidr("104.24.0.1", "104.16.0.0/13"));
  assert.ok(isCloudflare("172.67.1.2"));
  assert.ok(!isCloudflare("213.199.32.40"));
  assert.ok(!inCidr("not-an-ip", "10.0.0.0/8"));
});

test("Caddy site lists every host and adds 308 redirects", () => {
  const out = caddySite(["shop.com", "app.213-199-32-40.sslip.io"], 16001, {
    panelUpstream: null,
    redirects: [{ from: "www.shop.com", to: "shop.com" }],
  });
  assert.ok(out.includes("shop.com, app.213-199-32-40.sslip.io {"));
  assert.ok(out.includes("reverse_proxy 127.0.0.1:16001"));
  assert.ok(out.includes("www.shop.com {\n\tredir https://shop.com{uri} 308\n}"));
  assert.ok(!out.includes("forward_auth"));
  const studio = caddySite(["studio-x.example.com"], 17000, { panelUpstream: "127.0.0.1:3000" });
  assert.ok(studio.includes("forward_auth 127.0.0.1:3000"));
});
