"use client";

import { ExternalLink, Play, RotateCw, Search, Square, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CopyRow } from "@/components/databases/DatabaseForms";
import { LogsBox } from "@/components/engine/EngineDatabaseForms";
import { ServerPicker } from "@/components/engine/ServerForms";
import { Button, Field, FormError, formValues, inputClass, sendJson, StepUpFields, useFormAction } from "@/components/forms";

type Entry = { id: string; name: string; slogan: string; category: string; tags: string[]; logo: string | null; docs: string | null; outdated: boolean };

const api = (uuid: string) => `/api/engine/services/${encodeURIComponent(uuid)}`;

export function AppLogo({ logo, name, size = 40 }: { logo: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-white"
      style={{ width: size, height: size }}
    >
      {logo && !broken ? (
        // biome-ignore lint/performance/noImgElement: served by the panel, not optimisable by next/image
        <img
          src={`/api/engine/catalogue/logo/${encodeURIComponent(logo)}`}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          style={{ width: size * 0.7, height: size * 0.7, objectFit: "contain" }}
        />
      ) : (
        <span className="text-[13px] font-semibold text-muted">{name.slice(0, 2)}</span>
      )}
    </span>
  );
}

const CATEGORY_LABELS: Record<string, string> = {
  ai: "AI",
  cms: "CMS",
  devtools: "Dev tools",
  rss: "RSS",
  lms: "Learning",
  vpn: "VPN",
  ci: "CI",
  mcp: "MCP",
  api: "API",
};
const categoryLabel = (c: string) => CATEGORY_LABELS[c] ?? c[0].toUpperCase() + c.slice(1);

export function CatalogueBrowser({
  entries,
  appsDomain,
  servers = [],
}: {
  entries: Entry[];
  appsDomain: string | null;
  servers?: { uuid: string; label: string }[];
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [picked, setPicked] = useState<Entry | null>(null);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries) counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
    return [...counts].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [entries]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (!category || e.category === category) &&
        (!q || e.name.toLowerCase().includes(q) || e.slogan.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q))),
    );
  }, [entries, query, category]);

  return (
    <div className="space-y-4">
      {picked && <InstallForm entry={picked} appsDomain={appsDomain} servers={servers} onCancel={() => setPicked(null)} />}
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${entries.length} apps: WordPress, n8n, Plausible, Gitea…`}
          className={`${inputClass} pl-9`}
          autoFocus
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[null, ...categories].map((c) => (
          <button
            key={c ?? "all"}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded-full border px-3 py-1 text-[12.5px] transition ${
              category === c ? "border-ink bg-ink text-white" : "border-line hover:bg-frame"
            }`}
          >
            {c ? categoryLabel(c) : "All"}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-[13.5px] text-muted">Nothing matches. Try another word.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => {
                setPicked(e);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="flex items-start gap-3 rounded-2xl border border-line bg-card p-4 text-left transition hover:ring-2 hover:ring-line"
            >
              <AppLogo logo={e.logo} name={e.name} />
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[14.5px] font-medium">{e.name}</span>
                  {e.outdated && <span className="rounded-full bg-frame px-2 py-0.5 text-[11px] text-muted">Older</span>}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-[12.5px] text-muted">{e.slogan}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function InstallForm({
  entry,
  appsDomain,
  servers,
  onCancel,
}: {
  entry: Entry;
  appsDomain: string | null;
  servers: { uuid: string; label: string }[];
  onCancel: () => void;
}) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [name, setName] = useState(entry.id.replace(/[^a-z0-9-]/g, "").slice(0, 40));

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const server = formValues(event.currentTarget).server || null;
    const data = await run(() => sendJson<{ uuid: string; warning?: string }>("/api/engine/services", "POST", { template: entry.id, name, server }));
    if (data) router.push(`/services/svc/${data.uuid}${data.warning ? `?warning=${encodeURIComponent(data.warning)}` : ""}`);
  }

  return (
    <form key={entry.id} onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-ink/20 bg-card p-5">
      <div className="flex items-start gap-3">
        <AppLogo logo={entry.logo} name={entry.name} size={48} />
        <div className="min-w-0">
          <h2 className="text-[17px] font-medium tracking-tight">Install {entry.name}</h2>
          <p className="text-[13px] text-muted">{entry.slogan}</p>
          {entry.docs && (
            <a href={entry.docs} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-[12.5px] hover:underline">
              Documentation <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>
      <Field label="Name" hint={appsDomain ? `Opens at https://${name || "name"}.${appsDomain}` : "Lowercase letters, numbers and dashes."}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value.toLowerCase())}
          required
          pattern="[a-z][a-z0-9-]{0,38}[a-z0-9]"
          className={inputClass}
        />
      </Field>
      <ServerPicker servers={servers} />
      <p className="text-[12.5px] text-muted">
        Passwords and secret keys it needs are generated for you; you&apos;ll find them on its page. The first start
        downloads the app, which can take a few minutes.
      </p>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>
          {busy ? "Installing…" : "Install"}
        </Button>
        <Button type="button" tone="light" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function CatalogueAppActions({ uuid, running }: { uuid: string; running: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [which, setWhich] = useState<string | null>(null);

  async function act(action: "start" | "stop" | "restart") {
    setWhich(action);
    const ok = await run(() => sendJson(`${api(uuid)}/action`, "POST", { action }));
    setWhich(null);
    if (ok) setTimeout(() => router.refresh(), 2500);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {running ? (
          <>
            <Button tone="light" busy={busy && which === "restart"} onClick={() => act("restart")}>
              <RotateCw size={15} /> Restart
            </Button>
            <Button tone="light" busy={busy && which === "stop"} onClick={() => act("stop")}>
              <Square size={15} /> Stop
            </Button>
          </>
        ) : (
          <Button busy={busy && which === "start"} onClick={() => act("start")}>
            <Play size={15} /> Start
          </Button>
        )}
      </div>
      <FormError message={error} />
    </div>
  );
}

export function AddressRow({
  uuid,
  component,
  label,
  host,
  canEdit,
  serverIp,
}: {
  uuid: string;
  component: string;
  label: string;
  host: string | null;
  canEdit: boolean;
  serverIp: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await run(() => sendJson(`${api(uuid)}/addresses`, "PUT", { component, host: v.host }));
    if (ok) {
      setEditing(false);
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <div className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-muted">{label}</span>
        {canEdit && !editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-[13px] hover:underline">
            Change
          </button>
        )}
      </div>
      {host ? (
        <a href={`https://${host}`} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 font-mono text-[13.5px] hover:underline">
          https://{host} <ExternalLink size={13} />
        </a>
      ) : (
        <p className="text-[13.5px] text-muted">No public address.</p>
      )}
      {saved && <p className="text-[12.5px] text-muted">Saved. Restart the app to use the new address.</p>}
      {editing && (
        <form onSubmit={onSubmit} className="space-y-2">
          <input name="host" defaultValue={host ?? ""} required placeholder="app.example.com" className={`${inputClass} font-mono`} />
          {serverIp && (
            <p className="text-[12.5px] text-muted">
              For your own domain, add an A record pointing it to <span className="font-mono">{serverIp}</span>. The
              certificate is issued on the first visit.
            </p>
          )}
          <FormError message={error} />
          <div className="flex gap-2">
            <Button busy={busy}>Save</Button>
            <Button type="button" tone="light" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function CatalogueEnv({ uuid, keys, canEdit, totp }: { uuid: string; keys: string[]; canEdit: boolean; totp: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const reveal = useFormAction();
  const save = useFormAction();

  async function onReveal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await reveal.run(() => sendJson<{ vars: { key: string; value: string }[] }>(`${api(uuid)}/env/reveal`, "POST", formValues(event.currentTarget)));
    if (data) {
      setValues(Object.fromEntries(data.vars.map((v) => [v.key, v.value])));
      setAsking(false);
    }
  }

  async function onSave(event: React.FormEvent) {
    event.preventDefault();
    const vars = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => ({ key: l.slice(0, l.indexOf("=")).trim(), value: l.slice(l.indexOf("=") + 1).trim() }));
    if (vars.length === 0) return;
    const ok = await save.run(() => sendJson(`${api(uuid)}/env`, "PUT", { vars }));
    if (ok) {
      setText("");
      setSaved(true);
      setValues(null);
      router.refresh();
    }
  }

  async function remove(key: string) {
    const ok = await save.run(() => sendJson(`${api(uuid)}/env`, "DELETE", { key }));
    if (ok) router.refresh();
  }

  return (
    <div className="space-y-3">
      {values ? (
        <div className="space-y-3">
          {Object.entries(values).map(([k, v]) => (
            <CopyRow key={k} label={k} value={v || "(empty)"} />
          ))}
          <Button tone="light" onClick={() => setValues(null)}>
            Hide values
          </Button>
        </div>
      ) : keys.length === 0 ? (
        <p className="text-[13.5px] text-muted">This app has no settings variables.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {keys.map((k) => (
            <li key={k} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="truncate font-mono text-[13px]">{k}</span>
              <span className="flex items-center gap-3">
                <span className="font-mono text-[12px] text-muted">••••••</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => remove(k)}
                    disabled={save.busy}
                    className="text-muted transition hover:text-bad disabled:opacity-50"
                    aria-label={`Remove ${k}`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && !values && !asking && keys.length > 0 && (
        <Button tone="light" onClick={() => setAsking(true)}>
          Show values
        </Button>
      )}
      {asking && (
        <form onSubmit={onReveal} className="space-y-3">
          <StepUpFields totp={totp} />
          <FormError message={reveal.error} />
          <div className="flex gap-2">
            <Button busy={reveal.busy}>Show values</Button>
            <Button type="button" tone="light" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {canEdit && (
        <form onSubmit={onSave} className="space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            spellCheck={false}
            placeholder={"KEY=value  (one per line; an existing key gets the new value)"}
            className={`${inputClass} font-mono text-[12.5px]`}
          />
          <FormError message={save.error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button busy={save.busy} disabled={!text.trim()}>
              Save variables
            </Button>
            {saved && <span className="text-[13px] text-muted">Saved. Restart the app to apply the change.</span>}
          </div>
        </form>
      )}
    </div>
  );
}

export function ComponentLogs({ uuid, components }: { uuid: string; components: { uuid: string; label: string }[] }) {
  const [current, setCurrent] = useState(components[0]?.uuid ?? "");
  if (components.length === 0) return <p className="text-[13.5px] text-muted">Nothing running yet.</p>;
  return (
    <div className="space-y-2">
      {components.length > 1 && (
        <select value={current} onChange={(e) => setCurrent(e.target.value)} className={`${inputClass} max-w-xs`}>
          {components.map((c) => (
            <option key={c.uuid} value={c.uuid}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      <LogsBox key={current} url={`${api(uuid)}/logs?component=${encodeURIComponent(current)}`} />
    </div>
  );
}

export function DeleteCatalogueApp({ uuid, name, totp }: { uuid: string; name: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await run(() =>
      sendJson(api(uuid), "DELETE", { confirmName: v.confirmName, keepData: v.keepData === "on", confirmPassword: v.confirmPassword, code: v.code }),
    );
    if (ok) {
      router.push("/services");
      router.refresh();
    }
  }

  if (!open)
    return (
      <Button tone="danger" onClick={() => setOpen(true)}>
        Delete app
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" name="keepData" /> Keep its data volumes on the server
      </label>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" tone="danger" busy={busy}>
          Delete for good
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
