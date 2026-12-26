"use client";

import "@xterm/xterm/css/xterm.css";
import type { FitAddon } from "@xterm/addon-fit";
import type { SearchAddon } from "@xterm/addon-search";
import type { Terminal } from "@xterm/xterm";
import { useEffect, useRef } from "react";

export type ConnectionState =
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "reconnecting"; inSeconds: number }
  | { kind: "exited"; code: number | null; hostChanged?: boolean }
  | { kind: "closed"; reason: string };

export type TerminalHandle = {
  focus: () => void;
  send: (data: string) => void;
  copy: () => Promise<boolean>;
  paste: () => Promise<boolean>;
  clear: () => void;
  find: (query: string, backwards?: boolean) => boolean;
  clearFind: () => void;
  hasSelection: () => boolean;
};

export const TERMINAL_THEME = {
  background: "#0c0c0e",
  foreground: "#e9e9ea",
  cursor: "#f05a28",
  cursorAccent: "#0c0c0e",
  selectionBackground: "#f05a2855",
  selectionInactiveBackground: "#f05a2830",
  black: "#1c1c1f",
  red: "#ff6b6b",
  green: "#5fd38d",
  yellow: "#f5c451",
  blue: "#6aa8ff",
  magenta: "#d58cf5",
  cyan: "#56d4dd",
  white: "#d7d7da",
  brightBlack: "#6c6c73",
  brightRed: "#ff8f8f",
  brightGreen: "#86e6aa",
  brightYellow: "#ffd97a",
  brightBlue: "#94c1ff",
  brightMagenta: "#e3aefa",
  brightCyan: "#85e6ec",
  brightWhite: "#ffffff",
};

/** Ctrl+letter as the terminal expects it: the letter's position in the alphabet. */
export function ctrlOf(ch: string): string | null {
  const c = ch.toUpperCase().charCodeAt(0);
  if (ch.length === 1 && c >= 64 && c <= 95) return String.fromCharCode(c - 64);
  return null;
}

// ssh's warning when a server answers with a different identity than on its first login.
const HOST_CHANGED_TEXT = "REMOTE HOST IDENTIFICATION HAS CHANGED";

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function post(url: string, body: unknown): Promise<number> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.status;
  } catch {
    return 0;
  }
}

/**
 * One live terminal. Output arrives as server-sent events; keystrokes are batched and posted in
 * order. Stays mounted while its tab is hidden so the screen and scrollback survive tab switches.
 */
export function TerminalView({
  id,
  label,
  active,
  fontSize,
  screenReader,
  tabMovesFocus,
  ctrlArmed,
  onCtrlUsed,
  onState,
  onSize,
  onRegister,
  onShortcut,
}: {
  id: string;
  label: string;
  active: boolean;
  fontSize: number;
  screenReader: boolean;
  tabMovesFocus: boolean;
  ctrlArmed: boolean;
  onCtrlUsed: () => void;
  onState: (s: ConnectionState) => void;
  onSize: (cols: number, rows: number) => void;
  onRegister: (h: TerminalHandle | null) => void;
  onShortcut: (name: "find" | "focus-mode") => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const tabMode = useRef(tabMovesFocus);
  const ctrl = useRef(ctrlArmed);
  const cb = useRef({ onState, onSize, onRegister, onShortcut, onCtrlUsed });
  cb.current = { onState, onSize, onRegister, onShortcut, onCtrlUsed };
  tabMode.current = tabMovesFocus;
  ctrl.current = ctrlArmed;

  useEffect(() => {
    let disposed = false;
    let abort: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let queue = "";
    let sending = false;
    let ended = false;
    let hostChanged = false;
    let observer: ResizeObserver | null = null;

    async function flush() {
      if (sending || !queue || ended) return;
      sending = true;
      const data = queue;
      queue = "";
      const status = await post(`/api/terminal/${id}/input`, { data });
      sending = false;
      if (status === 410 || status === 404) return;
      if (queue) void flush();
    }
    const send = (data: string) => {
      queue += data;
      void flush();
    };

    async function connect(t: Terminal, attempt: number) {
      if (disposed || ended) return;
      abort = new AbortController();
      if (attempt === 0) cb.current.onState({ kind: "connecting" });
      let res: Response;
      try {
        res = await fetch(`/api/terminal/${id}/stream`, { signal: abort.signal, cache: "no-store" });
      } catch {
        return scheduleRetry(t, attempt);
      }
      if (res.status === 401) {
        ended = true;
        return cb.current.onState({ kind: "closed", reason: "You were signed out" });
      }
      if (!res.ok || !res.body) return scheduleRetry(t, attempt);

      // The server replays the screen on every connect, so start from a clean one.
      t.reset();
      cb.current.onState({ kind: "connected" });
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let cut = buffer.indexOf("\n\n");
          while (cut !== -1) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            cut = buffer.indexOf("\n\n");
            let event = "message";
            let data = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event: ")) event = line.slice(7);
              else if (line.startsWith("data: ")) data += line.slice(6);
            }
            if (event === "output") {
              const bytes = decodeBase64(data);
              if (!hostChanged && new TextDecoder().decode(bytes).includes(HOST_CHANGED_TEXT)) hostChanged = true;
              t.write(bytes);
            } else if (event === "exit") {
              ended = true;
              const code = data === "" ? null : Number(data);
              t.write(`\r\n\x1b[2m[${code === 0 ? "Session ended" : `Exited with code ${code ?? "?"}`}]\x1b[0m\r\n`);
              cb.current.onState({ kind: "exited", code, hostChanged });
              return;
            } else if (event === "gone") {
              ended = true;
              cb.current.onState({ kind: "closed", reason: "This terminal was closed on the server" });
              return;
            }
          }
        }
      } catch {
        // dropped connection; retried below
      }
      scheduleRetry(t, 0);
    }

    function scheduleRetry(t: Terminal, attempt: number) {
      if (disposed || ended) return;
      const wait = Math.min(10, 2 ** attempt);
      cb.current.onState({ kind: "reconnecting", inSeconds: wait });
      retry = setTimeout(() => void connect(t, attempt + 1), wait * 1000);
    }

    (async () => {
      const [{ Terminal }, { FitAddon }, { SearchAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-search"),
        import("@xterm/addon-web-links"),
      ]);
      await document.fonts?.ready;
      if (disposed || !host.current) return;
      const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim();
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const t = new Terminal({
        fontFamily: `${mono ? `${mono}, ` : ""}ui-monospace, SFMono-Regular, Menlo, monospace`,
        fontSize,
        lineHeight: 1.1,
        cursorBlink: !reduceMotion,
        cursorStyle: "bar",
        cursorWidth: 2,
        scrollback: 5000,
        allowProposedApi: true,
        screenReaderMode: screenReader,
        macOptionIsMeta: true,
        theme: TERMINAL_THEME,
      });
      const fitAddon = new FitAddon();
      const searchAddon = new SearchAddon();
      t.loadAddon(fitAddon);
      t.loadAddon(searchAddon);
      t.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, "_blank", "noopener,noreferrer")));
      t.open(host.current);
      t.textarea?.setAttribute("aria-label", `Terminal: ${label}`);
      term.current = t;
      fit.current = fitAddon;
      search.current = searchAddon;

      t.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        if (e.key === "Tab" && tabMode.current) return false;
        const mod = e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey;
        if (mod && e.code === "KeyC") {
          const text = t.getSelection();
          if (text) void navigator.clipboard?.writeText(text);
          return false;
        }
        if (mod && e.code === "KeyV") {
          void navigator.clipboard?.readText().then((text) => text && t.paste(text));
          return false;
        }
        if (mod && e.code === "KeyF") {
          cb.current.onShortcut("find");
          return false;
        }
        if (mod && e.code === "KeyM") {
          cb.current.onShortcut("focus-mode");
          return false;
        }
        return true;
      });
      // The on-screen Ctrl key also applies to the next letter from a phone's own keyboard.
      t.onData((data) => {
        const control = ctrl.current ? ctrlOf(data) : null;
        if (control) {
          ctrl.current = false;
          cb.current.onCtrlUsed();
          return send(control);
        }
        send(data);
      });
      t.onBinary(send);
      t.onResize(({ cols, rows }) => {
        cb.current.onSize(cols, rows);
        void post(`/api/terminal/${id}/resize`, { cols, rows });
      });

      cb.current.onRegister({
        focus: () => t.focus(),
        send: (data) => {
          send(data);
          t.focus();
        },
        copy: async () => {
          const text = t.getSelection();
          if (!text || !navigator.clipboard) return false;
          await navigator.clipboard.writeText(text);
          return true;
        },
        paste: async () => {
          const text = await navigator.clipboard?.readText().catch(() => "");
          if (!text) return false;
          t.paste(text);
          t.focus();
          return true;
        },
        clear: () => {
          t.clear();
          t.focus();
        },
        find: (query, backwards) =>
          backwards
            ? searchAddon.findPrevious(query, { caseSensitive: false })
            : searchAddon.findNext(query, { caseSensitive: false }),
        clearFind: () => {
          searchAddon.clearDecorations();
          t.clearSelection();
        },
        hasSelection: () => t.hasSelection(),
      });

      let pending: ReturnType<typeof setTimeout> | null = null;
      observer = new ResizeObserver(() => {
        if (pending) clearTimeout(pending);
        pending = setTimeout(() => {
          if (host.current && host.current.offsetParent !== null) fitAddon.fit();
        }, 60);
      });
      observer.observe(host.current);
      // The renderer measures its cells on the first frame; fitting earlier is a no-op.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (disposed) return;
      if (host.current?.offsetParent !== null) fitAddon.fit();
      cb.current.onSize(t.cols, t.rows);
      void post(`/api/terminal/${id}/resize`, { cols: t.cols, rows: t.rows });
      void connect(t, 0);
    })();

    return () => {
      disposed = true;
      abort?.abort();
      if (retry) clearTimeout(retry);
      observer?.disconnect();
      cb.current.onRegister(null);
      term.current?.dispose();
      term.current = null;
    };
    // The terminal is built once per id; option changes are applied in the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const t = term.current;
    if (!t) return;
    t.options.fontSize = fontSize;
    if (active) fit.current?.fit();
  }, [fontSize, active]);

  useEffect(() => {
    if (term.current) term.current.options.screenReaderMode = screenReader;
  }, [screenReader]);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      fit.current?.fit();
      term.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return <div ref={host} className="terminal-host h-full w-full" />;
}
