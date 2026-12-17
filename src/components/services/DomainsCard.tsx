"use client";

import { ArrowRight, ArrowUpRight, CheckCircle2, Copy, Loader2, Lock, RefreshCw, Trash2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, FormError, inputClass, sendJson, useFormAction } from "@/components/forms";
import { type DnsRecord, domainParts, Hostname } from "@/lib/domaincore";

export type DomainView = {
  hostname: string;
  redirectTo: string | null;
  status: "pending" | "misconfigured" | "valid";
  message: string | null;
  https: boolean;
  verified: boolean;
  checked: string | null;
  records: DnsRecord[];
};

const POLL_MS = 8000;
const POLL_FOR_MS = 15 * 60_000;

function CopyValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left font-mono text-[12.5px] break-all hover:bg-frame"
      title="Copy"
    >
      {value}
      <Copy size={12} className={copied ? "text-good" : "text-muted"} />
    </button>
  );
}

function Records({ records, serverIp, isApex }: { records: DnsRecord[]; serverIp: string | null; isApex: boolean }) {
  if (records.length === 0) {
    return <p className="text-[13px] text-muted">This server's public IP isn't known, so there's no record to suggest yet.</p>;
  }
  const alt = !isApex && records[0]?.type === "CNAME" && serverIp ? { type: "A", name: records[0].name, value: serverIp } : null;
  return (
    <div className="space-y-2">
      <p className="text-[13px]">Set this record at your DNS provider (where you bought the domain):</p>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-[13px]">
          <thead className="bg-frame text-left text-muted">
            <tr>
              <th className="px-3 py-2 font-normal">Type</th>
              <th className="px-3 py-2 font-normal">Name</th>
              <th className="px-3 py-2 font-normal">Value</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={`${r.type}${r.value}`} className="border-t border-line">
                <td className="px-3 py-2 font-mono">{r.type}</td>
                <td className="px-3 py-2">
                  <CopyValue value={r.name} />
                </td>
                <td className="px-3 py-2">
                  <CopyValue value={r.value} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {alt && (
        <p className="text-[12.5px] text-muted">
          Or an <span className="font-mono">A</span> record for <span className="font-mono">{alt.name}</span> pointing to{" "}
          <span className="font-mono">{alt.value}</span>. If you use Cloudflare, set it to “DNS only” (grey cloud).
        </p>
      )}
      {isApex && (
        <p className="text-[12.5px] text-muted">
          Remove any other A or AAAA records for <span className="font-mono">@</span>. If you use Cloudflare, set it to “DNS only” (grey
          cloud).
        </p>
      )}
    </div>
  );
}

function DomainRow({
  name,
  d,
  primary,
  targets,
  serverIp,
  routing,
  live,
}: {
  name: string;
  d: DomainView;
  primary: boolean;
  targets: string[];
  serverIp: string | null;
  routing: boolean;
  live: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [redirect, setRedirect] = useState(d.redirectTo ?? "");
  const act = useFormAction();
  const url = `/api/apps/${name}/domains/${encodeURIComponent(d.hostname)}`;
  const parts = domainParts(d.hostname);
  const working = d.status === "valid" && d.https;

  async function patch(body: Record<string, unknown>) {
    if (await act.run(() => sendJson(url, "PATCH", body))) {
      setEditing(false);
      router.refresh();
    }
  }

  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {d.verified ? (
              <a href={`https://${d.hostname}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
                {d.hostname} <ArrowUpRight size={14} />
              </a>
            ) : (
              <span className="font-medium">{d.hostname}</span>
            )}
            {primary && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] text-white">Primary</span>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
            {d.status === "valid" ? (
              <span className="inline-flex items-center gap-1 text-good">
                <CheckCircle2 size={14} /> Valid configuration
              </span>
            ) : d.status === "pending" ? (
              <span className="inline-flex items-center gap-1 text-warn">
                <Loader2 size={14} className="animate-spin" /> Waiting for DNS
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-bad">
                <XCircle size={14} /> Invalid configuration
              </span>
            )}
            {d.status === "valid" &&
              routing &&
              (d.https ? (
                <span className="inline-flex items-center gap-1 text-good">
                  <Lock size={13} /> HTTPS ready
                </span>
              ) : live ? (
                <span className="inline-flex items-center gap-1 text-muted">
                  <Loader2 size={13} className="animate-spin" /> Issuing certificate…
                </span>
              ) : (
                <span className="text-muted">Goes live with the next deploy</span>
              ))}
            {d.redirectTo && (
              <span className="text-muted">
                <ArrowRight size={13} className="inline align-[-2px]" /> Redirects to <span className="font-mono">{d.redirectTo}</span> (308)
              </span>
            )}
            {d.checked && <span className="text-muted">Checked {d.checked}</span>}
          </div>
        </div>
        <div className="flex gap-1.5">
          <Button
            tone="light"
            busy={act.busy}
            aria-label="Check again"
            onClick={async () => {
              if (await act.run(() => sendJson(`/api/apps/${name}/domains/check?all=1`, "POST"))) router.refresh();
            }}
          >
            <RefreshCw size={14} />
          </Button>
          <Button tone="light" onClick={() => setEditing((v) => !v)}>
            Edit
          </Button>
          <Button
            tone="light"
            aria-label={`Remove ${d.hostname}`}
            busy={act.busy}
            onClick={async () => {
              if (!window.confirm(`Remove ${d.hostname}? It stops serving this service right away.`)) return;
              if (await act.run(() => sendJson(url, "DELETE"))) router.refresh();
            }}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      </div>

      {d.status !== "valid" && (
        <div className="space-y-3 rounded-xl bg-frame p-3.5">
          {d.message && <p className={`text-[13px] ${d.status === "misconfigured" ? "text-bad" : "text-muted"}`}>{d.message}</p>}
          <Records records={d.records} serverIp={serverIp} isApex={!!parts?.isApex} />
          <p className="text-[12px] text-muted">Bastion keeps checking and sets up HTTPS on its own as soon as the record is right.</p>
        </div>
      )}
      {d.status === "valid" && !working && d.message && <p className="text-[12.5px] text-muted">{d.message}</p>}

      {editing && (
        <div className="space-y-3 rounded-xl border border-line p-3.5">
          <div className="space-y-2 text-[13.5px]">
            <label className="flex items-center gap-2">
              <input type="radio" checked={redirect === ""} onChange={() => setRedirect("")} className="accent-[#111]" />
              Serve this service
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <input
                type="radio"
                checked={redirect !== ""}
                disabled={primary || targets.length === 0}
                onChange={() => setRedirect(targets[0] ?? "")}
                className="accent-[#111]"
              />
              Redirect (308) to
              <select
                value={redirect}
                disabled={primary || redirect === ""}
                onChange={(e) => setRedirect(e.target.value)}
                className={`${inputClass} w-auto py-1.5`}
              >
                {redirect === "" && <option value="">choose a domain</option>}
                {targets.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            {primary && <p className="text-[12px] text-muted">The primary domain always serves the service.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button busy={act.busy} onClick={() => patch({ redirectTo: redirect || null })}>
              Save
            </Button>
            {!primary && !d.redirectTo && (
              <Button tone="light" busy={act.busy} disabled={!d.verified} onClick={() => patch({ primary: true })}>
                Make primary
              </Button>
            )}
            <Button tone="light" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
          {!d.verified && !primary && <p className="text-[12px] text-muted">It can be made primary once its DNS points here.</p>}
        </div>
      )}
      <FormError message={act.error} />
    </li>
  );
}

/** Domains for one service, Vercel-style: add, see the DNS record to set, and watch it go live. */
export function DomainsCard({
  name,
  builtIn,
  primary,
  domains,
  serverIp,
  routing,
  live,
}: {
  name: string;
  builtIn: string | null;
  primary: string | null;
  domains: DomainView[];
  serverIp: string | null;
  routing: boolean;
  live: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [withWww, setWithWww] = useState(true);
  const add = useFormAction();
  const builtInAct = useFormAction();

  const parsed = Hostname.safeParse(value);
  const apex = parsed.success ? domainParts(parsed.data)?.isApex : false;
  const wwwExists = parsed.success && domains.some((d) => d.hostname === `www.${parsed.data}`);
  const pending = domains.some((d) => d.status !== "valid" || (routing && live && !d.https));
  // Redirects can only land on a domain that serves the service itself.
  const serving = [...(builtIn ? [builtIn] : []), ...domains.filter((d) => !d.redirectTo).map((d) => d.hostname)];

  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    const id = setInterval(async () => {
      if (document.hidden) return;
      if (Date.now() - started > POLL_FOR_MS) return clearInterval(id);
      const r = await sendJson(`/api/apps/${name}/domains/check`, "POST");
      if (r.ok) router.refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [pending, name, router]);

  return (
    <div className="space-y-4">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!parsed.success) return add.setError(parsed.error.issues[0]?.message ?? "Enter a domain");
          const data = await add.run(() =>
            sendJson(`/api/apps/${name}/domains`, "POST", { hostname: parsed.data, withWww: apex && withWww && !wwwExists }),
          );
          if (data) {
            setValue("");
            router.refresh();
          }
        }}
        className="space-y-2"
      >
        <div className="flex flex-wrap gap-2">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="shop.com or app.shop.com"
            aria-label="Domain"
            autoCapitalize="none"
            spellCheck={false}
            className={`${inputClass} min-w-0 flex-1`}
          />
          <Button type="submit" busy={add.busy}>
            {add.busy ? "Checking…" : "Add"}
          </Button>
        </div>
        {apex && parsed.success && !wwwExists && (
          <label className="flex items-start gap-2 text-[13px] text-muted">
            <input type="checkbox" checked={withWww} onChange={(e) => setWithWww(e.target.checked)} className="mt-0.5 accent-[#111]" />
            <span>
              Also add <span className="font-mono text-ink">www.{parsed.data}</span> and redirect it to{" "}
              <span className="font-mono text-ink">{parsed.data}</span> (recommended)
            </span>
          </label>
        )}
        <FormError message={add.error} />
      </form>

      {!routing && (
        <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] text-warn">
          Routing isn't set up on this server yet (run deploy/setup-proxy.sh once), so domains can be added and checked but not served.
        </p>
      )}

      <ul className="divide-y divide-line">
        {builtIn && (
          <li className="flex flex-wrap items-center gap-3 py-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {routing && live ? (
                  <a href={`https://${builtIn}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
                    {builtIn} <ArrowUpRight size={14} />
                  </a>
                ) : (
                  <span className="font-medium">{builtIn}</span>
                )}
                <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">Built-in</span>
                {primary === builtIn && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] text-white">Primary</span>}
              </div>
              <p className="text-[12.5px] text-muted">Always works. Nothing to set up.</p>
            </div>
            {primary !== builtIn && (
              <Button
                tone="light"
                busy={builtInAct.busy}
                onClick={async () => {
                  if (await builtInAct.run(() => sendJson(`/api/apps/${name}/domains/${encodeURIComponent(builtIn)}`, "PATCH", { primary: true }))) {
                    router.refresh();
                  }
                }}
              >
                Make primary
              </Button>
            )}
            <FormError message={builtInAct.error} />
          </li>
        )}
        {domains.map((d) => (
          <DomainRow
            key={d.hostname}
            name={name}
            d={d}
            primary={primary === d.hostname}
            targets={serving.filter((h) => h !== d.hostname)}
            serverIp={serverIp}
            routing={routing}
            live={live}
          />
        ))}
      </ul>
      {domains.length === 0 && (
        <p className="text-[13px] text-muted">Add your own domain and Bastion shows the exact DNS record to set, then sets up HTTPS by itself.</p>
      )}
    </div>
  );
}
