# Plan: email hosting (mailboxes, webmail, IMAP)

Status: plan only, nothing built. Phases 1 (SMTP for apps) and 2 (alerts) are done.

## What customers expect

cPanel users expect `you@yourdomain.com` mailboxes they can open in Gmail, Outlook or a phone, plus
webmail in the browser, forwarders and a spam filter. That's the feature that makes Bastion a
real cPanel replacement for agencies hosting client sites.

## The hard part is delivery, not software

The software is solved. Getting mail **into the inbox** is not:

- **Port 25 outbound** is blocked by many VPS providers (Contabo opens it on request; Hetzner,
  DigitalOcean and AWS block it for new accounts). The installer must test it and say so plainly.
- **IP reputation.** A fresh VPS IP is often on blocklists (Spamhaus, UCEPROTECT). We check the
  big lists on install and in the Security center.
- **DNS has to be exactly right:** MX, SPF, DKIM (2048-bit key we generate), DMARC and the PTR
  (reverse DNS, set in the VPS provider's panel, not ours). One mistake and Gmail rejects the mail.
- **Outbound through a relay by default.** Mailboxes receive directly, but sending goes through
  the SMTP provider from phase 1 (Resend, Brevo, SES…) unless the server passes all the checks
  above. This one decision avoids most "my mail goes to spam" support tickets.

## Software (all in Docker, like the databases)

| Piece | Choice | Why |
| --- | --- | --- |
| SMTP + IMAP + filters | **Stalwart Mail Server** (one Rust binary) | SMTP, IMAP, JMAP, DKIM, spam filter and an admin API in one container. The classic Postfix + Dovecot + Rspamd stack is three services and three configs. |
| Webmail | **Roundcube** (or SnappyMail, which is lighter) | Familiar to cPanel users. Runs as a normal Bastion service behind the panel's domain routing. |
| TLS | Same certificates as domain routing (Let's Encrypt) | IMAP/SMTP clients need valid certs on `mail.yourdomain.com`. |

Fallback if Stalwart's licence or API turns out to be a problem: docker-mailserver (Postfix,
Dovecot and Rspamd in one image).

## What the panel does

1. **Domain setup:** add a domain, generate DKIM, then show the exact DNS records with a
   **Check DNS** button that resolves each one and marks it green or red. This screen matters
   more than any other.
2. **Mailboxes:** create, delete, set a password, set a quota, show usage. Passwords use the same
   rules as panel users.
3. **Forwarders and aliases**, plus a catch-all toggle.
4. **Webmail link** per domain (`webmail.yourdomain.com`), auto-routed.
5. **Client settings card** (IMAP/SMTP host, ports, security) with a copy button, and an
   autoconfig/autodiscover record so phones fill it in themselves.
6. **Deliverability check:** port 25 open, PTR matches, IP not on blocklists, and a test message to
   a mail-tester style address. Shown in the Security center score.
7. **Alerts (phase 2 reuse):** a mailbox nearly full, the queue growing, the IP blocklisted.

## Security

- Mailbox passwords hashed (Stalwart stores them; the panel never keeps them).
- Failed IMAP/SMTP logins feed the same lockout and alert logic as panel sign-ins.
- Rate limits on outbound mail per mailbox, so a stolen password can't send 50,000 spam
  messages and get the IP blocklisted.
- Admin API on the internal Docker network only, never published.

## Order of work (about 2 to 3 weeks)

1. Port 25 and blocklist checker, plus a DNS record checker (useful on its own, ships first).
2. Stalwart container managed like a database: install, start/stop, backups of the mail volume.
3. Domains + DKIM + the DNS screen.
4. Mailboxes, forwarders, quotas.
5. Webmail as a one-click service.
6. Deliverability panel and alerts.

## Licence pricing note

Email hosting is the feature agencies pay for. It's a good line between the cheaper "Solo"
licence (SMTP and alerts only) and the "Agency" licence (mailboxes for client domains).
