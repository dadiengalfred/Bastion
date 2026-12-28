<p align="center"><img alt="Bastion" src="public/favicon-local.svg" width="72"></p>

<h1 align="center">Bastion</h1>

<p align="center">One place to run the Linux servers you own.</p>

Bastion is a self-hosted control panel. Connect a VPS from any provider with one command, then
deploy apps, sites and databases from Git or a template, with domains and HTTPS. Watch them, back
them up and fix them without living in a terminal. Your servers stay with your provider, on your
account.

- **Machines**: CPU, memory and disk, updates, the firewall and SSH access.
- **Services and projects**: deploys from Git or a template, domains and HTTPS, test copies.
- **Backups, monitors and logs**: scheduled backups, uptime checks with alerts, status pages.
- **Workflows**: steps on a schedule, on a push or by hand.
- **Teams**: members, roles, two-factor sign-in and an activity log.
- **AI and the API**: an MCP server and an API for your own tools and assistants.

## Install

You need a Linux server with 2 CPUs, 4 GB of memory and 20 GB of disk, and ports 80, 443 and 8443
open. On the server, as root:

```sh
curl -fsSL https://raw.githubusercontent.com/dadiengalfred/Bastion/main/scripts/bastion/install.sh | bash -s -- --domain=panel.example.com --email=you@example.com
```

The domain's A record must point at the server. Leave `--domain` out and the panel answers on a
name made from the server's address (like `bastion.203-0-113-10.sslip.io`).

The installer builds Bastion from this repository on the server, runs it in Docker from
`/opt/serveros`, and prints a setup code. Open the panel, enter the code, and it walks you through
email and your first account.

To update, run the same command again. Settings and data are kept, and a backup is made first.
On the server, `bastion help` lists the panel's commands (`bastion setup-code`, `bastion backup`,
`bastion logs web`, and so on).

## Connecting servers

Open **Machines › Connect machine** and run the command it shows on the server you want to add.
Each server runs `serverosd`, the open source daemon from the ServerOS project
([serveroshq/daemon](https://github.com/serveroshq/daemon), AGPL-3.0), unmodified. It connects out
to your panel on port 8443, so nothing has to be open on the server itself. The daemon and its
signed updates are downloaded from ServerOS's release server.

## What Bastion sends

Nothing about you. The anonymous daily usage ping that upstream sends is off. The panel does check
ServerOS's release feed once an hour for new daemon versions, so it can offer your servers updates.

## Development

You need PHP 8.4, Composer, Node 22 and npm.

```sh
composer setup   # install, .env, key, migrate, build
composer dev     # the panel, queue worker, logs and Vite together
```

[docs/self-hosting.md](docs/self-hosting.md) covers the rest of running it yourself.

## Built on the ServerOS panel

Bastion is a fork of the [ServerOS panel](https://github.com/serveroshq/panel). It is not made,
endorsed or supported by ServerOS Cloud Ltd; please don't take Bastion questions to them.
`scripts/bastion/rebrand.py` applies Bastion's name, links and look on top of the upstream code and
can be run again after pulling upstream changes. See [NOTICE.md](NOTICE.md).

## License

[GNU Affero General Public License v3.0](LICENSE). Copyright © 2026 ServerOS Cloud Ltd, with
modifications by the Bastion contributors. If you run a changed version for other people over a
network, the licence requires you to offer them its source.
