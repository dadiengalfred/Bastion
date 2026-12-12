"use client";

import { Monitor } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "@/components/forms";

export type SessionView = {
  id: string;
  username: string;
  device: string;
  ip: string;
  lastSeen: string;
  started: string;
  current: boolean;
  revocable: boolean;
};

export function SessionList({ sessions, showUser = false }: { sessions: SessionView[]; showUser?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke(s: SessionView) {
    if (s.current && !window.confirm("This signs you out of this browser. Continue?")) return;
    setBusy(s.id);
    setError(null);
    const result = await sendJson<{ self: boolean }>(`/api/sessions/${s.id}/revoke`, "POST");
    setBusy(null);
    if (!result.ok) return setError(result.error);
    if (result.data.self) window.location.assign("/login");
    else router.refresh();
  }

  if (sessions.length === 0) return <p className="py-4 text-center text-[14px] text-muted">No active sessions.</p>;
  return (
    <div className="space-y-2">
      {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
      {sessions.map((s) => (
        <div key={s.id} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-3">
          <Monitor size={18} className="shrink-0 text-muted" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium">
              {showUser && <span>{s.username} · </span>}
              {s.device}
              {s.current && <span className="ml-2 rounded-md bg-good-soft px-1.5 py-0.5 text-[11px] text-good">This browser</span>}
            </p>
            <p className="truncate text-[12.5px] text-muted">
              {s.ip} · active {s.lastSeen} · signed in {s.started}
            </p>
          </div>
          {s.revocable && (
            <button
              type="button"
              onClick={() => revoke(s)}
              disabled={busy === s.id}
              className="rounded-full border border-line px-3 py-1.5 text-[13px] transition hover:bg-frame disabled:opacity-60"
            >
              {busy === s.id ? "Signing out…" : "Sign out"}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
