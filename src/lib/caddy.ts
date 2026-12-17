// Pure: renders one Caddy site file. Every hostname is checked before it gets here.
export type Redirect = { from: string; to: string };

export function caddySite(
  hosts: string[],
  hostPort: number,
  opts: { panelUpstream: string | null; redirects?: Redirect[] },
): string {
  const { panelUpstream, redirects = [] } = opts;
  return [
    "# Managed by Bastion. Changes here are overwritten on the next deploy.",
    `${hosts.join(", ")} {`,
    "\tencode zstd gzip",
    '\theader Strict-Transport-Security "max-age=31536000"',
    "\theader -Server",
    // Database studios: every request must carry a live panel session with studio access.
    ...(panelUpstream
      ? [
          `\tforward_auth ${panelUpstream} {`,
          "\t\turi /api/auth/verify",
          "\t}",
          // The studio never needs the panel's own session cookie, so it never sees it.
          `\treverse_proxy 127.0.0.1:${hostPort} {`,
          '\t\theader_up Cookie "bastion_(session|mfa)=[^;]*;?\\s*" ""',
          "\t}",
        ]
      : [`\treverse_proxy 127.0.0.1:${hostPort}`]),
    "}",
    ...redirects.flatMap((r) => ["", `${r.from} {`, `\tredir https://${r.to}{uri} 308`, "}"]),
    "",
  ].join("\n");
}
