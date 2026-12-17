"use client";

import { Database, Mail, Plus, RefreshCw, Rocket, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, FormError, formValues, inputClass, sendJson, StepUpFields, useFormAction } from "@/components/forms";
import type { Engine } from "@/lib/engines";
import { databaseKeys } from "@/lib/envtemplate";
import { mailKeys, wantsMail } from "@/lib/mailcore";

export type DbOption = { name: string; label: string; engine: Engine };

const NEW_DATABASES: { engine: Engine; label: string }[] = [
  { engine: "postgres", label: "PostgreSQL" },
  { engine: "mysql", label: "MySQL" },
];

const toText = (entries: [string, string][]) =>
  entries.map(([k, v]) => (/[\s#"']/.test(v) ? `${k}="${v.replace(/"/g, '\\"')}"` : `${k}=${v}`)).join("\n");

/** Keys in pasted text with nothing after the `=`: worth pointing out, not worth blocking. */
function emptyKeys(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split("="))
    .filter(([, ...rest]) => rest.join("=").replace(/^["']|["']$/g, "").trim() === "")
    .map(([k]) => (k ?? "").trim())
    .filter(Boolean);
}

/** Shows which variables picking a database will set, before anything is saved. */
function DatabasePicker({
  framework,
  databases,
  value,
  onChange,
  appName,
  allowNew,
}: {
  framework: string | null;
  databases: DbOption[];
  value: string;
  onChange: (v: string) => void;
  appName?: string;
  allowNew: boolean;
}) {
  const engine = value.startsWith("new:")
    ? (value.slice(4) as Engine)
    : databases.find((d) => d.name === value)?.engine;
  const keys = engine ? databaseKeys(framework, engine) : [];
  return (
    <div className="space-y-1.5">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} name="database">
        <option value="">No database</option>
        {allowNew &&
          NEW_DATABASES.map((n) => (
            <option key={n.engine} value={`new:${n.engine}`}>
              New {n.label} database{appName ? ` (${appName}-db)` : ""}
            </option>
          ))}
        {databases.length > 0 && (
          <optgroup label="Existing databases">
            {databases.map((d) => (
              <option key={d.name} value={d.name}>
                {d.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {keys.length > 0 && (
        <p className="text-[12.5px] text-muted">
          Sets <span className="font-mono">{keys.join(", ")}</span>. The password goes straight from the database to the app.
        </p>
      )}
    </div>
  );
}

export type Inspection = {
  framework: string | null;
  label: string;
  port: number;
  templateFile: string | null;
  entries: [string, string][];
};

/** Step two of creating a service: the variables it needs, before the first deploy. */
export function EnvStep({
  appName,
  inspection,
  databases,
  busy,
  error,
  onBack,
  onDeploy,
  mailReady = false,
}: {
  appName: string;
  inspection: Inspection | null;
  databases: DbOption[];
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onDeploy: (extra: { envText: string; database: string; framework: string | null; mail: boolean }) => void;
  /** The server has email set up, so the app can be connected to it right away. */
  mailReady?: boolean;
}) {
  const framework = inspection?.framework ?? null;
  const isLaravel = framework === "laravel";
  const [text, setText] = useState(() => toText(inspection?.entries ?? []));
  const [database, setDatabase] = useState(isLaravel ? "new:postgres" : "");
  const templateKeys = (inspection?.entries ?? []).map(([k]) => k);
  const [mail, setMail] = useState(mailReady && wantsMail(framework, templateKeys));
  const empty = emptyKeys(text);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[15px] font-medium">{inspection ? `Detected ${inspection.label}` : "Environment variables"}</p>
          <p className="text-[13px] text-muted">
            {inspection?.templateFile
              ? `Filled in from your repository's ${inspection.templateFile}, set up for production${isLaravel ? " (debug off, APP_URL set, a fresh APP_KEY made on deploy)" : framework === "codeigniter" ? " (CI_ENVIRONMENT=production, app_baseURL set)" : ""}. Change anything you need.`
              : "Add any keys your app needs, or paste a whole .env file. You can also skip this and add them later."}
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="flex items-center gap-1.5 text-[13px] font-medium">
          <Database size={14} /> Database
        </p>
        {isLaravel && !database && (
          <p className="rounded-xl bg-warn-soft px-3 py-2 text-[13px] text-warn">
            Laravel keeps sessions, cache and jobs in its database. Without one it uses SQLite inside the container, which is
            wiped on every deploy.
          </p>
        )}
        <DatabasePicker
          framework={framework}
          databases={databases}
          value={database}
          onChange={setDatabase}
          appName={appName}
          allowNew
        />
      </div>

      {mailReady && (
        <label className="flex items-start gap-3 rounded-xl border border-line px-3 py-2.5">
          <input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} className="mt-1 size-4 accent-[#111]" />
          <span>
            <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
              <Mail size={14} /> Send email through the server
            </span>
            <span className="block text-[12.5px] text-muted">
              Fills in <span className="font-mono">{mailKeys(framework, templateKeys).slice(0, 4).join(", ")}…</span> from
              the Email settings, so password resets and receipts work from the first deploy.
            </span>
          </span>
        </label>
      )}

      <Field label="Variables" hint="KEY=value, one per line. Pasting a whole .env file works. Values are encrypted on save.">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={Math.min(18, Math.max(6, text.split("\n").length + 1))}
          spellCheck={false}
          placeholder={"DATABASE_URL=postgresql://…\nSTRIPE_SECRET_KEY=…"}
          className={`${inputClass} font-mono text-[12.5px]`}
        />
      </Field>
      {empty.length > 0 && (
        <p className="text-[12.5px] text-muted">
          No value yet: <span className="font-mono">{empty.join(", ")}</span>. Fine if you don't have them now: add them under
          Environment variables later and redeploy.
        </p>
      )}

      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={() => onDeploy({ envText: text, database, framework, mail })}>
          <Rocket size={14} /> {busy ? "Starting…" : "Deploy"}
        </Button>
        <Button tone="light" disabled={busy} onClick={() => onDeploy({ envText: "", database: "", framework, mail: false })}>
          Skip and deploy without variables
        </Button>
        <Button tone="light" disabled={busy} onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  );
}

/** Asks once, right after a change, whether to ship it now. */
function RedeployDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-card p-6 shadow-xl">
        <div className="space-y-1">
          <p className="text-[17px] font-medium">Redeploy to apply the changes?</p>
          <p className="text-[13.5px] text-muted">
            The variables are saved. The running version keeps the old ones until {name} is redeployed.
          </p>
        </div>
        <FormError message={error} />
        <div className="flex gap-2">
          <Button
            busy={busy}
            onClick={async () => {
              const data = await run(() => sendJson(`/api/apps/${name}/deploy`, "POST", {}));
              if (data) {
                onClose();
                router.refresh();
              }
            }}
          >
            <RefreshCw size={14} /> {busy ? "Starting…" : "Redeploy now"}
          </Button>
          <Button tone="light" disabled={busy} onClick={onClose}>
            Later
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Stays on the page while what's running is older than the variables. */
export function RedeployBanner({ name }: { name: string }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-[14px] text-warn">
      <RefreshCw size={16} className="shrink-0" />
      <span className="flex-1">Environment variables changed since the last deploy. Redeploy to apply them.</span>
      {error && <span className="text-bad">{error}</span>}
      <Button
        busy={busy}
        onClick={async () => {
          if (await run(() => sendJson(`/api/apps/${name}/deploy`, "POST", {}))) router.refresh();
        }}
      >
        {busy ? "Starting…" : "Redeploy"}
      </Button>
    </div>
  );
}

export function EnvEditor({
  name,
  keys,
  totp,
  databases,
  framework,
  missing,
  canRedeploy,
  mail,
}: {
  name: string;
  keys: string[];
  totp: boolean;
  databases: DbOption[];
  framework: string | null;
  missing: { key: string; example: string }[];
  canRedeploy: boolean;
  /** The server's email: whether it's set up, whether this app uses it, and the keys it sets. */
  mail?: { ready: boolean; linked: boolean; suggested: boolean; keys: string[] };
}) {
  const router = useRouter();
  const [adding, setAdding] = useState("");
  const [full, setFull] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [database, setDatabase] = useState(databases[0]?.name ?? "");
  const [urlKey, setUrlKey] = useState("");
  const [prompt, setPrompt] = useState(false);
  const add = useFormAction();
  const reveal = useFormAction();
  const save = useFormAction();
  const remove = useFormAction();
  const link = useFormAction();
  const mailAction = useFormAction();

  const changed = () => {
    router.refresh();
    if (canRedeploy) setPrompt(true);
  };
  const engine = databases.find((d) => d.name === database)?.engine;
  const singleUrl = engine ? databaseKeys(framework, engine).length === 1 : false;

  return (
    <div className="space-y-5">
      {prompt && <RedeployDialog name={name} onClose={() => setPrompt(false)} />}

      {keys.length > 0 && full === null && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {keys.map((k) => (
              <span
                key={k}
                className={`inline-flex items-center gap-1 rounded-lg py-1 pr-1 pl-2.5 font-mono text-[12.5px] ${removing === k ? "bg-bad-soft text-bad" : "bg-frame"}`}
              >
                {removing === k ? `Remove ${k}?` : `${k}=••••`}
                <button
                  type="button"
                  aria-label={removing === k ? `Confirm removing ${k}` : `Remove ${k}`}
                  disabled={remove.busy}
                  onClick={async () => {
                    if (removing !== k) return setRemoving(k);
                    const data = await remove.run(() => sendJson(`/api/apps/${name}/env`, "DELETE", { key: k }));
                    setRemoving(null);
                    if (data) changed();
                  }}
                  className="rounded p-0.5 hover:bg-black/10"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
          <FormError message={remove.error} />
        </div>
      )}

      {full === null ? (
        <div className="space-y-2">
          <Field label="Add variables" hint="KEY=value, one per line; paste a whole .env file if you like. A key that already exists is replaced.">
            <textarea
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              rows={Math.min(14, Math.max(3, adding.split("\n").length + 1))}
              spellCheck={false}
              placeholder={"STRIPE_SECRET_KEY=sk_live_…\nMAIL_HOST=smtp.example.com"}
              className={`${inputClass} font-mono text-[12.5px]`}
            />
          </Field>
          {missing.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[12.5px] text-muted">Your repository's .env.example also lists these, not set yet:</p>
              <div className="flex flex-wrap gap-1.5">
                {missing.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setAdding((t) => `${t}${t && !t.endsWith("\n") ? "\n" : ""}${m.key}=${m.example}`)}
                    className="inline-flex items-center gap-1 rounded-lg border border-dashed border-line px-2 py-0.5 font-mono text-[12px] hover:bg-frame"
                  >
                    <Plus size={11} /> {m.key}
                  </button>
                ))}
              </div>
            </div>
          )}
          <FormError message={add.error} />
          <div className="flex flex-wrap gap-2">
            <Button
              busy={add.busy}
              disabled={!adding.trim()}
              onClick={async () => {
                const data = await add.run(() => sendJson(`/api/apps/${name}/env`, "POST", { text: adding }));
                if (data) {
                  setAdding("");
                  changed();
                }
              }}
            >
              Save variables
            </Button>
            {keys.length > 0 && !asking && (
              <Button tone="light" onClick={() => setAsking(true)}>
                Show and edit all values
              </Button>
            )}
          </div>
          {asking && (
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                const data = await reveal.run(() =>
                  sendJson<{ text: string }>(`/api/apps/${name}/env/reveal`, "POST", formValues(event.currentTarget)),
                );
                if (data) {
                  setFull(data.text);
                  setAsking(false);
                }
              }}
              className="space-y-3 rounded-xl border border-line p-4"
            >
              <StepUpFields totp={totp} />
              <FormError message={reveal.error} />
              <div className="flex gap-2">
                <Button type="submit" busy={reveal.busy}>
                  Show values
                </Button>
                <Button type="button" tone="light" onClick={() => setAsking(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <textarea
            value={full}
            onChange={(e) => setFull(e.target.value)}
            rows={Math.min(18, Math.max(6, full.split("\n").length + 1))}
            spellCheck={false}
            className={`${inputClass} font-mono text-[12.5px]`}
          />
          <FormError message={save.error} />
          <div className="flex gap-2">
            <Button
              busy={save.busy}
              onClick={async () => {
                const data = await save.run(() => sendJson(`/api/apps/${name}/env`, "PUT", { text: full }));
                if (data) {
                  setFull(null);
                  changed();
                }
              }}
            >
              Save all
            </Button>
            <Button tone="light" onClick={() => setFull(null)}>
              Hide values
            </Button>
          </div>
        </div>
      )}

      {databases.length > 0 && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const data = await link.run(() =>
              sendJson(`/api/apps/${name}/env/link`, "POST", { database, key: singleUrl ? urlKey : "" }),
            );
            if (data) changed();
          }}
          className="space-y-2 border-t border-line pt-4"
        >
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <Database size={14} /> Connect a database
          </p>
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-64 flex-1">
              <DatabasePicker
                framework={framework}
                databases={databases}
                value={database}
                onChange={setDatabase}
                allowNew={false}
              />
            </div>
            {singleUrl && engine && (
              <input
                value={urlKey}
                onChange={(e) => setUrlKey(e.target.value)}
                placeholder={databaseKeys(framework, engine)[0]}
                aria-label="Variable name"
                className={`${inputClass} w-56 font-mono`}
              />
            )}
            <Button type="submit" tone="light" busy={link.busy} disabled={!database}>
              Connect
            </Button>
          </div>
          <FormError message={link.error} />
        </form>
      )}

      {mail && (
        <div className="space-y-2 border-t border-line pt-4">
          <p className="flex items-center gap-1.5 text-[13px] font-medium">
            <Mail size={14} /> Email
          </p>
          {!mail.ready ? (
            <p className="text-[13px] text-muted">
              {mail.suggested ? "This app looks like it sends email. " : ""}Set up the server's email under{" "}
              <a href="/email" className="text-ink underline">
                Email
              </a>{" "}
              first, then connect it here in one click.
            </p>
          ) : mail.linked ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-[13px] text-muted">
                Sends through the server's email provider. These keys follow the Email settings when they change:{" "}
                <span className="font-mono text-[12px]">{mail.keys.join(", ")}</span>
              </p>
              <Button
                tone="light"
                busy={mailAction.busy}
                onClick={async () => {
                  if (await mailAction.run(() => sendJson(`/api/apps/${name}/env/mail`, "DELETE"))) changed();
                }}
              >
                Disconnect
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 text-[13px] text-muted">
                {mail.suggested ? "This app looks like it sends email. " : ""}Sets{" "}
                <span className="font-mono text-[12px]">{mail.keys.join(", ")}</span> from the server's email settings. The
                password never passes through your browser.
              </p>
              <Button
                tone="light"
                busy={mailAction.busy}
                onClick={async () => {
                  if (await mailAction.run(() => sendJson(`/api/apps/${name}/env/mail`, "POST"))) changed();
                }}
              >
                Connect email
              </Button>
            </div>
          )}
          <FormError message={mailAction.error} />
        </div>
      )}
    </div>
  );
}
