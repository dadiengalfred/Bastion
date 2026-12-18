"use client";

import { Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ServerPicker } from "@/components/engine/ServerForms";
import { Button, Field, FormError, formValues, inputClass, sendJson, useFormAction } from "@/components/forms";
import type { Inspection } from "@/components/services/EnvForms";

const BUILDS = [
  { id: "nixpacks", label: "Auto-detect (Nixpacks)", hint: "Node, PHP/Laravel, Python, Go, Rust, Ruby, Java, Elixir and more." },
  { id: "railpack", label: "Auto-detect (Railpack)", hint: "The newer detector. Try it if Nixpacks gets your app wrong." },
  { id: "dockerfile", label: "Dockerfile", hint: "Builds the Dockerfile in your repository." },
  { id: "static", label: "Static site", hint: "Plain HTML/CSS/JS served by a small web server." },
  { id: "dockercompose", label: "Docker Compose", hint: "Runs the docker-compose.yml in your repository." },
] as const;

type Base = Record<string, string>;

type Sources = { github: { id: number; name: string }[]; keys: { uuid: string; name: string }[] };

const ACCESS_HINT: Record<string, string> = {
  public: "Anyone can read it. Private repositories need a connected GitHub app, a deploy key or a token.",
  github: "Pushes to the branch deploy automatically.",
  key: "The key must be added to the repository with read access.",
  token: "Works with any host. A connected GitHub app avoids pasting tokens.",
};

function accessFields(access: string, v: Record<string, string>) {
  if (access.startsWith("github:")) return { access: "github", githubApp: Number(access.slice(7)) };
  if (access.startsWith("key:")) return { access: "key", deployKey: access.slice(4) };
  if (access === "token") return { access: "token", gitUsername: v.gitUsername || undefined, gitToken: v.gitToken || undefined };
  return { access: "public" };
}

function GithubRepoPicker({ appId, onRepo }: { appId: number; onRepo: (repo: string) => void }) {
  const [repos, setRepos] = useState<{ fullName: string; defaultBranch: string }[] | null>(null);
  const [repo, setRepo] = useState("");
  const [branches, setBranches] = useState<string[] | null>(null);
  const [branch, setBranch] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    fetch(`/api/engine/sources/github/${appId}/repos`, { cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json()) as { repos?: { fullName: string; defaultBranch: string }[]; error?: string };
        if (!r.ok) throw new Error(d.error ?? "Couldn't list the repositories");
        if (!stop) setRepos(d.repos ?? []);
      })
      .catch((e: unknown) => !stop && setError(e instanceof Error ? e.message : "Couldn't list the repositories"));
    return () => {
      stop = true;
    };
  }, [appId]);

  async function pick(fullName: string) {
    setRepo(fullName);
    setBranches(null);
    setError(null);
    const found = repos?.find((r) => r.fullName === fullName);
    setBranch(found?.defaultBranch ?? "main");
    if (!fullName) return;
    onRepo(fullName);
    try {
      const r = await fetch(`/api/engine/sources/github/${appId}/branches?repo=${encodeURIComponent(fullName)}`, { cache: "no-store" });
      const d = (await r.json()) as { branches?: string[]; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Couldn't list the branches");
      setBranches(d.branches ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't list the branches");
    }
  }

  return (
    <>
      <Field label="Repository" hint={repos && repos.length === 0 ? "The app can't see any repositories. Add some on GitHub." : undefined}>
        <select name="repo" required value={repo} onChange={(e) => pick(e.target.value)} className={inputClass}>
          <option value="">{repos ? "Choose a repository" : "Loading…"}</option>
          {repos?.map((r) => (
            <option key={r.fullName} value={r.fullName}>
              {r.fullName}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Branch">
        {branches ? (
          <select name="branch" required value={branch} onChange={(e) => setBranch(e.target.value)} className={inputClass}>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        ) : (
          <input name="branch" required value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" className={inputClass} />
        )}
      </Field>
      {error && (
        <div className="sm:col-span-2">
          <FormError message={error} />
        </div>
      )}
    </>
  );
}

const toText = (entries: [string, string][]) => entries.map(([k, v]) => `${k}=${v}`).join("\n");

export function CreateEngineService({
  mailReady,
  appsDomain,
  servers = [],
  sources = { github: [], keys: [] },
}: {
  mailReady: boolean;
  appsDomain: string;
  servers?: { uuid: string; label: string }[];
  sources?: Sources;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<"git" | "image">("git");
  const [access, setAccess] = useState("public");
  const [build, setBuild] = useState<string>("nixpacks");
  const [base, setBase] = useState<Base | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [envText, setEnvText] = useState("");
  const [mail, setMail] = useState(false);
  const [name, setName] = useState("");
  const check = useFormAction();
  const create = useFormAction();

  function guessName(repo: string) {
    if (name) return;
    const last = repo.replace(/\.git$/, "").split("/").filter(Boolean).pop() ?? "";
    const slug = last.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    if (/^[a-z]/.test(slug)) setName(slug);
  }

  async function onContinue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    setInspection(null);
    if (source === "git" && access === "public") {
      // Reads .env.example and the framework so the next step is filled in. A failure here isn't
      // fatal: the engine builds many projects the reader doesn't recognise.
      const data = await check.run(() =>
        sendJson<Inspection>("/api/repo-inspect", "POST", { repoUrl: v.repo, branch: v.branch, rootDir: v.baseDirectory?.replace(/^\/+|\/+$/g, "") || undefined }),
      );
      if (data) {
        setInspection(data);
        setEnvText(toText(data.entries));
        if (data.framework === "laravel" || data.templateFile) setMail(mailReady && /MAIL_|SMTP_/.test(toText(data.entries)));
        if (!v.port && data.port) v.port = String(data.port);
      } else {
        return;
      }
    }
    setBase(v);
  }

  async function onDeploy() {
    if (!base) return;
    const common = { name: base.name, port: base.port || "3000", envText, mail, server: base.server || null };
    const payload =
      source === "git"
        ? {
            ...common,
            source,
            repo: base.repo,
            branch: base.branch || "main",
            buildPack: build,
            baseDirectory: base.baseDirectory || undefined,
            ...accessFields(access, base),
            framework: inspection?.framework ?? null,
          }
        : { ...common, source, image: base.image };
    const data = await create.run(() => sendJson<{ uuid: string; deployment: string | null }>("/api/engine/apps", "POST", payload));
    if (data) router.push(`/services/app/${data.uuid}${data.deployment ? `?deployment=${data.deployment}` : ""}`);
  }

  if (!open) return <Button onClick={() => setOpen(true)}>New service</Button>;

  if (base) {
    return (
      <div className="w-full space-y-4 rounded-2xl border border-line bg-card p-5">
        <div>
          <p className="text-[15px] font-medium">{inspection ? `Detected ${inspection.label}` : "Environment variables"}</p>
          <p className="text-[13px] text-muted">
            {inspection?.templateFile
              ? `Filled in from your repository's ${inspection.templateFile}, set up for production. Change anything you need.`
              : "Add any keys your app needs, or paste a whole .env file. You can also add them later."}
            {inspection?.framework === "laravel" && " An APP_KEY is made for you if it's empty."}
          </p>
        </div>
        <textarea
          value={envText}
          onChange={(e) => setEnvText(e.target.value)}
          rows={Math.min(18, Math.max(6, envText.split("\n").length + 1))}
          spellCheck={false}
          placeholder={"DATABASE_URL=postgres://…\nAPI_KEY=…"}
          className={`${inputClass} font-mono text-[12.5px]`}
        />
        <label className={`flex items-start gap-2.5 text-[13.5px] ${mailReady ? "" : "opacity-60"}`}>
          <input type="checkbox" checked={mail} disabled={!mailReady} onChange={(e) => setMail(e.target.checked)} className="mt-0.5" />
          <span>
            <span className="flex items-center gap-1.5 font-medium">
              <Mail size={14} /> Send email through the server
            </span>
            <span className="block text-muted">
              {mailReady ? "Adds the SMTP settings from the Email page to this service." : "Set up email on the Email page first."}
            </span>
          </span>
        </label>
        <FormError message={create.error} />
        <div className="flex flex-wrap gap-2">
          <Button busy={create.busy} onClick={onDeploy}>
            {create.busy ? "Creating…" : "Create and deploy"}
          </Button>
          <Button tone="light" type="button" onClick={() => setBase(null)}>
            Back
          </Button>
        </div>
      </div>
    );
  }

  const selected = BUILDS.find((b) => b.id === build);
  return (
    <form onSubmit={onContinue} className="w-full space-y-4 rounded-2xl border border-line bg-card p-5">
      <div className="flex flex-wrap gap-2">
        {(["git", "image"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSource(s)}
            className={`rounded-full border px-4 py-2 text-[13.5px] transition ${
              source === s ? "border-ink bg-ink text-white" : "border-line hover:bg-frame"
            }`}
          >
            {s === "git" ? "From a Git repository" : "From a Docker image"}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {source === "git" ? (
          <>
            <Field label="Access" hint={ACCESS_HINT[access.split(":")[0] ?? "public"]}>
              <select value={access} onChange={(e) => setAccess(e.target.value)} className={inputClass}>
                <option value="public">Public repository</option>
                {sources.github.map((a) => (
                  <option key={a.id} value={`github:${a.id}`}>
                    GitHub: {a.name}
                  </option>
                ))}
                {sources.keys.map((k) => (
                  <option key={k.uuid} value={`key:${k.uuid}`}>
                    Deploy key: {k.name}
                  </option>
                ))}
                <option value="token">Private, with an access token</option>
              </select>
            </Field>
            <span className="hidden sm:block" />
            {access.startsWith("github:") ? (
              <GithubRepoPicker key={access} appId={Number(access.slice(7))} onRepo={guessName} />
            ) : (
              <>
                <Field
                  label="Repository"
                  hint={access.startsWith("key:") ? "The SSH address, e.g. git@gitlab.com:you/shop.git" : "The https:// link, e.g. https://github.com/you/shop"}
                >
                  <input
                    name="repo"
                    required
                    type={access.startsWith("key:") ? "text" : "url"}
                    placeholder={access.startsWith("key:") ? "git@github.com:you/shop.git" : "https://github.com/you/shop"}
                    onBlur={(e) => guessName(e.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Branch">
                  <input name="branch" defaultValue="main" required className={inputClass} />
                </Field>
              </>
            )}
          </>
        ) : (
          <Field label="Image" hint="From Docker Hub or any public registry.">
            <input
              name="image"
              required
              placeholder="nginx:alpine"
              onBlur={(e) => guessName(e.target.value.split(":")[0] ?? "")}
              className={inputClass}
            />
          </Field>
        )}
        <Field label="Name" hint={appsDomain ? `Address: ${name || "name"}.${appsDomain}` : "Lowercase letters, numbers and dashes."}>
          <input
            name="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase())}
            pattern="[a-z][a-z0-9-]{0,38}[a-z0-9]"
            placeholder="my-shop"
            className={inputClass}
          />
        </Field>
        <Field label="Port your app listens on" hint={source === "git" ? "Leave empty to use the detected one (or 3000)." : "The port inside the container."}>
          <input name="port" inputMode="numeric" pattern="\d{1,5}" placeholder={source === "git" ? "3000" : "80"} className={inputClass} />
        </Field>
        <ServerPicker servers={servers} />
      </div>
      {source === "git" && (
        <>
          <Field label="How to build it" hint={selected?.hint}>
            <select value={build} onChange={(e) => setBuild(e.target.value)} className={inputClass}>
              {BUILDS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="App folder" hint="For a repository with several apps, e.g. /backend. Leave empty for the root.">
              <input name="baseDirectory" placeholder="/" className={inputClass} />
            </Field>
          </div>
          {access === "token" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Access token" hint="GitHub: a fine-grained token with read access to this repository.">
                <input name="gitToken" type="password" autoComplete="off" required className={inputClass} />
              </Field>
              <Field label="Username (GitLab/Bitbucket only)" hint="GitHub doesn't need it.">
                <input name="gitUsername" autoComplete="off" className={inputClass} />
              </Field>
            </div>
          )}
        </>
      )}
      <FormError message={check.error} />
      <div className="flex flex-wrap gap-2">
        <Button busy={check.busy}>{check.busy ? "Reading the repository…" : "Continue"}</Button>
        {check.error && source === "git" && (
          <Button
            type="button"
            tone="light"
            onClick={(e) => {
              const form = (e.currentTarget as HTMLButtonElement).form;
              if (form) {
                check.setError(null);
                setBase(formValues(form));
              }
            }}
          >
            Continue without reading it
          </Button>
        )}
        <Button tone="light" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
