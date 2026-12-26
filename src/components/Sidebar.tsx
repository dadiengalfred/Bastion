"use client";

import { Bell, Boxes, Database, GitBranch, LayoutGrid, Mail, Rocket, ScrollText, Server, ShieldCheck, SquareTerminal, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; icon: React.ReactNode; dot?: "good" | "warn" | "bad" };

function NavLink({ item, nested = false, section = false }: { item: Item; nested?: boolean; section?: boolean }) {
  const pathname = usePathname();
  // A section link stays highlighted on its detail pages too (e.g. /databases/shop-db).
  const active =
    item.href === "/" ? pathname === "/" : pathname === item.href || (section && pathname.startsWith(`${item.href}/`));
  return (
    <Link
      href={item.href}
      className={[
        "flex items-center gap-3 rounded-full px-4 py-2.5 text-[14px] transition",
        nested ? "ml-4" : "",
        active ? "bg-ink text-white" : "text-ink hover:bg-frame",
      ].join(" ")}
    >
      {item.icon}
      <span className="flex-1">{item.label}</span>
      {item.dot && (
        <span
          className={`size-2 rounded-full ${
            item.dot === "good" ? "bg-good" : item.dot === "warn" ? "bg-warn" : "bg-bad"
          }`}
        />
      )}
    </Link>
  );
}

export function Sidebar({
  canManageUsers,
  canReadAudit,
  canManageMail,
  showServers,
  showNotifications,
  showSources,
  showTerminal,
  mailDot,
  securityDot,
}: {
  canManageUsers: boolean;
  canReadAudit: boolean;
  canManageMail: boolean;
  showServers?: boolean;
  showNotifications?: boolean;
  showSources?: boolean;
  showTerminal?: boolean;
  mailDot?: "good" | "warn" | "bad";
  securityDot: "good" | "warn" | "bad";
}) {
  return (
    <nav className="flex flex-col gap-6 rounded-[20px] bg-card p-3">
      <div className="space-y-1">
        <p className="px-4 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Server</p>
        <NavLink item={{ href: "/", label: "Overview", icon: <LayoutGrid size={17} /> }} />
        <NavLink item={{ href: "/containers", label: "Containers", icon: <Boxes size={17} /> }} />
        {showServers && <NavLink section item={{ href: "/servers", label: "Servers", icon: <Server size={17} /> }} />}
        {showTerminal && <NavLink item={{ href: "/terminal", label: "Terminal", icon: <SquareTerminal size={17} /> }} />}
        {showNotifications && <NavLink item={{ href: "/notifications", label: "Notifications", icon: <Bell size={17} /> }} />}
      </div>
      <div className="space-y-1">
        <p className="px-4 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Apps</p>
        <NavLink section item={{ href: "/services", label: "Services", icon: <Rocket size={17} /> }} />
        {showSources && <NavLink item={{ href: "/sources", label: "Git sources", icon: <GitBranch size={17} /> }} />}
      </div>
      <div className="space-y-1">
        <p className="px-4 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Databases</p>
        <NavLink section item={{ href: "/databases", label: "Databases", icon: <Database size={17} /> }} />
      </div>
      {canManageMail && (
        <div className="space-y-1">
          <p className="px-4 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Email</p>
          <NavLink item={{ href: "/email", label: "Email", icon: <Mail size={17} />, dot: mailDot }} />
        </div>
      )}
      <div className="space-y-1">
        <p className="px-4 pt-2 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Security</p>
        <NavLink item={{ href: "/security", label: "Security center", icon: <ShieldCheck size={17} />, dot: securityDot }} />
        {canManageUsers && <NavLink item={{ href: "/security/users", label: "Users", icon: <Users size={17} /> }} />}
        {canReadAudit && <NavLink item={{ href: "/security/audit", label: "Audit log", icon: <ScrollText size={17} /> }} />}
      </div>
    </nav>
  );
}

export function SupabaseMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M13.5 2 4 14h7.5L10.5 22 20 10h-7.5z" fill="#3ecf8e" />
    </svg>
  );
}
