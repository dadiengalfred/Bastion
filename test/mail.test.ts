import assert from "node:assert/strict";
import { test } from "node:test";
import { ALERT_KEYS, parsePrefs, wants } from "../src/lib/alertcore.ts";
import { renderEmail } from "../src/lib/emails.ts";
import { fromHeader, mailKeys, mailVars, PROVIDERS, providerById, type Smtp, SmtpInput, wantsMail } from "../src/lib/mailcore.ts";

const smtp: Smtp = {
  provider: "resend",
  host: "smtp.resend.com",
  port: 465,
  security: "ssl",
  username: "resend",
  password: "re_secret",
  fromEmail: "hello@shop.com",
  fromName: "Shop",
};

test("Laravel gets MAIL_* keys with the right scheme and encryption", () => {
  const v = mailVars("laravel", smtp);
  assert.equal(v.MAIL_MAILER, "smtp");
  assert.equal(v.MAIL_SCHEME, "smtps");
  assert.equal(v.MAIL_ENCRYPTION, "ssl");
  assert.equal(v.MAIL_HOST, "smtp.resend.com");
  assert.equal(v.MAIL_PORT, "465");
  assert.equal(v.MAIL_PASSWORD, "re_secret");
  assert.equal(v.MAIL_FROM_ADDRESS, "hello@shop.com");
  assert.equal(v.SMTP_HOST, undefined);
  const tls = mailVars("laravel", { ...smtp, port: 587, security: "starttls" });
  assert.equal(tls.MAIL_SCHEME, "smtp");
  assert.equal(tls.MAIL_ENCRYPTION, "tls");
});

test("CodeIgniter gets email_* overrides, Django gets EMAIL_*", () => {
  const ci = mailVars("codeigniter", smtp);
  assert.equal(ci.email_SMTPHost, "smtp.resend.com");
  assert.equal(ci.email_SMTPCrypto, "ssl");
  assert.equal(ci.email_protocol, "smtp");
  const dj = mailVars("django", { ...smtp, security: "starttls", port: 587 });
  assert.equal(dj.EMAIL_USE_TLS, "True");
  assert.equal(dj.EMAIL_USE_SSL, "False");
  assert.equal(dj.DEFAULT_FROM_EMAIL, '"Shop" <hello@shop.com>');
});

test("other apps get SMTP_*, plus any family their .env.example uses", () => {
  const node = mailVars("nextjs", smtp);
  assert.equal(node.SMTP_HOST, "smtp.resend.com");
  assert.equal(node.SMTP_SECURE, "true");
  assert.equal(node.MAIL_HOST, undefined);
  const withTemplate = mailVars("nextjs", smtp, ["MAIL_HOST", "MAIL_PORT"]);
  assert.equal(withTemplate.MAIL_HOST, "smtp.resend.com");
  assert.equal(withTemplate.SMTP_HOST, "smtp.resend.com");
});

test("mailKeys lists the same names mailVars sets, without needing secrets", () => {
  assert.deepEqual(mailKeys("laravel").sort(), Object.keys(mailVars("laravel", smtp)).sort());
  assert.ok(!mailKeys("nextjs").includes("MAIL_HOST"));
});

test("fromHeader can't be used to inject extra recipients", () => {
  assert.equal(fromHeader({ fromEmail: "a@b.co", fromName: 'Evil", x@y.z <' }), '"Evil, x@y.z <" <a@b.co>');
  assert.equal(fromHeader({ fromEmail: "a@b.co", fromName: "" }), "a@b.co");
});

test("wantsMail spots apps that send email", () => {
  assert.ok(wantsMail("laravel", []));
  assert.ok(wantsMail(null, ["SMTP_HOST"]));
  assert.ok(!wantsMail("nextjs", ["DATABASE_URL"]));
});

test("every preset is valid SMTP input", () => {
  for (const p of PROVIDERS.filter((x) => x.id !== "custom")) {
    const r = SmtpInput.safeParse({ ...p, provider: p.id, username: p.username ?? "u", password: "", fromEmail: "a@b.co", fromName: "" });
    assert.ok(r.success, p.id);
  }
  assert.equal(providerById("nope"), null);
  assert.equal(SmtpInput.safeParse({ ...smtp, host: "smtp.x.com; rm -rf" }).success, false);
});

test("alert defaults and role limits", () => {
  assert.equal(wants({}, "viewer", "account"), true);
  assert.equal(wants({}, "viewer", "deploy_failed"), false);
  assert.equal(wants({}, "operator", "deploy_failed"), true);
  assert.equal(wants({}, "operator", "security"), false);
  assert.equal(wants({}, "admin", "security"), true);
  assert.equal(wants({}, "admin", "deploy_succeeded"), false);
  assert.equal(wants({ deploy_succeeded: true }, "admin", "deploy_succeeded"), true);
  assert.equal(wants({ security: true }, "viewer", "security"), false);
  assert.deepEqual(parsePrefs('{"account":false,"bogus":true}'), {});
  assert.deepEqual(parsePrefs('{"account":false}'), { account: false });
  assert.deepEqual(parsePrefs("not json"), {});
  assert.ok(ALERT_KEYS.length >= 5);
});

test("emails escape everything that came from outside", () => {
  const m = renderEmail(
    {
      subject: "Deploy failed: <b>x</b>\r\nBcc: a@b.c",
      heading: "<script>alert(1)</script>",
      intro: "ip & stuff",
      rows: [["App", '"><img src=x>']],
      code: "</pre><script>",
      button: { label: "Open", url: "javascript:alert(1)" },
    },
    "panel.example.com",
  );
  assert.ok(!m.subject.includes("\n"));
  assert.ok(!m.html.includes("<script>"));
  assert.ok(!m.html.includes("<img"));
  assert.ok(!m.html.includes("javascript:"));
  assert.ok(m.text.includes("<script>alert(1)</script>"));
});
