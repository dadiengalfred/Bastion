"use client";

import { MoreHorizontal } from "lucide-react";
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
import type { Role } from "@/lib/permissions";

export type UserView = {
  id: number;
  username: string;
  role: Role;
  disabled: boolean;
  totpEnabled: boolean;
  created: string;
  self: boolean;
  manageable: boolean;
  sessions: number;
};

type Action = "role" | "password" | "totp" | "disable" | "enable" | "delete";

const ACTION_TITLES: Record<Action, string> = {
  role: "Change role",
  password: "Set a new password",
  totp: "Reset 2FA",
  disable: "Disable account",
  enable: "Enable account",
  delete: "Delete account",
};

export function CreateUserForm({ roles, totp }: { roles: Role[]; totp: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = await run(() => sendJson("/api/users", "POST", formValues(form)));
    if (data) {
      form.reset();
      setOpen(false);
      router.refresh();
    }
  }

  if (!open) return <Button onClick={() => setOpen(true)}>Add user</Button>;
  return (
    <form onSubmit={onSubmit} className="w-full space-y-3 rounded-2xl border border-line p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Username">
          <input name="username" required minLength={3} maxLength={32} autoComplete="off" className={inputClass} />
        </Field>
        <Field label="Starting password" hint="They can change it from their account page.">
          <input name="password" type="password" required minLength={12} autoComplete="new-password" className={inputClass} />
        </Field>
        <Field label="Role">
          <select name="role" defaultValue={roles.includes("viewer") ? "viewer" : roles[0]} className={inputClass}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>
          Create user
        </Button>
        <Button type="button" tone="light" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ActionForm({
  user,
  action,
  roles,
  totp,
  onDone,
}: {
  user: UserView;
  action: Action;
  roles: Role[];
  totp: boolean;
  onDone: () => void;
}) {
  const router = useRouter();
  const { busy, error, run } = useFormAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const confirm = { confirmPassword: v.confirmPassword, code: v.code };
    const body =
      action === "role"
        ? { ...confirm, role: v.role }
        : action === "password"
          ? { ...confirm, newPassword: v.newPassword }
          : action === "totp"
            ? { ...confirm, resetTotp: true }
            : action === "delete"
              ? confirm
              : { ...confirm, disabled: action === "disable" };
    const data = await run(() => sendJson(`/api/users/${user.id}`, action === "delete" ? "DELETE" : "PATCH", body));
    if (data) {
      onDone();
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl bg-frame p-3">
      <p className="text-[13px] font-medium">
        {ACTION_TITLES[action]}: {user.username}
      </p>
      {action === "role" && (
        <Field label="New role">
          <select name="role" defaultValue={user.role} className={inputClass}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
      )}
      {action === "password" && (
        <Field label="New password" hint="Signs them out everywhere.">
          <input name="newPassword" type="password" required minLength={12} autoComplete="new-password" className={inputClass} />
        </Field>
      )}
      {action === "totp" && <p className="text-[13px] text-muted">They'll sign in with just their password and should set 2FA up again.</p>}
      {action === "disable" && <p className="text-[13px] text-muted">They're signed out at once and can't sign in until enabled.</p>}
      {action === "delete" && <p className="text-[13px] text-bad">This can't be undone. Their audit history stays.</p>}
      <StepUpFields totp={totp} />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" busy={busy} tone={action === "delete" || action === "disable" ? "danger" : "dark"}>
          Confirm
        </Button>
        <Button type="button" tone="light" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function UserTable({ users, roles, totp }: { users: UserView[]; roles: Role[]; totp: boolean }) {
  const [menu, setMenu] = useState<number | null>(null);
  const [active, setActive] = useState<{ id: number; action: Action } | null>(null);

  return (
    <div className="space-y-2">
      {users.map((u) => {
        const actions: Action[] = [
          "role",
          "password",
          ...(u.totpEnabled ? (["totp"] as const) : []),
          u.disabled ? "enable" : "disable",
          "delete",
        ];
        return (
          <div key={u.id} className="rounded-xl border border-line px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid size-8 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white uppercase">
                {u.username.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium">
                  {u.username}
                  {u.self && <span className="ml-2 text-[12px] text-muted">(you)</span>}
                </p>
                <p className="text-[12.5px] text-muted">
                  added {u.created} · {u.sessions} active session{u.sessions === 1 ? "" : "s"}
                </p>
              </div>
              <span className="rounded-md bg-frame px-2 py-0.5 text-[12px] capitalize">{u.role}</span>
              <span
                className={`rounded-md px-2 py-0.5 text-[12px] ${u.totpEnabled ? "bg-good-soft text-good" : "bg-warn-soft text-warn"}`}
              >
                {u.totpEnabled ? "2FA on" : "No 2FA"}
              </span>
              {u.disabled && <span className="rounded-md bg-bad-soft px-2 py-0.5 text-[12px] text-bad">Disabled</span>}
              {u.manageable && (
                <div className="relative">
                  <button
                    type="button"
                    aria-label={`Actions for ${u.username}`}
                    onClick={() => setMenu(menu === u.id ? null : u.id)}
                    className="grid size-8 place-items-center rounded-full hover:bg-frame"
                  >
                    <MoreHorizontal size={16} />
                  </button>
                  {menu === u.id && (
                    <div className="absolute right-0 z-10 mt-1 w-44 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
                      {actions.map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => {
                            setActive({ id: u.id, action: a });
                            setMenu(null);
                          }}
                          className={`block w-full px-3 py-2 text-left text-[13px] hover:bg-frame ${a === "delete" ? "text-bad" : ""}`}
                        >
                          {ACTION_TITLES[a]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            {active?.id === u.id && (
              <div className="mt-3">
                <ActionForm user={u} action={active.action} roles={roles} totp={totp} onDone={() => setActive(null)} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
