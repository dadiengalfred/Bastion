"use client";

import { ArrowUpRight, Play, RotateCw, Square, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Button,
  Field,
  FormError,
  formValues,
  inputClass,
  sendJson,
  StepUpFields,
  useFormAction,
} from "@/components/forms";

export type EngineOption = {
  id: string;
  label: string;
  blurb: string;
  versions: string[];
  defaultMemoryMb: number;
  minMemoryMb: number;
};

export function CreateDatabaseForm({ engines }: { engines: EngineOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [engine, setEngine] = useState(engines[0]?.id ?? "postgres");
  const { busy, error, run } = useFormAction();
  const spec = engines.find((e) => e.id === engine) ?? engines[0];

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson<{ name: string }>("/api/databases", "POST", {
        name: v.name,
        engine,
        version: v.version,
        memoryMb: Number(v.memoryMb),
      }),
    );
    if (data) router.push(`/databases/${data.name}`);
  }

  if (!open) return <Button onClick={() => setOpen(true)}>New database</Button>;
  return (
    <form onSubmit={onSubmit} className="w-full space-y-4 rounded-2xl border border-line bg-card p-5">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {engines.map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => setEngine(e.id)}
            className={`rounded-xl border p-3 text-left transition ${
              engine === e.id ? "border-ink bg-frame" : "border-line hover:bg-frame"
            }`}
          >
            <span className="block text-[14px] font-medium">{e.label}</span>
            <span className="mt-0.5 block text-[12px] text-muted">{e.blurb}</span>
          </button>
        ))}
      </div>
      {spec && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" hint="Lowercase letters, numbers and dashes.">
            <input name="name" required pattern="[a-z][a-z0-9-]{1,30}[a-z0-9]" placeholder="shop-db" className={inputClass} />
          </Field>
          <Field label="Version">
            <select key={spec.id} name="version" defaultValue={spec.versions[0]} className={inputClass}>
              {spec.versions.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <Field label="Memory limit (MB)" hint="The database can never use more than this.">
            <input
              key={spec.id}
              name="memoryMb"
              type="number"
              min={spec.minMemoryMb}
              max={4096}
              step={64}
              defaultValue={spec.defaultMemoryMb}
              className={inputClass}
            />
          </Field>
        </div>
      )}
      <p className="text-[12.5px] text-muted">
        Runs in its own container with a generated password. Its port is open only on this server (127.0.0.1), never to
        the internet; apps deployed here reach it on a private network.
      </p>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>
          {busy ? "Creating…" : "Create database"}
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function DatabaseActions({ name, running }: { name: string; running: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "start" | "stop" | "restart") {
    if (action !== "start" && !window.confirm(`${action === "stop" ? "Stop" : "Restart"} ${name}? Apps using it will lose their connection.`))
      return;
    setBusy(action);
    setError(null);
    const r = await sendJson(`/api/databases/${name}/action`, "POST", { action });
    setBusy(null);
    if (!r.ok) setError(r.error);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {running ? (
        <>
          <Button tone="light" busy={busy === "restart"} onClick={() => act("restart")}>
            <RotateCw size={14} /> Restart
          </Button>
          <Button tone="light" busy={busy === "stop"} onClick={() => act("stop")}>
            <Square size={14} /> Stop
          </Button>
        </>
      ) : (
        <Button busy={busy === "start"} onClick={() => act("start")}>
          <Play size={14} /> Start
        </Button>
      )}
      {error && <span className="text-[13px] text-bad">{error}</span>}
    </div>
  );
}

type Conn = { internalUrl: string; tunnelUrl: string; cli: string; password: string | null };

export function CopyRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-1 text-[12.5px] text-muted">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-frame px-3 py-2 font-mono text-[12.5px]" title={value}>
          {value}
        </code>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="shrink-0 rounded-full border border-line px-3 py-1.5 text-[12.5px] hover:bg-frame"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {hint && <p className="mt-1 text-[12px] text-muted">{hint}</p>}
    </div>
  );
}

export function ConnectionCard({
  name,
  masked,
  canReveal,
  totp,
  tunnel,
}: {
  name: string;
  masked: Conn;
  canReveal: boolean;
  totp: boolean;
  tunnel: string;
}) {
  const [conn, setConn] = useState<Conn>(masked);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useFormAction();

  async function reveal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = await run(() => sendJson<Conn>(`/api/databases/${name}/credentials`, "POST", formValues(event.currentTarget)));
    if (data) {
      setConn(data);
      setAsking(false);
    }
  }

  return (
    <div className="space-y-4">
      <CopyRow
        label="From apps deployed on this server"
        value={conn.internalUrl}
        hint="Use this as DATABASE_URL in your app's environment."
      />
      <CopyRow label="From your computer, through an SSH tunnel" value={conn.tunnelUrl} />
      <CopyRow label="1. Open the tunnel (keep it running)" value={tunnel} />
      <CopyRow label="2. Connect with the CLI" value={conn.cli} />
      {conn.password && <CopyRow label="Password" value={conn.password} />}
      {canReveal && !conn.password && !asking && (
        <Button tone="light" onClick={() => setAsking(true)}>
          Show password
        </Button>
      )}
      {asking && (
        <form onSubmit={reveal} className="space-y-3">
          <StepUpFields totp={totp} />
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" busy={busy}>
              Show password
            </Button>
            <Button type="button" tone="light" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

type QueryResult = { ok: boolean; output: string; ms: number; timedOut: boolean };

export function QueryConsole({
  name,
  language,
  example,
  base,
}: {
  name: string;
  language: string;
  example: string;
  /** API path of the database; the older databases live under /api/databases/<name>. */
  base?: string;
}) {
  const api = base ?? `/api/databases/${name}`;
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<{ input: string; result: QueryResult }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runInput() {
    if (!input.trim() || busy) return;
    setBusy(true);
    setError(null);
    const r = await sendJson<QueryResult>(`${api}/query`, "POST", { input });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setHistory((h) => [{ input, result: r.data }, ...h].slice(0, 20));
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-line bg-[#141414]">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void runInput();
            }
          }}
          placeholder={example}
          spellCheck={false}
          rows={4}
          className="block w-full resize-y bg-transparent p-3.5 font-mono text-[13px] text-white outline-none placeholder:text-white/35"
        />
        <div className="flex items-center justify-between border-t border-white/10 px-3 py-2">
          <span className="text-[12px] text-white/50">{language} · Ctrl/⌘ + Enter to run</span>
          <button
            type="button"
            onClick={runInput}
            disabled={busy || !input.trim()}
            className="rounded-full bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-ink disabled:opacity-50"
          >
            {busy ? "Running…" : "Run"}
          </button>
        </div>
      </div>
      <FormError message={error} />
      {history.map((h, i) => (
        <div key={`${history.length - i}`} className="overflow-hidden rounded-xl border border-line">
          <div className="flex items-center justify-between bg-frame px-3 py-1.5 text-[12px] text-muted">
            <code className="truncate font-mono">{h.input.split("\n")[0]}</code>
            <span className={h.result.ok ? "text-good" : "text-bad"}>
              {h.result.timedOut ? "timed out" : h.result.ok ? "ok" : "error"} · {h.result.ms} ms
            </span>
          </div>
          <pre className="max-h-96 overflow-auto p-3 font-mono text-[12.5px] whitespace-pre">{h.result.output || "(no output)"}</pre>
        </div>
      ))}
    </div>
  );
}

export function DeleteDatabase({ name, totp }: { name: string; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson(`/api/databases/${name}`, "DELETE", {
        confirmName: v.confirmName,
        keepData: v.keepData === "on",
        confirmPassword: v.confirmPassword,
        code: v.code,
      }),
    );
    if (data) router.push("/databases");
  }

  if (!open)
    return (
      <Button tone="danger" onClick={() => setOpen(true)}>
        Delete database
      </Button>
    );
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label={`Type ${name} to confirm`}>
        <input name="confirmName" required autoComplete="off" className={inputClass} />
      </Field>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" name="keepData" /> Keep the data volume (you can recreate the database later)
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

/**
 * Opens the database's web studio in a new tab. The tab is opened straight away (before the
 * studio has started) so pop-up blockers allow it, then pointed at the studio once it answers.
 */
export function StudioButton({
  name,
  label,
  running,
  disabled,
  base,
}: {
  name: string;
  label: string;
  running: boolean;
  disabled: boolean;
  base?: string;
}) {
  const api = base ?? `/api/databases/${name}`;
  const router = useRouter();
  const [busy, setBusy] = useState<"open" | "close" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setBusy("open");
    setError(null);
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.document.title = `Starting ${label}…`;
    const r = await sendJson<{ url: string }>(`${api}/studio`, "POST", { action: "open" });
    setBusy(null);
    if (!r.ok) {
      tab?.close();
      setError(r.error);
      return;
    }
    if (tab) tab.location.href = r.data.url;
    else window.location.href = r.data.url;
    router.refresh();
  }

  async function close() {
    setBusy("close");
    const r = await sendJson(`${api}/studio`, "POST", { action: "close" });
    setBusy(null);
    if (!r.ok) setError(r.error);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button busy={busy === "open"} onClick={open} disabled={disabled}>
        {busy === "open" ? `Starting ${label}…` : `Open ${label}`} <ArrowUpRight size={14} />
      </Button>
      {running && (
        <Button tone="light" busy={busy === "close"} onClick={close}>
          <X size={14} /> Close studio
        </Button>
      )}
      {error && <span className="text-[13px] text-bad">{error}</span>}
    </div>
  );
}
