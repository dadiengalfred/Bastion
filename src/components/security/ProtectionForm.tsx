"use client";

import { Lock, LockOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, FormError, formValues, sendJson, StepUpFields, useFormAction } from "@/components/forms";

/** Owners pick which compose projects the panel must never restart. */
export function ProtectionForm({
  projects,
  protectedNow,
  editable,
  totp,
}: {
  projects: string[];
  protectedNow: string[];
  editable: boolean;
  totp: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(new Set(protectedNow));
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useFormAction();
  const all = [...new Set([...projects, ...protectedNow])].sort();
  const changed = all.some((p) => selected.has(p) !== protectedNow.includes(p));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const v = formValues(event.currentTarget);
    const data = await run(() =>
      sendJson("/api/settings/protection", "PUT", {
        projects: [...selected],
        confirmPassword: v.confirmPassword,
        code: v.code,
      }),
    );
    if (data) {
      setConfirming(false);
      router.refresh();
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {all.map((p) => {
          const on = selected.has(p);
          return (
            <button
              key={p}
              type="button"
              disabled={!editable}
              onClick={() => {
                const next = new Set(selected);
                if (on) next.delete(p);
                else next.add(p);
                setSelected(next);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition ${
                on ? "border-ink bg-ink text-white" : "border-line text-muted hover:bg-frame"
              } disabled:cursor-default`}
            >
              {on ? <Lock size={13} /> : <LockOpen size={13} />}
              {p}
            </button>
          );
        })}
      </div>
      {!editable && <p className="text-[12.5px] text-muted">Only owners can change this list.</p>}
      {editable && changed && !confirming && (
        <Button type="button" onClick={() => setConfirming(true)}>
          Save changes
        </Button>
      )}
      {confirming && (
        <>
          <StepUpFields totp={totp} />
          <FormError message={error} />
          <div className="flex gap-2">
            <Button type="submit" busy={busy}>
              Confirm
            </Button>
            <Button
              type="button"
              tone="light"
              onClick={() => {
                setConfirming(false);
                setSelected(new Set(protectedNow));
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
