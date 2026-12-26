"use client";

import {
  Box,
  Cloud,
  ClipboardPaste,
  Copy,
  Eraser,
  Keyboard,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Search,
  Server,
  SquareTerminal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Field, FormError, inputClass } from "@/components/forms";
import { type ConnectionState, ctrlOf, type TerminalHandle, TerminalView } from "./TerminalView";

type ContainerOption = { id: string; name: string; project: string | null; image: string };
type OpenTarget = { id: string; label: string; forgetIdentity?: boolean };
type ServerOption = { uuid: string; name: string; address: string; reachable: boolean | null };
type TerminalInfo = { id: string; target: string; label: string; createdAt: number; running: boolean };
type Tab = TerminalInfo & { state: ConnectionState };

const FONT_MIN = 11;
const FONT_MAX = 24;

function usePref<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw) as T);
    } catch {}
  }, [key]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {}
    },
    [key],
  );
  return [value, set];
}

function stateText(s: ConnectionState): string {
  switch (s.kind) {
    case "connecting":
      return "Connecting…";
    case "connected":
      return "Connected";
    case "reconnecting":
      return `Connection lost. Retrying in ${s.inSeconds}s…`;
    case "exited":
      if (s.hostChanged) return "Refused: this server's identity changed";
      return s.code === 0 || s.code === null ? "Session ended" : `Exited with code ${s.code}`;
    case "closed":
      return s.reason;
  }
}

function stateTone(s: ConnectionState): string {
  if (s.kind === "connected") return "bg-[#5fd38d]";
  if (s.kind === "connecting" || s.kind === "reconnecting") return "bg-[#f5c451]";
  return "bg-[#6c6c73]";
}

function IconButton({
  label,
  onClick,
  children,
  pressed,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      className={`grid size-8 place-items-center rounded-lg text-[#b9b9bf] transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-40 ${
        pressed ? "bg-white/15 text-white" : ""
      }`}
    >
      {children}
    </button>
  );
}

const KEYS: { label: string; aria: string; seq: string }[] = [
  { label: "Esc", aria: "Escape", seq: "\x1b" },
  { label: "Tab", aria: "Tab", seq: "\t" },
  { label: "↑", aria: "Up arrow", seq: "\x1b[A" },
  { label: "↓", aria: "Down arrow", seq: "\x1b[B" },
  { label: "←", aria: "Left arrow", seq: "\x1b[D" },
  { label: "→", aria: "Right arrow", seq: "\x1b[C" },
  { label: "|", aria: "Pipe", seq: "|" },
  { label: "/", aria: "Slash", seq: "/" },
  { label: "~", aria: "Tilde", seq: "~" },
  { label: "-", aria: "Dash", seq: "-" },
];

export function TerminalWorkspace({
  hostLabel,
  containers,
  servers,
  initial,
  confirmed: initiallyConfirmed,
  totp,
}: {
  hostLabel: string;
  containers: ContainerOption[] | null;
  servers: ServerOption[] | null;
  initial: TerminalInfo[];
  confirmed: boolean;
  totp: boolean;
}) {
  const [tabs, setTabs] = useState<Tab[]>(() => initial.map((t) => ({ ...t, state: { kind: "connecting" } })));
  const [activeId, setActiveId] = useState<string | null>(initial[0]?.id ?? null);
  const [launcher, setLauncher] = useState(initial.length === 0);
  const [confirmed, setConfirmed] = useState(initiallyConfirmed);
  const [pendingTarget, setPendingTarget] = useState<OpenTarget | null>(null);
  const [busyTarget, setBusyTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [size, setSize] = useState<{ cols: number; rows: number } | null>(null);
  const [fontSize, setFontSize] = usePref("bastion.terminal.fontSize", 14);
  const [screenReader, setScreenReader] = usePref("bastion.terminal.screenReader", false);
  const [showKeys, setShowKeys] = usePref<boolean | null>("bastion.terminal.keys", null);
  const [tabMovesFocus, setTabMovesFocus] = useState(false);
  const [ctrlArmed, setCtrlArmed] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [findMiss, setFindMiss] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [coarse, setCoarse] = useState(false);

  const frame = useRef<HTMLDivElement>(null);
  const handles = useRef(new Map<string, TerminalHandle>());
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const findInput = useRef<HTMLInputElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);

  const active = tabs.find((t) => t.id === activeId) ?? null;
  const keysVisible = showKeys ?? coarse;
  const handle = () => (activeId ? handles.current.get(activeId) : undefined);

  useEffect(() => {
    const media = window.matchMedia("(pointer: coarse)");
    setCoarse(media.matches);
    const onChange = () => setCoarse(media.matches);
    media.addEventListener("change", onChange);
    const onFs = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      media.removeEventListener("change", onChange);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  useEffect(() => {
    if (launcher) filterInput.current?.focus();
  }, [launcher]);

  useEffect(() => {
    if (findOpen) findInput.current?.select();
  }, [findOpen]);

  const announce = (text: string) => setAnnouncement(text);

  function setTabState(id: string, state: ConnectionState) {
    setTabs((list) => {
      const tab = list.find((t) => t.id === id);
      if (tab && tab.state.kind !== state.kind) {
        if (state.kind === "connected") announce(`Connected to ${tab.label}`);
        else if (state.kind === "reconnecting") announce(`Connection to ${tab.label} lost, reconnecting`);
        else if (state.kind === "exited" || state.kind === "closed") announce(`${tab.label}: ${stateText(state)}`);
      }
      return list.map((t) => (t.id === id ? { ...t, state } : t));
    });
  }

  async function open(target: OpenTarget, credentials?: { confirmPassword: string; code?: string }) {
    setError(null);
    if (!confirmed && !credentials) {
      setPendingTarget(target);
      return;
    }
    setBusyTarget(target.id);
    const box = frame.current?.getBoundingClientRect();
    // A first guess at the size so the prompt draws right; the terminal refits once it's shown.
    const cols = Math.max(20, Math.floor(((box?.width ?? 900) - 32) / (fontSize * 0.6)));
    const rows = Math.max(8, Math.floor(((box?.height ?? 520) - 90) / (fontSize * 1.4)));
    try {
      const res = await fetch("/api/terminal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: target.id, cols, rows, forgetIdentity: target.forgetIdentity, ...credentials }),
      });
      const data = (await res.json().catch(() => ({}))) as { terminal?: TerminalInfo; error?: string };
      if (res.status === 428) {
        setConfirmed(false);
        setPendingTarget(target);
        return;
      }
      if (!res.ok || !data.terminal) {
        setError(data.error ?? `Couldn't open the terminal (${res.status})`);
        return;
      }
      const terminal = data.terminal;
      setConfirmed(true);
      setPendingTarget(null);
      setTabs((list) => [...list, { ...terminal, state: { kind: "connecting" } }]);
      setActiveId(terminal.id);
      setLauncher(false);
      setFilter("");
    } catch {
      setError("Could not reach the server");
    } finally {
      setBusyTarget(null);
    }
  }

  async function close(id: string) {
    const index = tabs.findIndex((t) => t.id === id);
    const tab = tabs[index];
    if (!tab) return;
    if (tab.state.kind === "connected" || tab.state.kind === "connecting" || tab.state.kind === "reconnecting") {
      await fetch(`/api/terminal/${id}`, { method: "DELETE" }).catch(() => null);
    }
    const rest = tabs.filter((t) => t.id !== id);
    setTabs(rest);
    handles.current.delete(id);
    announce(`Closed ${tab.label}`);
    if (activeId === id) {
      const next = rest[Math.min(index, rest.length - 1)] ?? null;
      setActiveId(next?.id ?? null);
      if (!next) setLauncher(true);
      else requestAnimationFrame(() => tabRefs.current.get(next.id)?.focus());
    }
  }

  /** The server was rebuilt on purpose: forget its old identity and log in again. */
  async function trustNewIdentity(tab: Tab) {
    await close(tab.id);
    setLauncher(true);
    await open({ id: tab.target, label: tab.label, forgetIdentity: true });
  }

  function selectTab(id: string) {
    setActiveId(id);
    setLauncher(false);
    setFindOpen(false);
  }

  function onTabKey(e: React.KeyboardEvent, index: number) {
    const ids = tabs.map((t) => t.id);
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (index + 1) % ids.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + ids.length) % ids.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ids.length - 1;
    else if (e.key === "Delete") {
      e.preventDefault();
      const id = ids[index];
      if (id) void close(id);
      return;
    }
    if (next === null) return;
    e.preventDefault();
    const id = ids[next];
    if (!id) return;
    selectTab(id);
    tabRefs.current.get(id)?.focus();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen?.();
  }

  function runFind(backwards = false) {
    if (!query) return;
    const found = handle()?.find(query, backwards) ?? false;
    setFindMiss(!found);
    announce(found ? "" : `No matches for ${query}`);
  }

  function closeFind() {
    setFindOpen(false);
    setFindMiss(false);
    handle()?.clearFind();
    handle()?.focus();
  }

  function pressKey(seq: string) {
    const h = handle();
    if (!h) return;
    if (ctrlArmed && seq.length === 1) {
      const ctrl = ctrlOf(seq);
      setCtrlArmed(false);
      if (ctrl) return h.send(ctrl);
    }
    h.send(seq);
  }

  const shortcut = useCallback((name: "find" | "focus-mode") => {
    if (name === "find") setFindOpen(true);
    else
      setTabMovesFocus((on) => {
        setAnnouncement(on ? "Tab key goes to the terminal" : "Tab key moves focus out of the terminal");
        return !on;
      });
  }, []);

  const groups = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const map = new Map<string, ContainerOption[]>();
    for (const c of containers ?? []) {
      if (needle && !`${c.name} ${c.project ?? ""} ${c.image}`.toLowerCase().includes(needle)) continue;
      const key = c.project ?? "Standalone";
      map.set(key, [...(map.get(key) ?? []), c]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [containers, filter]);

  const serverMatches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (servers ?? []).filter((s) => !needle || `${s.name} ${s.address}`.toLowerCase().includes(needle));
  }, [servers, filter]);

  const hostMatches = !filter.trim() || `this server ${hostLabel}`.toLowerCase().includes(filter.trim().toLowerCase());
  const showingTerminal = !launcher && active !== null;

  return (
    <div className="space-y-3">
      <div
        ref={frame}
        className={`flex flex-col overflow-hidden bg-[#0c0c0e] text-[#e9e9ea] shadow-[0_1px_0_rgba(255,255,255,0.04)_inset] ${
          fullscreen ? "h-screen rounded-none" : "h-[min(72vh,760px)] min-h-[420px] rounded-[20px]"
        }`}
      >
        {/* Tabs and tools */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-white/[0.07] bg-[#18181b] px-2 py-1.5">
          <div role="tablist" aria-label="Open terminals" className="flex min-w-0 flex-1 basis-[240px] items-center gap-1 overflow-x-auto">
            {tabs.map((tab, i) => {
              const selected = !launcher && tab.id === activeId;
              return (
                <div
                  key={tab.id}
                  className={`group flex shrink-0 items-center rounded-lg transition ${
                    selected ? "bg-[#26262b] text-white" : "text-[#a3a3aa] hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <button
                    ref={(el) => {
                      if (el) tabRefs.current.set(tab.id, el);
                      else tabRefs.current.delete(tab.id);
                    }}
                    type="button"
                    role="tab"
                    id={`term-tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`term-panel-${tab.id}`}
                    tabIndex={selected || (launcher && i === 0) ? 0 : -1}
                    onClick={() => selectTab(tab.id)}
                    onKeyDown={(e) => onTabKey(e, i)}
                    className="flex max-w-[220px] items-center gap-2 rounded-lg py-1.5 pr-1 pl-2.5 text-[13px] focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${stateTone(tab.state)}`} />
                    {tab.target === "host" ? (
                      <Server size={13} aria-hidden className="shrink-0 opacity-70" />
                    ) : tab.target.startsWith("server:") ? (
                      <Cloud size={13} aria-hidden className="shrink-0 opacity-70" />
                    ) : (
                      <Box size={13} aria-hidden className="shrink-0 opacity-70" />
                    )}
                    <span className="truncate font-mono text-[12.5px]">{tab.label}</span>
                    <span className="sr-only">, {stateText(tab.state)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void close(tab.id)}
                    aria-label={`Close ${tab.label}`}
                    title="Close"
                    className="mr-1 grid size-5 place-items-center rounded-md text-[#8a8a92] opacity-70 transition hover:bg-white/10 hover:text-white group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setLauncher(true);
                setFindOpen(false);
              }}
              aria-label="New terminal"
              title="New terminal"
              aria-pressed={launcher}
              className={`grid size-8 shrink-0 place-items-center rounded-lg transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-accent ${
                launcher ? "bg-white/10 text-white" : "text-[#a3a3aa]"
              }`}
            >
              <Plus size={16} />
            </button>
          </div>

          {showingTerminal && (
            <div role="toolbar" aria-label="Terminal tools" className="flex max-w-full items-center gap-0.5 overflow-x-auto">
              <IconButton label="Find (Ctrl+Shift+F)" onClick={() => setFindOpen((o) => !o)} pressed={findOpen}>
                <Search size={15} />
              </IconButton>
              <IconButton
                label="Copy selection (Ctrl+Shift+C)"
                onClick={() =>
                  void handle()
                    ?.copy()
                    .then((ok) => announce(ok ? "Copied" : "Select some text first"))
                }
              >
                <Copy size={15} />
              </IconButton>
              <IconButton
                label="Paste (Ctrl+Shift+V)"
                onClick={() =>
                  void handle()
                    ?.paste()
                    .then((ok) => !ok && announce("Nothing to paste, or the browser blocked the clipboard"))
                }
              >
                <ClipboardPaste size={15} />
              </IconButton>
              <IconButton label="Clear screen" onClick={() => handle()?.clear()}>
                <Eraser size={15} />
              </IconButton>
              <span aria-hidden className="mx-1 h-4 w-px bg-white/10" />
              <IconButton
                label="Smaller text"
                onClick={() => setFontSize(Math.max(FONT_MIN, fontSize - 1))}
                disabled={fontSize <= FONT_MIN}
              >
                <Minus size={15} />
              </IconButton>
              <span className="w-7 text-center font-mono text-[12px] text-[#8a8a92]" aria-live="polite">
                <span className="sr-only">Text size </span>
                {fontSize}
              </span>
              <IconButton
                label="Larger text"
                onClick={() => setFontSize(Math.min(FONT_MAX, fontSize + 1))}
                disabled={fontSize >= FONT_MAX}
              >
                <Plus size={15} />
              </IconButton>
              <span aria-hidden className="mx-1 h-4 w-px bg-white/10" />
              <IconButton label="On-screen keys" onClick={() => setShowKeys(!keysVisible)} pressed={keysVisible}>
                <Keyboard size={15} />
              </IconButton>
              <IconButton label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen}>
                {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </IconButton>
            </div>
          )}
        </div>

        {/* Find bar */}
        {showingTerminal && findOpen && (
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              runFind(false);
            }}
            className="flex items-center gap-2 border-b border-white/[0.07] bg-[#18181b] px-3 py-2"
          >
            <Search size={14} aria-hidden className="text-[#8a8a92]" />
            <input
              ref={findInput}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setFindMiss(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") closeFind();
                if (e.key === "Enter" && e.shiftKey) {
                  e.preventDefault();
                  runFind(true);
                }
              }}
              aria-label="Find in terminal"
              placeholder="Find in output"
              className={`min-w-0 flex-1 rounded-md bg-transparent px-1 py-1 font-mono text-[13px] text-white outline-none placeholder:text-[#6c6c73] ${
                findMiss ? "text-[#ff8f8f]" : ""
              }`}
            />
            {findMiss && <span className="text-[12px] text-[#ff8f8f]">No matches</span>}
            <button type="button" onClick={() => runFind(true)} className="rounded-md px-2 py-1 text-[12px] text-[#b9b9bf] hover:bg-white/10 hover:text-white">
              Previous
            </button>
            <button type="submit" className="rounded-md px-2 py-1 text-[12px] text-[#b9b9bf] hover:bg-white/10 hover:text-white">
              Next
            </button>
            <IconButton label="Close find" onClick={closeFind}>
              <X size={14} />
            </IconButton>
          </form>
        )}

        {/* Terminals stay mounted; only the active one is shown. */}
        <div className="relative min-h-0 flex-1">
          {tabs.map((tab) => {
            const visible = !launcher && tab.id === activeId;
            return (
              <div
                key={tab.id}
                id={`term-panel-${tab.id}`}
                role="tabpanel"
                aria-labelledby={`term-tab-${tab.id}`}
                hidden={!visible}
                className="absolute inset-0 py-3 pr-1 pl-4"
              >
                <TerminalView
                  id={tab.id}
                  label={tab.label}
                  active={visible}
                  fontSize={fontSize}
                  screenReader={screenReader}
                  tabMovesFocus={tabMovesFocus}
                  ctrlArmed={ctrlArmed && visible}
                  onCtrlUsed={() => setCtrlArmed(false)}
                  onState={(s) => setTabState(tab.id, s)}
                  onSize={(cols, rows) => tab.id === activeId && setSize({ cols, rows })}
                  onRegister={(h) => {
                    if (h) handles.current.set(tab.id, h);
                    else handles.current.delete(tab.id);
                  }}
                  onShortcut={shortcut}
                />
              </div>
            );
          })}

          {(launcher || !active) && (
            <div className="absolute inset-0 overflow-y-auto px-5 py-6 sm:px-8">
              <div className="mx-auto max-w-3xl">
                <div className="mb-5 flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-accent/15 text-accent">
                    <SquareTerminal size={20} aria-hidden />
                  </span>
                  <div>
                    <h2 className="text-[17px] font-medium tracking-tight text-white">Open a terminal</h2>
                    <p className="text-[13px] text-[#9a9aa1]">Pick this server, another server, or a running container.</p>
                  </div>
                </div>

                {pendingTarget ? (
                  <form
                    className="max-w-sm space-y-3 rounded-2xl border border-white/10 bg-[#18181b] p-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = new FormData(e.currentTarget);
                      void open(pendingTarget, {
                        confirmPassword: String(form.get("confirmPassword") ?? ""),
                        code: totp ? String(form.get("code") ?? "") : undefined,
                      });
                    }}
                  >
                    <p className="text-[14px] text-white">
                      Confirm it's you to open <span className="font-mono">{pendingTarget.label}</span>
                    </p>
                    <p className="text-[12.5px] text-[#9a9aa1]">You won't be asked again for 15 minutes.</p>
                    <div className="terminal-dark-fields space-y-3">
                      <Field label="Your password">
                        <input
                          name="confirmPassword"
                          type="password"
                          autoComplete="current-password"
                          required
                          autoFocus
                          className={inputClass}
                        />
                      </Field>
                      {totp && (
                        <Field label="2FA code">
                          <input name="code" autoComplete="one-time-code" inputMode="numeric" required className={inputClass} />
                        </Field>
                      )}
                    </div>
                    <FormError message={error} />
                    <div className="flex gap-2">
                      <Button type="submit" busy={busyTarget !== null} className="!bg-accent hover:!bg-[#e04e1d]">
                        {busyTarget ? "Opening…" : "Open terminal"}
                      </Button>
                      <Button
                        type="button"
                        tone="light"
                        className="!border-white/15 !text-white hover:!bg-white/10"
                        onClick={() => {
                          setPendingTarget(null);
                          setError(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <label className="mb-4 flex items-center gap-2 rounded-xl border border-white/10 bg-[#18181b] px-3 focus-within:border-white/30">
                      <Search size={15} aria-hidden className="text-[#8a8a92]" />
                      <span className="sr-only">Filter servers and containers</span>
                      <input
                        ref={filterInput}
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        placeholder="Filter by name, address, project or image"
                        className="min-w-0 flex-1 bg-transparent py-2.5 text-[14px] text-white outline-none placeholder:text-[#6c6c73]"
                      />
                    </label>
                    {error && (
                      <p role="alert" className="mb-4 rounded-xl bg-[#ff6b6b]/15 px-4 py-3 text-[13.5px] text-[#ff8f8f]">
                        {error}
                      </p>
                    )}

                    <ul className="space-y-5">
                      {hostMatches && (
                        <li>
                          <TargetButton
                            icon={<Server size={18} aria-hidden />}
                            title="This server"
                            detail={hostLabel}
                            busy={busyTarget === "host"}
                            onClick={() => void open({ id: "host", label: hostLabel })}
                            featured
                          />
                        </li>
                      )}
                      {serverMatches.length > 0 && (
                        <li>
                          <h3 className="mb-2 px-1 text-[11px] font-medium tracking-wider text-[#8a8a92] uppercase">
                            Other servers
                          </h3>
                          <ul className="grid gap-2 sm:grid-cols-2">
                            {serverMatches.map((s) => (
                              <li key={s.uuid}>
                                <TargetButton
                                  icon={<Cloud size={16} aria-hidden />}
                                  title={s.name}
                                  detail={s.reachable === false ? `${s.address} · unreachable` : s.address}
                                  warn={s.reachable === false}
                                  busy={busyTarget === `server:${s.uuid}`}
                                  onClick={() => void open({ id: `server:${s.uuid}`, label: s.name })}
                                />
                              </li>
                            ))}
                          </ul>
                        </li>
                      )}
                      {servers === null && (
                        <li className="text-[13px] text-[#9a9aa1]">The deployment engine isn't reachable, so other servers can't be listed.</li>
                      )}
                      {containers === null && (
                        <li className="text-[13px] text-[#9a9aa1]">Docker isn't reachable, so containers can't be listed.</li>
                      )}
                      {groups.map(([project, items]) => (
                        <li key={project}>
                          <h3 className="mb-2 px-1 text-[11px] font-medium tracking-wider text-[#8a8a92] uppercase">{project}</h3>
                          <ul className="grid gap-2 sm:grid-cols-2">
                            {items.map((c) => (
                              <li key={c.id}>
                                <TargetButton
                                  icon={<Box size={16} aria-hidden />}
                                  title={c.name}
                                  detail={c.image}
                                  busy={busyTarget === c.id}
                                  onClick={() => void open({ id: c.id, label: c.name })}
                                />
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                      {containers !== null && groups.length === 0 && serverMatches.length === 0 && filter && !hostMatches && (
                        <li className="text-[13px] text-[#9a9aa1]">Nothing matches “{filter}”.</li>
                      )}
                    </ul>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* On-screen keys for phones and tablets */}
        {showingTerminal && keysVisible && (
          <div
            role="toolbar"
            aria-label="Extra keys"
            className="flex items-center gap-1.5 overflow-x-auto border-t border-white/[0.07] bg-[#18181b] px-2 py-2"
          >
            <button
              type="button"
              aria-pressed={ctrlArmed}
              // Keeps focus (and a phone's keyboard) in the terminal.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setCtrlArmed((on) => !on);
                handle()?.focus();
              }}
              className={`h-9 shrink-0 rounded-lg px-3 font-mono text-[13px] transition focus-visible:outline-2 focus-visible:outline-accent ${
                ctrlArmed ? "bg-accent text-white" : "bg-white/[0.08] text-[#e9e9ea] hover:bg-white/15"
              }`}
            >
              Ctrl
            </button>
            {KEYS.map((k) => (
              <button
                key={k.label}
                type="button"
                aria-label={k.aria}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pressKey(k.seq)}
                className="h-9 min-w-10 shrink-0 rounded-lg bg-white/[0.08] px-3 font-mono text-[13px] text-[#e9e9ea] transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-accent"
              >
                {k.label}
              </button>
            ))}
            {ctrlArmed && (
              <span className="shrink-0 pl-1 text-[12px] text-[#9a9aa1]">Now type a letter, e.g. C to stop a command</span>
            )}
          </div>
        )}

        {showingTerminal && active?.state.kind === "exited" && active.state.hostChanged && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-[#f5c451]/30 bg-[#f5c451]/10 px-4 py-3 text-[13px] text-[#f5d77a]">
            <span className="min-w-0 flex-1">
              {active.label} answered with a different identity than last time, so Bastion didn't log in. That's expected if
              you rebuilt or reinstalled it. If you didn't, someone may be intercepting the connection: don't continue.
            </span>
            <button
              type="button"
              onClick={() => void trustNewIdentity(active)}
              className="shrink-0 rounded-full border border-[#f5c451]/50 px-3 py-1.5 text-[12.5px] font-medium text-[#ffe39a] transition hover:bg-[#f5c451]/15 focus-visible:outline-2 focus-visible:outline-accent"
            >
              I rebuilt it: trust the new identity
            </button>
          </div>
        )}

        {/* Status bar */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.07] bg-[#141416] px-4 py-2 text-[12px] text-[#8a8a92]">
          {showingTerminal && active ? (
            <>
              <span className="inline-flex items-center gap-2 text-[#c9c9ce]">
                <span aria-hidden className={`size-1.5 rounded-full ${stateTone(active.state)}`} />
                {stateText(active.state)}
              </span>
              <span className="font-mono">{active.label}</span>
              {size && (
                <span className="font-mono" aria-label={`${size.cols} columns by ${size.rows} rows`}>
                  {size.cols}×{size.rows}
                </span>
              )}
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => shortcut("focus-mode")}
                aria-pressed={tabMovesFocus}
                className="rounded-md px-1.5 py-0.5 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
              >
                Tab {tabMovesFocus ? "moves focus" : "goes to terminal"}
                <span className="hidden sm:inline"> · Ctrl+Shift+M</span>
              </button>
              <button
                type="button"
                onClick={() => setScreenReader(!screenReader)}
                aria-pressed={screenReader}
                className="rounded-md px-1.5 py-0.5 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-accent"
              >
                Screen reader mode {screenReader ? "on" : "off"}
              </button>
            </>
          ) : (
            <span>
              {tabs.length === 0
                ? "No terminals open"
                : `${tabs.length} terminal${tabs.length === 1 ? "" : "s"} open`}
            </span>
          )}
        </div>
      </div>

      <p className="px-1 text-[12.5px] leading-relaxed text-muted">
        Commands on this server run as the panel's own user, which can use Docker but not sudo. On your other servers you
        sign in as the user set for them under Servers. A terminal keeps running if you
        leave the page and closes after 15 minutes with nobody watching. Opening one is recorded in the audit log.
      </p>

      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}

function TargetButton({
  icon,
  title,
  detail,
  onClick,
  busy,
  featured = false,
  warn = false,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  onClick: () => void;
  busy: boolean;
  featured?: boolean;
  warn?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`group flex w-full items-center gap-3 rounded-xl border text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 ${
        featured
          ? "border-accent/40 bg-accent/10 px-4 py-3.5 hover:border-accent hover:bg-accent/15"
          : "border-white/[0.08] bg-[#18181b] px-3.5 py-3 hover:border-white/25 hover:bg-[#1f1f23]"
      }`}
    >
      <span
        className={`grid shrink-0 place-items-center rounded-lg ${
          featured ? "size-9 bg-accent text-white" : "size-8 bg-white/[0.07] text-[#c9c9ce]"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-white ${featured ? "text-[15px] font-medium" : "font-mono text-[13px]"}`}>
          {title}
        </span>
        <span className={`block truncate font-mono text-[12px] ${warn ? "text-[#f5c451]" : "text-[#8a8a92]"}`}>{detail}</span>
      </span>
      <span className="shrink-0 text-[12px] text-[#8a8a92] transition group-hover:text-white">
        {busy ? "Opening…" : "Open"}
      </span>
    </button>
  );
}
