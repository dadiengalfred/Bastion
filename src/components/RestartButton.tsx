"use client";

import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function RestartButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");

  async function restart() {
    if (!window.confirm(`Restart ${name}?`)) return;
    setState("busy");
    const res = await fetch(`/api/containers/${encodeURIComponent(id)}/restart`, { method: "POST" }).catch(
      () => null,
    );
    setState(res?.ok ? "idle" : "error");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={restart}
      disabled={state === "busy"}
      title={state === "error" ? "Restart failed, try again" : `Restart ${name}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition disabled:opacity-60 ${
        state === "error" ? "border-bad text-bad" : "border-line text-ink hover:bg-frame"
      }`}
    >
      <RotateCw size={13} className={state === "busy" ? "animate-spin" : ""} />
      {state === "busy" ? "Restarting" : "Restart"}
    </button>
  );
}
