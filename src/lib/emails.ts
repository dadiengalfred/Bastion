// The look of every email Bastion sends. Pure: takes content, returns the subject, plain text and
// HTML. Every value is escaped, since app names, IPs and usernames end up in here.

export type EmailContent = {
  subject: string;
  heading: string;
  intro: string;
  tone?: "good" | "warn" | "bad" | "neutral";
  rows?: [string, string][];
  /** Shown in a monospace box, e.g. the end of a deploy log. */
  code?: string;
  button?: { label: string; url: string };
  footer?: string;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const TONE = { good: "#16a34a", warn: "#d97706", bad: "#dc2626", neutral: "#ea580c" } as const;

export function renderEmail(c: EmailContent, server: string): { subject: string; text: string; html: string } {
  const footer = c.footer ?? `Sent by Bastion on ${server}. You get this because of your alert settings in the panel.`;
  const text = [
    c.heading,
    "",
    c.intro,
    ...(c.rows?.length ? ["", ...c.rows.map(([k, v]) => `${k}: ${v}`)] : []),
    ...(c.code ? ["", c.code] : []),
    ...(c.button ? ["", `${c.button.label}: ${c.button.url}`] : []),
    "",
    "--",
    footer,
  ].join("\n");

  const accent = TONE[c.tone ?? "neutral"];
  const rows = c.rows?.length
    ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:20px 0 4px">${c.rows
        .map(
          ([k, v]) =>
            `<tr><td style="padding:8px 0;border-top:1px solid #eee;color:#6b6b6b;font-size:13px;width:38%">${esc(k)}</td><td style="padding:8px 0;border-top:1px solid #eee;font-size:13px;color:#111">${esc(v)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const code = c.code
    ? `<pre style="margin:16px 0 0;padding:12px 14px;background:#111;color:#e5e5e5;border-radius:10px;font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-word">${esc(c.code)}</pre>`
    : "";
  const button = c.button && /^https?:\/\//.test(c.button.url)
    ? `<p style="margin:24px 0 0"><a href="${esc(c.button.url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:11px 20px;border-radius:999px;font-size:14px">${esc(c.button.label)}</a></p>`
    : "";

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#efefef;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111">
<table role="presentation" style="max-width:560px;width:100%;margin:0 auto;background:#fff;border-radius:18px;border-collapse:separate;overflow:hidden">
<tr><td style="height:4px;background:${accent}"></td></tr>
<tr><td style="padding:28px 28px 8px">
<p style="margin:0 0 18px;font-size:13px;font-weight:600;letter-spacing:.02em"><span style="display:inline-block;width:18px;height:18px;border-radius:6px;background:#ea580c;vertical-align:-4px;margin-right:8px"></span>Bastion</p>
<h1 style="margin:0;font-size:20px;line-height:1.3">${esc(c.heading)}</h1>
<p style="margin:10px 0 0;font-size:14px;line-height:1.6;color:#333">${esc(c.intro)}</p>
${rows}${code}${button}
</td></tr>
<tr><td style="padding:20px 28px 26px;font-size:12px;color:#8a8a8a;line-height:1.5">${esc(footer)}</td></tr>
</table></body></html>`;

  return { subject: c.subject.replace(/[\r\n]+/g, " "), text, html };
}
