"use client";

import { LogOut, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { Logo } from "./Logo";

const REFRESH_MS = 15_000;

export function TopBar({ username, role, hostname }: { username: string; role: string; hostname: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const id = setInterval(() => startTransition(() => router.refresh()), REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  return (
    <header className="flex items-center justify-between gap-4">
      <Logo />
      <div className="flex items-center gap-3">
        <div className="hidden items-center gap-2 rounded-full bg-card px-4 py-2.5 text-[13px] text-muted sm:flex">
          <span className="size-2 rounded-full bg-good" />
          {hostname}
        </div>
        <button
          type="button"
          title="Refresh"
          onClick={() => startTransition(() => router.refresh())}
          className="grid size-11 place-items-center rounded-full bg-card transition hover:bg-white/60"
        >
          <RefreshCw size={17} className={pending ? "animate-spin" : ""} />
        </button>
        <div className="flex items-center gap-3 rounded-full bg-card py-1.5 pr-2 pl-1.5">
          <Link href="/account" title="Your account" className="flex items-center gap-3">
            <span className="grid size-8 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white uppercase">
              {username.slice(0, 1)}
            </span>
            <span className="leading-tight">
              <span className="block text-[14px] font-medium">{username}</span>
              <span className="block text-[11px] text-muted capitalize">{role}</span>
            </span>
          </Link>
          <button
            type="button"
            title="Sign out"
            onClick={logout}
            className="grid size-8 place-items-center rounded-full text-muted transition hover:bg-frame hover:text-ink"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
