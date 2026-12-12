import "server-only";
import { request } from "node:http";
import { z } from "zod";
import { env } from "./env";

const API = "/v1.43";

function call(method: "GET" | "POST", path: string, timeoutMs = 8000): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { socketPath: env().DOCKER_SOCKET, path: `${API}${path}`, method, timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    req.on("timeout", () => req.destroy(new Error(`docker ${path} timed out`)));
    req.on("error", reject);
    req.end();
  });
}

const containerSchema = z.object({
  Id: z.string(),
  Names: z.array(z.string()),
  Image: z.string(),
  State: z.string(),
  Status: z.string(),
  Created: z.number(),
  Labels: z.record(z.string(), z.string()).nullable().default({}),
});

export type Container = {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  health: "healthy" | "unhealthy" | "starting" | null;
  project: string | null;
  service: string | null;
};

function healthOf(status: string): Container["health"] {
  if (status.includes("(healthy)")) return "healthy";
  if (status.includes("(unhealthy)")) return "unhealthy";
  if (status.includes("(health: starting)")) return "starting";
  return null;
}

export async function listContainers(): Promise<Container[]> {
  const res = await call("GET", "/containers/json?all=1");
  if (res.status !== 200) throw new Error(`docker list failed: ${res.status}`);
  const rows = z.array(containerSchema).parse(JSON.parse(res.body));
  return rows
    .map((c) => {
      const labels = c.Labels ?? {};
      return {
        id: c.Id,
        name: (c.Names[0] ?? c.Id.slice(0, 12)).replace(/^\//, ""),
        image: c.Image,
        state: c.State,
        status: c.Status,
        health: healthOf(c.Status),
        project: labels["com.docker.compose.project"] ?? null,
        service: labels["com.docker.compose.service"] ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const statsSchema = z.object({
  memory_stats: z.object({
    usage: z.number().optional(),
    stats: z.record(z.string(), z.number()).optional(),
  }),
});

export async function containerMemory(id: string): Promise<number | null> {
  try {
    const res = await call("GET", `/containers/${encodeURIComponent(id)}/stats?stream=false&one-shot=true`, 5000);
    if (res.status !== 200) return null;
    const { memory_stats: m } = statsSchema.parse(JSON.parse(res.body));
    if (m.usage === undefined) return null;
    // Same figure `docker stats` shows: usage minus reclaimable page cache.
    const cache = m.stats?.inactive_file ?? 0;
    return Math.max(0, m.usage - cache);
  } catch {
    return null;
  }
}

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;

export async function restartContainer(id: string): Promise<void> {
  if (!ID_PATTERN.test(id)) throw new Error("invalid container id");
  const res = await call("POST", `/containers/${encodeURIComponent(id)}/restart?t=10`, 60_000);
  if (res.status !== 204) throw new Error(`docker restart failed: ${res.status}`);
}
