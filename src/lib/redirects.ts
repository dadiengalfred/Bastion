import "server-only";
import { env } from "./env";

// Only send people back to the panel or a sibling subdomain, never off-site.
export function safeNext(next: string | null | undefined): string {
  if (!next) return "/";
  if (next.startsWith("/") && !next.startsWith("//")) return next;
  try {
    const url = new URL(next);
    const domain = env().PANEL_COOKIE_DOMAIN.replace(/^\./, "");
    const panelHost = new URL(env().PANEL_ORIGIN).host;
    const allowed =
      url.protocol === "https:" &&
      (url.host === panelHost || (domain !== "" && url.hostname.endsWith(`.${domain}`)));
    return allowed ? url.toString() : "/";
  } catch {
    return "/";
  }
}
