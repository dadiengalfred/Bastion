# Bastion

A small control panel for one self-hosted server: server health, Docker containers, and the
databases running on it (self-hosted Supabase for now, with the real Supabase Studio behind the
panel login).

Next.js 16 (App Router), Tailwind 4, `postgres`, `zod`. The panel's own state (users, sessions,
audit log, settings) lives in SQLite through Node's built-in `node:sqlite`, in
`/var/lib/bastion/bastion.db`, so there is no extra database server to run or secure.

## Security features

- **Panel users and roles:** owner, admin, operator, viewer. Admins manage only roles below
  them; only owners create owners or change protected services. The last enabled owner can't be
  removed. Defined in `src/lib/permissions.ts`.
- **Two-factor sign-in:** authenticator-app codes (RFC 6238) with ten one-time recovery codes.
  Secrets are AES-256-GCM encrypted at rest, codes can't be replayed, and 2FA guesses are
  rate-limited per account as well as per IP.
- **Server-side sessions:** the cookie holds a random id and the database only its hash. Sessions
  end after 2 hours idle or 12 hours total, and can be revoked from the Security center. Changing a
  password or turning on 2FA signs out every other device. Disabling a user kills their sessions.
- **Re-confirmation for sensitive changes:** creating or changing users, turning off 2FA and
  changing protected services all require the password (and a 2FA code when it's on), even inside
  a valid session.
- **Protected services:** compose projects the panel will never restart, whoever asks (default:
  the Supabase project plus `BASTION_PROTECTED_PROJECTS`).
- **Audit log:** every sign-in, failure and change, with who, what and the source IP.
- **Security score:** a live checklist in the Security center.
- **Studio access** needs a live session with the admin role or above.

### Locked out?

On your own machine, `./deploy/set-password.sh <username> [--reset-2fa]` sets a new password over
SSH. On the server itself:
`echo 'new password' | sudo -u ops node scripts/reset-account.mts <username> --reset-2fa`.
Both create the account as an owner if it doesn't exist.

## How it is put together on the server

| Address | What | Who can reach it |
| --- | --- | --- |
| `https://panel.<host>` | This app (`127.0.0.1:3000`, systemd `bastion`, runs as user `ops`) | Anyone, login required |
| `https://studio.<host>` | Supabase Studio via the Supabase gateway (`127.0.0.1:8000`) | Only with a panel session (Caddy `forward_auth`) |
| `https://api.<host>` | Supabase API paths only (`/rest/v1`, `/auth/v1`, `/storage/v1`, …) | Apps, with Supabase keys |
| `127.0.0.1:5432` / `6543` | Postgres through the Supabase pooler | The server only |

- Caddy (`/etc/caddy/Caddyfile`, from `deploy/Caddyfile.template`) is the only public entry point
  and handles HTTPS. Every Docker port is bound to `127.0.0.1`, because Docker publishes ports
  around `ufw`.
- One login covers the panel and Studio: the session cookie is set on the parent domain, and
  Caddy adds Studio's gateway credentials itself.
- Supabase lives in `/opt/supabase` (official self-hosting files, release in `.supabase-version`).
  Its secrets are in `/opt/supabase/.env` and never leave the box.
- Panel config is in `/etc/bastion/bastion.env` (root:ops, 640).
- Daily database dump at 03:30 into `/root/backups`, kept 14 days (`/usr/local/bin/backup-supabase`).
- The box itself: SSH keys only, `ufw` allows 22/80/443, `fail2ban` on SSH, unattended security
  updates, no mail server.

Security notes: the panel can restart containers through the Docker socket, which is
root-equivalent, so the login is the real boundary (see Security features). Logins are
rate-limited (5 failures per IP per 15 minutes), passwords are scrypt-hashed, cookies are
HttpOnly, Secure and SameSite, and every state-changing request must come from the panel's own
origin. `PANEL_USERNAME` and `PANEL_PASSWORD_HASH` only seed the first owner; after that, accounts
live in the panel database.

## Custom domains

Each service has a built-in address (`<name>.<BASTION_APPS_DOMAIN>`) and can take any number of
your own domains from its page, much like Vercel:

- Add `shop.com` and the panel shows the record to set: an `A` record to the server for a root
  domain, a `CNAME` to `BASTION_APPS_DOMAIN` for a subdomain. Ticking the box also adds
  `www.shop.com`, redirecting to `shop.com`.
- DNS is checked through 1.1.1.1 and 8.8.8.8 every minute until it's right. The panel says what's
  wrong in plain words: no record yet, pointing at another IP, a stray AAAA record, or Cloudflare's
  orange-cloud proxy.
- Only once DNS points here is the domain added to Caddy, which then fetches the Let's Encrypt
  certificate. The panel checks for a trusted certificate and shows "HTTPS ready".
- Any domain can redirect (308) to another of the same service, and any working one can be the
  primary address.
- A domain that once verified stays routed even if a later check fails, so a DNS blip never takes
  a live site down. Hosts already served by other sites in the Caddy config are refused.

`BASTION_PUBLIC_IP` overrides the server IP used for the check (by default it's whatever the
panel's own hostname resolves to).

## Develop

```bash
pnpm install
cp .env.example .env.local   # fill it in; escape each $ in the hash as \$
pnpm dev
pnpm check                   # typecheck + unit tests
```

To see real data locally, tunnel the server's pooler and Docker socket and point `.env.local` at
them:

```bash
ssh -N -L 15432:127.0.0.1:5432 -L /tmp/vps-docker.sock:/var/run/docker.sock vps
```

## Deploy

One-time, on a fresh server that already runs Supabase in `/opt/supabase`:

```bash
rsync -az --exclude node_modules --exclude .next ./ vps:/opt/bastion/
echo 'new-password' | pnpm hash-password            # copy the hash
ssh vps "bash /opt/bastion/deploy/setup-server.sh <host> <username> '<hash>'"
./deploy/deploy.sh
```

After that, `./deploy/deploy.sh` ships the working tree, builds on the server and restarts the
service.

To change the password: hash a new one, replace `PANEL_PASSWORD_HASH` in
`/etc/bastion/bastion.env`, then `systemctl restart bastion`. Changing `PANEL_SESSION_SECRET` the
same way signs everyone out.
