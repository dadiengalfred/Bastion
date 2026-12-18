"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CopyRow } from "@/components/databases/DatabaseForms";
import { Button, Field, FormError, formValues, inputClass, sendJson, useFormAction } from "@/components/forms";

/** Posts GitHub's manifest form: GitHub shows the app for approval, then sends the browser back. */
export function ConnectGithub() {
  const { busy, error, run } = useFormAction();
  const [org, setOrg] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson<{ action: string; manifest: string }>("/api/engine/sources/github", "POST", { organization: org ? v.organization : "" }),
    );
    if (!data) return;
    const form = document.createElement("form");
    form.method = "post";
    form.action = data.action;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "manifest";
    input.value = data.manifest;
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label className="flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" checked={org} onChange={(e) => setOrg(e.target.checked)} />
        The repositories belong to a GitHub organization
      </label>
      {org && (
        <Field label="Organization" hint="Its name as in github.com/<name>. You need to be an owner of it.">
          <input name="organization" required placeholder="acme" className={inputClass} />
        </Field>
      )}
      <FormError message={error} />
      <Button busy={busy}>Connect GitHub</Button>
    </form>
  );
}

export function GithubAppRow({ id, name, owner }: { id: number; name: string; owner: string }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [sure, setSure] = useState(false);
  async function remove() {
    const ok = await run(() => sendJson(`/api/engine/sources/github/${id}`, "DELETE", {}));
    if (ok) router.refresh();
  }
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
        <span className="min-w-0 flex-1">
          <span className="font-medium">{owner}</span>
          <span className="ml-2 text-muted">{name}</span>
        </span>
        <a href={`https://github.com/apps/${name}/installations/new`} target="_blank" rel="noreferrer" className="hover:underline">
          Choose repositories
        </a>
        {sure ? (
          <>
            <Button tone="danger" busy={busy} onClick={remove}>
              Disconnect
            </Button>
            <Button tone="light" type="button" onClick={() => setSure(false)}>
              Keep
            </Button>
          </>
        ) : (
          <button type="button" onClick={() => setSure(true)} className="text-muted hover:text-bad" aria-label={`Disconnect ${name}`}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {sure && (
        <p className="text-[12.5px] text-muted">
          Services building from it must be deleted first. Afterwards, delete the app on GitHub too (Settings → Developer settings → GitHub Apps).
        </p>
      )}
      <FormError message={error} />
    </li>
  );
}

export function PendingAppRow({ appId, name }: { appId: number; name: string }) {
  const router = useRouter();
  const { busy, run } = useFormAction();
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13.5px]">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{name}</span>
        <span className="ml-2 text-muted">created on GitHub, not installed yet</span>
      </span>
      <a href={`/api/engine/sources/github/install/${appId}`} className="hover:underline">
        Finish installing
      </a>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (await run(() => sendJson(`/api/engine/sources/github/pending/${appId}`, "DELETE", {}))) router.refresh();
        }}
        className="text-muted hover:text-bad disabled:opacity-50"
      >
        Forget
      </button>
    </li>
  );
}

export function AddDeployKey() {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  const [made, setMade] = useState<{ name: string; publicKey: string } | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const v = formValues(form);
    const data = await run(() => sendJson<{ uuid: string; publicKey: string }>("/api/engine/sources/keys", "POST", { name: v.name }));
    if (data) {
      setMade({ name: v.name ?? "", publicKey: data.publicKey });
      form.reset();
      router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      {made && (
        <div className="space-y-2 rounded-xl border border-line p-3">
          <CopyRow
            label={`Public key for ${made.name}`}
            value={made.publicKey}
            hint="Add it to the repository as a read-only deploy key: GitHub → Settings → Deploy keys, GitLab → Settings → Repository → Deploy keys."
          />
        </div>
      )}
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1">
          <Field label="New key name" hint="One key per repository is safest, e.g. the repository's name.">
            <input name="name" required pattern="[a-z0-9][a-z0-9-]{0,38}" placeholder="shop" className={inputClass} />
          </Field>
        </div>
        <Button busy={busy}>Make a key</Button>
      </form>
      <FormError message={error} />
    </div>
  );
}

export function DeployKeyRow({ uuid, name, publicKey }: { uuid: string; name: string; publicKey: string }) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <CopyRow label={name} value={publicKey} />
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (await run(() => sendJson(`/api/engine/sources/keys/${uuid}`, "DELETE", {}))) router.refresh();
          }}
          className="mt-5 text-muted hover:text-bad disabled:opacity-50"
          aria-label={`Delete ${name}`}
        >
          <Trash2 size={14} />
        </button>
      </div>
      <FormError message={error} />
    </li>
  );
}
