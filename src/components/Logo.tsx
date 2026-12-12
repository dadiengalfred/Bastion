export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#f05a28" />
      <path d="M10 22V12l6-3 6 3v10h-4v-5h-4v5z" fill="#fff" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2.5 rounded-full bg-card py-1.5 pr-5 pl-1.5 shadow-[0_1px_0_rgba(0,0,0,0.03)]">
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">Bastion</span>
    </div>
  );
}
