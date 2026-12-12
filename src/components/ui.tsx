export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-[20px] bg-card p-5 ${className}`}>{children}</section>;
}

export function CardTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[17px] font-medium tracking-tight">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[34px] leading-tight font-medium tracking-tight">{title}</h1>
        <p className="mt-1 text-[15px] text-muted">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

type Tone = "good" | "warn" | "bad" | "neutral";

const toneClasses: Record<Tone, string> = {
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  neutral: "bg-frame text-muted",
};

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[12px] font-medium ${toneClasses[tone]}`}>
      {children}
    </span>
  );
}

export function StatusDot({ tone, label }: { tone: Tone; label: string }) {
  const dot = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", neutral: "bg-muted" }[tone];
  return (
    <span className="inline-flex items-center gap-2 text-[14px]">
      <span className={`size-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

export function Meter({ value, accent = false }: { value: number; accent?: boolean }) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div className={`h-3.5 w-full overflow-hidden rounded-full ${accent ? "bg-white/25" : "track"}`}>
      <div
        className={`h-full rounded-full ${accent ? "bg-white" : "bg-accent"}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return <p className="rounded-xl bg-bad-soft px-4 py-3 text-[14px] text-bad">{message}</p>;
}
