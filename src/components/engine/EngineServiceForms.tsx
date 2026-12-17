"use client";

import { Hammer, Play, RotateCw, Rocket, Square, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Field, FormError, formValues, inputClass, sendJson, StepUpFields, useFormAction } from "@/components/forms";

const base = (uuid: string) => `/api/engine/apps/${encodeURIComponent(uuid)}`;

export function EngineActions({
  uuid,
  running,
  canDeploy,
  canOperate,
  activeDeployment,
}: {
  uuid: string;
  running: boolean;
  canDeploy: boolean;
  canOperate: boolean;
  activeDeployment: string | null;
}) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [which, setWhich] = useState<string | null>(null);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setWhich(action);
    const data = await run(() => sendJson<{ deployment: string | null }>(`${base(uuid)}/action`, "POST", { action, ...extra }));
    setWhich(null);
    if (!data) return;
    if (data.deployment) router.push(`/services/app/${uuid}?deployment=${data.deployment}`);
    else router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canDeploy && !activeDeployment && (
          <>
            <Button busy={busy && which === "deploy"} onClick={() => act("deploy")}>
              <Rocket size={15} /> Deploy
            </Button>
            <Button tone="light" busy={busy && which === "rebuild"} onClick={() => act("rebuild")} title="Builds from scratch, ignoring the cache">
              <Hammer size={15} /> Clean rebuild
            </Button>
          </>
        )}
        {canDeploy && activeDeployment && (
          <Button tone="light" busy={busy && which === "cancel"} onClick={() => act("cancel", { deployment: activeDeployment })}>
            <X size={15} /> Cancel deploy
          </Button>
        )}
        {canOperate && running && (
          <>
            <Button tone="light" busy={busy && which === "restart"} onClick={() => act("restart")}>
              <RotateCw size={15} /> Restart
            </Button>
            <Button tone="light" busy={busy && which === "stop"} onClick={() => act("stop")}>
              <Square size={15} /> Stop
            </Button>
          </>
        )}
        {canOperate && !running && !activeDeployment && (
          <Button tone="light" busy={busy && which === "start"} onClick={() => act("start")}>
            <Play size={15} /> Start
          </Button>
        )}
      </div>
      <FormError message={error} />
    </div>
  );
}

type Line = { at: string; text: string; stream: "out" | "err"; command: boolean };

/** One deployment's build log. Polls while the deploy is queued or running. */
export function DeployLog({ deployment, initialStatus }: { deployment: string; initialStatus: string }) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const active = status === "queued" || status === "in_progress";

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/engine/deployments/${encodeURIComponent(deployment)}`, { cache: "no-store" });
      const data = (await res.json()) as { status?: string; lines?: Line[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load the log");
      setLines(data.lines ?? []);
      setError(null);
      if (data.status && data.status !== status) {
        setStatus(data.status);
        // The page's status badges and history come from the server; refresh them when it finishes.
        if (data.status !== "queued" && data.status !== "in_progress") router.refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the log");
    }
  }, [deployment, status, router]);

  useEffect(() => {
    void load();
    if (!active) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [load, active]);

  useEffect(() => {
    if (active && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, active]);

  return (
    <div className="space-y-2">
      {error && <FormError message={error} />}
      <div ref={box} className="max-h-[460px] overflow-auto rounded-xl bg-ink p-3 font-mono text-[12px] leading-5 text-white/85">
        {lines === null ? (
          <p className="text-white/50">Loading…</p>
        ) : lines.length === 0 ? (
          <p className="text-white/50">{active ? "Waiting for the build to start…" : "No output."}</p>
        ) : (
          lines.map((l, i) => (
            <div key={i} className={`whitespace-pre-wrap break-all ${l.stream === "err" ? "text-[#ffb4a8]" : ""} ${l.command ? "text-white/45" : ""}`}>
              {l.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function RuntimeLogs({ uuid }: { uuid: string }) {
  const [logs, setLogs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(`${base(uuid)}/logs?lines=300`, { cache: "no-store" });
      const data = (await res.json()) as { logs?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load the logs");
      setLogs(data.logs ?? "");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the logs");
    }
    setBusy(false);
  }, [uuid]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button tone="light" busy={busy} onClick={load}>
          <RotateCw size={14} /> Refresh
        </Button>
      </div>
      {error && <FormError message={error} />}
      <pre className="max-h-[380px] overflow-auto rounded-xl bg-ink p-3 font-mono text-[12px] leading-5 whitespace-pre-wrap break-all text-white/85">
        {logs === null ? "Loading…" : logs.trim() || "Nothing logged yet."}
      </pre>
    </div>
  );
}

export function EnvCard({ uuid, keys, canEdit }: { uuid: string; keys: string[]; canEdit: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [text, setText] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function onSave(event: React.FormEvent) {
    event.preventDefault();
    const vars = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => {
        const eq = l.indexOf("=");
        let value = l.slice(eq + 1).trim();
        if (value.length >= 2 && /^(["']).*\1$/.test(value)) value = value.slice(1, -1);
        return { key: l.slice(0, eq).trim().replace(/^export\s+/, ""), value };
      });
    if (vars.length === 0) return;
    const ok = await run(() => sendJson(`${base(uuid)}/env`, "PUT", { vars }));
    if (ok) {
      setText("");
      setSaved(true);
      router.refresh();
    }
  }

  async function remove(key: string) {
    setRemoving(key);
    const ok = await run(() => sendJson(`${base(uuid)}/env`, "DELETE", { key }));
    setRemoving(null);
    if (ok) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      {keys.length === 0 ? (
        <p className="text-[13.5px] text-muted">No variables yet.</p>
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
                    disabled={busy}
                    className="text-muted transition hover:text-bad disabled:opacity-50"
                    aria-label={`Remove ${k}`}
                  >
                    {removing === k ? "…" : <Trash2 size={14} />}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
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
          <FormError message={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button busy={busy && !removing} disabled={!text.trim()}>
              Save variables
            </Button>
            {saved && <span className="text-[13px] text-muted">Saved. Deploy to apply the change.</span>}
          </div>
        </form>
      )}
    </div>
  );
}

export type DnsHint = { type: "A" | "CNAME"; name: string; value: string };

export function DomainsEditor({
  uuid,
  hosts,
  builtIn,
  hints,
  canEdit,
}: {
  uuid: string;
  hosts: string[];
  builtIn: string | null;
  hints: Record<string, DnsHint[]>;
  canEdit: boolean;
}) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [changed, setChanged] = useState(false);

  async function save(next: string[]) {
    const ok = await run(() => sendJson(`${base(uuid)}/domains`, "PUT", { hosts: next }));
    if (ok) {
      setChanged(true);
      router.refresh();
    }
  }

  async function onAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = formValues(form).host ?? "";
    const host = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").replace(/\.$/, "");
    if (!host) return;
    if (hosts.includes(host)) return;
    await save([...hosts, host]);
    form.reset();
  }

  return (
    <div className="space-y-3">
      {hosts.length === 0 ? (
        <p className="text-[13.5px] text-muted">No address. The service runs but nothing outside the server can reach it.</p>
      ) : (
        <ul className="space-y-2">
          {hosts.map((h) => (
            <li key={h} className="rounded-xl border border-line px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <a href={`https://${h}`} target="_blank" rel="noreferrer" className="truncate font-mono text-[13px] hover:underline">
                  https://{h}
                </a>
                <span className="flex items-center gap-3">
                  {h === builtIn && <span className="text-[12px] text-muted">Built-in</span>}
                  {canEdit && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => save(hosts.filter((x) => x !== h))}
                      className="text-muted transition hover:text-bad disabled:opacity-50"
                      aria-label={`Remove ${h}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </span>
              </div>
              {hints[h] && hints[h].length > 0 && (
                <div className="mt-2 rounded-lg bg-frame px-3 py-2 text-[12.5px]">
                  <p className="text-muted">At your DNS provider, add:</p>
                  {hints[h].map((r) => (
                    <p key={`${r.type}${r.name}`} className="font-mono">
                      {r.type} {r.name} → {r.value}
                    </p>
                  ))}
                  <p className="mt-1 text-muted">HTTPS turns on by itself once it points here. If you use Cloudflare, set it to DNS only (grey cloud).</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={onAdd} className="flex flex-wrap gap-2">
          <input name="host" placeholder="shop.example.com" className={`${inputClass} max-w-sm`} />
          <Button busy={busy}>Add domain</Button>
        </form>
      )}
      <FormError message={error} />
      {changed && <p className="text-[13px] text-warn">Saved. Deploy the service so the new addresses take effect.</p>}
    </div>
  );
}

export type SettingsValues = {
  branch: string;
  buildPack: string;
  port: string;
  baseDirectory: string;
  publishDirectory: string;
  installCommand: string;
  buildCommand: string;
  startCommand: string;
  healthCheckPath: string;
};

export function EngineSettings({ uuid, values, isGit }: { uuid: string; values: SettingsValues; isGit: boolean }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const changed: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) if (val !== values[k as keyof SettingsValues]) changed[k] = val;
    if (Object.keys(changed).length === 0) return;
    const ok = await run(() => sendJson(base(uuid), "PATCH", changed));
    if (ok) {
      setSaved(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {isGit && (
          <>
            <Field label="Branch">
              <input name="branch" defaultValue={values.branch} className={inputClass} />
            </Field>
            <Field label="How to build it">
              <select name="buildPack" defaultValue={values.buildPack} className={inputClass}>
                <option value="nixpacks">Auto-detect (Nixpacks)</option>
                <option value="railpack">Auto-detect (Railpack)</option>
                <option value="dockerfile">Dockerfile</option>
                <option value="static">Static site</option>
                <option value="dockercompose">Docker Compose</option>
              </select>
            </Field>
          </>
        )}
        <Field label="Port your app listens on">
          <input name="port" defaultValue={values.port} className={inputClass} />
        </Field>
        <Field label="Health check path" hint="e.g. /health. Checked from inside the container, so the image needs curl or wget. Empty turns it off.">
          <input name="healthCheckPath" defaultValue={values.healthCheckPath} placeholder="/health" className={inputClass} />
        </Field>
        {isGit && (
          <>
            <Field label="App folder">
              <input name="baseDirectory" defaultValue={values.baseDirectory} placeholder="/" className={inputClass} />
            </Field>
            <Field label="Output folder (static sites)">
              <input name="publishDirectory" defaultValue={values.publishDirectory} placeholder="/dist" className={inputClass} />
            </Field>
            <Field label="Install command" hint="Empty uses the detected one.">
              <input name="installCommand" defaultValue={values.installCommand} placeholder="npm ci" className={inputClass} />
            </Field>
            <Field label="Build command">
              <input name="buildCommand" defaultValue={values.buildCommand} placeholder="npm run build" className={inputClass} />
            </Field>
            <Field label="Start command">
              <input name="startCommand" defaultValue={values.startCommand} placeholder="npm start" className={inputClass} />
            </Field>
          </>
        )}
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button busy={busy}>Save settings</Button>
        {saved && <span className="text-[13px] text-muted">Saved. Deploy to use the new settings.</span>}
      </div>
    </form>
  );
}

export function DeleteEngineService({ uuid, name, totp }: { uuid: string; name: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await run(() => sendJson(base(uuid), "DELETE", { confirmName: v.confirmName, confirmPassword: v.confirmPassword, code: v.code }));
    if (ok) {
      router.push("/services");
      router.refresh();
    }
  }

  if (!open)
    return (
      <Button tone="light" onClick={() => setOpen(true)}>
        <Trash2 size={15} /> Delete service
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <p className="text-[13.5px]">
        This stops <b>{name}</b> and removes its containers, volumes and settings. It can't be undone.
      </p>
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button tone="danger" busy={busy}>
          Delete forever
        </Button>
        <Button tone="light" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function DeploymentLink({ uuid, deployment, children }: { uuid: string; deployment: string; children: React.ReactNode }) {
  return (
    <Link href={`/services/app/${uuid}?deployment=${deployment}`} scroll={false} className="block">
      {children}
    </Link>
  );
}
