"use client";

import { Play, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button, Field, FormError, formValues, inputClass, sendJson, useFormAction } from "@/components/forms";
import { describeSchedule } from "@/lib/enginecore";

type Task = {
  uuid: string;
  name: string;
  command: string;
  schedule: string;
  container: string | null;
  timeout: number;
  enabled: boolean;
  last: { status: string; at: string | null } | null;
};
type Run = { status: string; at: string | null; seconds: number | null; output: string };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

function StatusPill({ status }: { status: string }) {
  const tone = status === "success" ? "bg-[#e8f5e9] text-good" : status === "failed" ? "bg-[#fbe9e7] text-bad" : "bg-frame text-muted";
  const label = status === "success" ? "Succeeded" : status === "failed" ? "Failed" : "Running";
  return <span className={`rounded-full px-2 py-0.5 text-[12px] ${tone}`}>{label}</span>;
}

export function TasksCard({
  kind,
  uuid,
  containers,
  canEdit,
}: {
  kind: "app" | "svc";
  uuid: string;
  containers: string[] | null;
  canEdit: boolean;
}) {
  const base = `/api/engine/tasks/${kind}/${encodeURIComponent(uuid)}`;
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const action = useFormAction();

  const load = useCallback(async () => {
    try {
      const res = await fetch(base, { cache: "no-store" });
      const data = (await res.json()) as { tasks?: Task[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load tasks");
      setTasks(data.tasks ?? []);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load tasks");
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  // After "Run now" the run is queued before it shows as running, so keep checking until it lands.
  const [waitUntil, setWaitUntil] = useState(0);
  const running = tasks?.some((t) => t.last?.status === "running");
  useEffect(() => {
    if (!running && waitUntil === 0) return;
    const t = setInterval(() => {
      if (waitUntil !== 0 && Date.now() > waitUntil) setWaitUntil(0);
      void load();
    }, 3000);
    return () => clearInterval(t);
  }, [running, waitUntil, load]);

  async function run(task: string) {
    const ok = await action.run(() => sendJson(`${base}/${task}/run`, "POST", {}));
    if (ok) {
      setOpen(task);
      setWaitUntil(Date.now() + 90_000);
    }
  }
  async function toggle(task: Task) {
    const ok = await action.run(() => sendJson(`${base}/${task.uuid}`, "PATCH", { enabled: !task.enabled }));
    if (ok) void load();
  }
  async function remove(task: string) {
    const ok = await action.run(() => sendJson(`${base}/${task}`, "DELETE", {}));
    if (ok) void load();
  }

  return (
    <div className="space-y-4">
      {loadError && <FormError message={loadError} />}
      {tasks && tasks.length === 0 && !adding && (
        <p className="text-[13.5px] text-muted">No scheduled tasks. Use them for cron jobs, cleanups, reports or queue workers that run on a timer.</p>
      )}
      {tasks && tasks.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {tasks.map((t) => (
            <li key={t.uuid} className="space-y-2 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
                <button type="button" onClick={() => setOpen(open === t.uuid ? null : t.uuid)} className="min-w-0 flex-1 text-left">
                  <span className="font-medium">{t.name}</span>
                  <span className="ml-2 text-muted">
                    {describeSchedule(t.schedule)}
                    {t.container ? ` · in ${t.container}` : ""}
                    {t.enabled ? "" : " · paused"}
                  </span>
                </button>
                {t.last && (
                  <span className="flex items-center gap-2 text-[12.5px] text-muted">
                    <StatusPill status={t.last.status} /> {when(t.last.at)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => run(t.uuid)}
                  disabled={action.busy}
                  className="inline-flex items-center gap-1 text-[13px] hover:underline disabled:opacity-50"
                >
                  <Play size={13} /> Run now
                </button>
                {canEdit && (
                  <>
                    <button type="button" onClick={() => toggle(t)} disabled={action.busy} className="text-[13px] hover:underline disabled:opacity-50">
                      {t.enabled ? "Pause" : "Resume"}
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(t.uuid)}
                      disabled={action.busy}
                      className="text-muted transition hover:text-bad disabled:opacity-50"
                      aria-label={`Delete ${t.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
              {open === t.uuid && (
                <TaskHistory key={`${t.last?.at ?? "never"}-${t.last?.status ?? ""}`} base={`${base}/${t.uuid}`} command={t.command} />
              )}
            </li>
          ))}
        </ul>
      )}
      <FormError message={action.error} />
      {canEdit &&
        (adding ? (
          <AddTask
            base={base}
            containers={containers}
            onDone={() => {
              setAdding(false);
              void load();
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <Button tone="light" onClick={() => setAdding(true)}>
            Add a task
          </Button>
        ))}
    </div>
  );
}

function TaskHistory({ base, command }: { base: string; command: string }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const res = await fetch(base, { cache: "no-store" });
        const data = (await res.json()) as { runs?: Run[]; error?: string };
        if (!res.ok) throw new Error(data.error ?? "Couldn't load runs");
        if (stop) return;
        setRuns(data.runs ?? []);
        if (data.runs?.[0]?.status === "running") setTimeout(load, 3000);
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : "Couldn't load runs");
      }
    }
    void load();
    return () => {
      stop = true;
    };
  }, [base]);

  const latest = runs?.[0];
  return (
    <div className="space-y-2 pl-1">
      <pre className="overflow-x-auto rounded-lg bg-frame px-3 py-2 font-mono text-[12px]">{command}</pre>
      {error && <FormError message={error} />}
      {runs && runs.length === 0 && <p className="text-[12.5px] text-muted">It hasn&apos;t run yet.</p>}
      {latest && (
        <>
          <p className="text-[12.5px] text-muted">
            Latest run: {when(latest.at)}
            {latest.seconds !== null ? ` · ${latest.seconds.toFixed(1)} s` : ""}
          </p>
          <pre className="max-h-64 overflow-auto rounded-lg bg-ink p-3 font-mono text-[12px] whitespace-pre-wrap break-all text-white/85">
            {latest.output.trim() || (latest.status === "running" ? "Running…" : "No output.")}
          </pre>
        </>
      )}
      {runs && runs.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {runs.slice(1).map((r, i) => (
            <span key={`${r.at}-${i}`} title={when(r.at)}>
              <StatusPill status={r.status} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const SCHEDULES = [
  { value: "hourly", label: "Every hour" },
  { value: "daily", label: "Every day at 00:00 UTC" },
  { value: "weekly", label: "Every Sunday at 00:00 UTC" },
  { value: "monthly", label: "On the 1st of each month" },
  { value: "custom", label: "Custom (cron)" },
];

function AddTask({
  base,
  containers,
  onDone,
  onCancel,
}: {
  base: string;
  containers: string[] | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { busy, error, run } = useFormAction();
  const [schedule, setSchedule] = useState("daily");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const ok = await run(() =>
      sendJson(base, "POST", {
        name: v.name,
        command: v.command,
        schedule: schedule === "custom" ? v.cron : schedule,
        container: v.container || null,
        timeout: v.timeout || "300",
      }),
    );
    if (ok) onDone();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl border border-line p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input name="name" required placeholder="Nightly cleanup" className={inputClass} />
        </Field>
        <Field label="When">
          <select value={schedule} onChange={(e) => setSchedule(e.target.value)} className={inputClass}>
            {SCHEDULES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        {schedule === "custom" && (
          <Field label="Cron line" hint="minute hour day month weekday, in UTC. 0 3 * * * is every day at 03:00.">
            <input name="cron" required placeholder="0 3 * * *" className={`${inputClass} font-mono`} />
          </Field>
        )}
        {containers && (
          <Field label="Run in">
            <select name="container" className={inputClass}>
              {containers.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Stop after (seconds)">
          <input name="timeout" type="number" min={1} max={36000} defaultValue={300} className={inputClass} />
        </Field>
      </div>
      <Field label="Command" hint="Runs inside the container with sh, e.g. php artisan schedule:run or node scripts/report.js">
        <textarea name="command" required rows={2} spellCheck={false} className={`${inputClass} font-mono text-[12.5px]`} />
      </Field>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button busy={busy}>Add task</Button>
        <Button type="button" tone="light" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
