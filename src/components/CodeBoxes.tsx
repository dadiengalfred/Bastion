"use client";

import { Fragment, useEffect, useRef, useState } from "react";

type Props = {
  /** Characters per group, e.g. [6] for an authenticator code or [4, 4, 4] for a recovery code. */
  groups: number[];
  kind: "digits" | "alnum";
  name: string;
  autoFocus?: boolean;
  /** Called once every box is filled, with the formatted value (groups joined by dashes). */
  onComplete?: (value: string) => void;
  disabled?: boolean;
};

/**
 * One box per character. Typing moves forward, Backspace moves back, and pasting anything
 * (a code with or without dashes, or the whole list of recovery codes) fills the boxes from the
 * first one, using the first code it finds.
 */
export function CodeBoxes({ groups, kind, name, autoFocus, onComplete, disabled }: Props) {
  const total = groups.reduce((a, b) => a + b, 0);
  const [chars, setChars] = useState<string[]>(() => Array(total).fill(""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const completed = useRef(false);
  const allowed = kind === "digits" ? /[0-9]/ : /[a-z0-9]/;

  const clean = (text: string) => [...text.toLowerCase()].filter((c) => allowed.test(c));

  const format = (list: string[]) => {
    const parts: string[] = [];
    let i = 0;
    for (const size of groups) {
      parts.push(list.slice(i, i + size).join(""));
      i += size;
    }
    return parts.join("-");
  };

  useEffect(() => {
    const full = chars.every((c) => c !== "");
    if (full && !completed.current) {
      completed.current = true;
      onComplete?.(format(chars));
    }
    if (!full) completed.current = false;
    // `format` and `onComplete` only depend on props that don't change while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chars]);

  const focus = (i: number) => refs.current[Math.max(0, Math.min(total - 1, i))]?.focus();

  function fill(from: number, text: string) {
    // "123 456" is one code; "abcd-efgh-ijkl mnop-qrst-uvwx" (the whole saved list) is several,
    // so use the first one. A full code always starts at box one.
    const whole = clean(text);
    const first = clean(text.trim().split(/\s+/)[0] ?? "");
    const pasted = (whole.length === total || first.length !== total ? whole : first).slice(0, total);
    if (!pasted.length) return;
    const start = pasted.length === total ? 0 : from;
    setChars((prev) => {
      const next = [...prev];
      pasted.forEach((c, k) => {
        if (start + k < total) next[start + k] = c;
      });
      return next;
    });
    focus(Math.min(total - 1, start + pasted.length));
  }

  function onKeyDown(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      e.preventDefault();
      setChars((prev) => {
        const next = [...prev];
        if (next[i]) next[i] = "";
        else if (i > 0) {
          next[i - 1] = "";
          focus(i - 1);
        }
        return next;
      });
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      focus(i + 1);
    }
  }

  function onChange(i: number, value: string) {
    // Mobile keyboards and autofill can drop several characters into one box at once.
    const typed = value.length === 2 && chars[i] && value.includes(chars[i] ?? "") ? value.replace(chars[i] ?? "", "") : value;
    if (typed.length > 1) return fill(i, typed);
    const c = clean(typed)[0];
    if (!c) return;
    setChars((prev) => {
      const next = [...prev];
      next[i] = c;
      return next;
    });
    focus(i + 1);
  }

  let index = 0;
  return (
    <div className="flex items-center justify-between gap-1.5">
      <input type="hidden" name={name} value={format(chars)} />
      {groups.map((size, g) => (
        <Fragment key={g}>
          {g > 0 && <span className="text-muted">–</span>}
          <div className={`flex flex-1 ${total > 8 ? "gap-1" : "gap-2"}`}>
            {Array.from({ length: size }, () => {
              const i = index++;
              return (
                <input
                  key={i}
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                  value={chars[i]}
                  onChange={(e) => onChange(i, e.target.value)}
                  onKeyDown={(e) => onKeyDown(i, e)}
                  onPaste={(e) => {
                    e.preventDefault();
                    fill(i, e.clipboardData.getData("text"));
                  }}
                  onFocus={(e) => e.target.select()}
                  autoFocus={autoFocus && i === 0}
                  disabled={disabled}
                  inputMode={kind === "digits" ? "numeric" : "text"}
                  autoComplete={i === 0 ? "one-time-code" : "off"}
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-label={`Character ${i + 1} of ${total}`}
                  className={`h-12 w-full min-w-0 rounded-lg border-2 bg-card text-center font-mono font-medium outline-none transition focus:border-ink ${total > 8 ? "text-[15px]" : "text-[20px]"} ${chars[i] ? "border-ink/40" : "border-line"}`}
                />
              );
            })}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
