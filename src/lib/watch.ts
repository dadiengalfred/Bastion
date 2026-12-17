import "server-only";
import { alert, panel, serverName } from "./alerts";
import { activeDeployment, appState, listApps } from "./apps";
import { type ContainerState, docker } from "./cli";
import { databaseState, listDatabases } from "./databases";
import { db } from "./db";
import { checkAllDomains } from "./domains";

const EVERY_MS = 60_000;
// Two bad checks in a row before alerting, so a restart or a slow health check doesn't page anyone.
const BAD_CHECKS = 2;

type Track = { bad: number; alerted: boolean };
const g = globalThis as unknown as { bastionWatch?: { timer: NodeJS.Timeout; tracks: Map<string, Track> } };

const isBad = (s: ContainerState | null) => !s || !s.running || s.health === "unhealthy";

/** Was the last thing done to it a deliberate stop from the panel? Then it's meant to be down. */
function stoppedOnPurpose(kind: "app" | "database", name: string): boolean {
  const r = db()
    .prepare("SELECT action FROM audit WHERE target = ? AND action IN (?, ?, ?, ?) AND ok = 1 ORDER BY id DESC LIMIT 1")
    .get(name, `${kind}.stop`, `${kind}.start`, `${kind}.restart`, kind === "app" ? "app.deployed" : "database.ready") as
    | { action: string }
    | undefined;
  return r?.action === `${kind}.stop`;
}

const DOCKER_KEY = "docker";

async function check(tracks: Map<string, Track>): Promise<void> {
  // With Docker itself down every container looks missing: send one alert about Docker, not one per app.
  const ping = await docker(["info", "--format", "{{.ServerVersion}}"], { timeoutMs: 15_000 }).catch(() => null);
  const dockerTrack = tracks.get(DOCKER_KEY) ?? { bad: 0, alerted: false };
  tracks.set(DOCKER_KEY, dockerTrack);
  if (!ping || ping.code !== 0) {
    dockerTrack.bad += 1;
    if (dockerTrack.bad >= BAD_CHECKS && !dockerTrack.alerted) {
      dockerTrack.alerted = true;
      await alert("service_down", "Docker isn't responding", {
        heading: "Docker isn't responding",
        intro: "Bastion can't reach Docker, so every database and service on this server may be down. Check it with `systemctl status docker` on the server.",
        tone: "bad",
        rows: [
          ["Server", serverName()],
          ["Noticed", new Date().toUTCString()],
        ],
      }, { dedupe: "down:docker" });
    }
    return;
  }
  if (dockerTrack.alerted) {
    await alert("service_down", "Docker is back", {
      heading: "Docker is responding again",
      intro: "Bastion can reach Docker again. Anything still down gets its own email.",
      tone: "good",
      rows: [["Recovered", new Date().toUTCString()]],
    }, { dedupe: "up:docker" });
  }
  dockerTrack.bad = 0;
  dockerTrack.alerted = false;
  const targets: { key: string; kind: "app" | "database"; name: string; label: string; state: () => Promise<ContainerState | null> }[] = [];
  for (const d of listDatabases()) {
    targets.push({ key: `db:${d.name}`, kind: "database", name: d.name, label: `Database ${d.name}`, state: () => databaseState(d) });
  }
  for (const app of listApps()) {
    if (!app.currentDeployment || activeDeployment(app)) continue;
    targets.push({ key: `app:${app.name}`, kind: "app", name: app.name, label: `Service ${app.name}`, state: () => appState(app) });
  }

  const seen = new Set<string>();
  for (const t of targets) {
    seen.add(t.key);
    const track = tracks.get(t.key) ?? { bad: 0, alerted: false };
    tracks.set(t.key, track);
    const state = await t.state().catch(() => null);
    if (isBad(state) && !stoppedOnPurpose(t.kind, t.name)) {
      track.bad += 1;
      if (track.bad >= BAD_CHECKS && !track.alerted) {
        track.alerted = true;
        const why = !state ? "its container is missing" : !state.running ? `it is ${state.status}` : "its health check is failing";
        await alert("service_down", `${t.label} is down`, {
          heading: `${t.label} is down`,
          intro: `Bastion noticed ${why}. You'll get another email when it recovers.`,
          tone: "bad",
          rows: [
            ["What", t.label],
            ["State", state ? `${state.status}${state.health ? `, ${state.health}` : ""}` : "missing"],
            ["Server", serverName()],
            ["Noticed", new Date().toUTCString()],
          ],
          button: { label: "Open the panel", url: panel(`${t.kind === "app" ? "/services/" : "/databases/"}${encodeURIComponent(t.name)}`) },
        }, { dedupe: `down:${t.key}` });
      }
    } else {
      if (track.alerted && !isBad(state)) {
        await alert("service_down", `${t.label} recovered`, {
          heading: `${t.label} is back`,
          intro: "It's running and healthy again.",
          tone: "good",
          rows: [
            ["What", t.label],
            ["Recovered", new Date().toUTCString()],
          ],
        }, { dedupe: `up:${t.key}` });
      }
      track.bad = 0;
      track.alerted = false;
    }
  }
  for (const key of tracks.keys()) if (key !== DOCKER_KEY && !seen.has(key)) tracks.delete(key);
}

/** Starts the once-a-minute health watch. Safe to call more than once. */
export function startWatch(): void {
  if (g.bastionWatch) return;
  const tracks = new Map<string, Track>();
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    check(tracks)
      .then(() => checkAllDomains())
      .catch((error: unknown) => console.error("watch failed", error))
      .finally(() => {
        running = false;
      });
  }, EVERY_MS);
  timer.unref();
  g.bastionWatch = { timer, tracks };
}
