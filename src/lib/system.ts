import "server-only";
import { readFile, statfs } from "node:fs/promises";
import os from "node:os";

export type SystemStats = {
  hostname: string;
  platform: string;
  kernel: string;
  cores: number;
  cpuPercent: number;
  load: [number, number, number];
  memTotal: number;
  memUsed: number;
  swapTotal: number;
  swapUsed: number;
  diskTotal: number;
  diskUsed: number;
  uptimeSeconds: number;
};

async function cpuTimes(): Promise<{ idle: number; total: number } | null> {
  try {
    const line = (await readFile("/proc/stat", "utf8")).split("\n")[0] ?? "";
    const nums = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = (nums[3] ?? 0) + (nums[4] ?? 0);
    return { idle, total: nums.reduce((a, b) => a + b, 0) };
  } catch {
    return null;
  }
}

async function cpuPercent(): Promise<number> {
  const a = await cpuTimes();
  if (!a) return 0;
  await new Promise((r) => setTimeout(r, 250));
  const b = await cpuTimes();
  if (!b || b.total === a.total) return 0;
  return Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 1000) / 10;
}

async function meminfo(): Promise<Record<string, number>> {
  try {
    const out: Record<string, number> = {};
    for (const line of (await readFile("/proc/meminfo", "utf8")).split("\n")) {
      const m = /^(\w+):\s+(\d+)/.exec(line);
      if (m?.[1] && m[2]) out[m[1]] = Number(m[2]) * 1024;
    }
    return out;
  } catch {
    return {};
  }
}

async function prettyOs(): Promise<string> {
  try {
    const text = await readFile("/etc/os-release", "utf8");
    return /^PRETTY_NAME="?([^"\n]+)"?/m.exec(text)?.[1] ?? os.type();
  } catch {
    return `${os.type()} ${os.release()}`;
  }
}

export async function systemStats(): Promise<SystemStats> {
  const [cpu, mem, disk, platform] = await Promise.all([cpuPercent(), meminfo(), statfs("/"), prettyOs()]);
  const memTotal = mem.MemTotal ?? os.totalmem();
  const memAvailable = mem.MemAvailable ?? os.freemem();
  const swapTotal = mem.SwapTotal ?? 0;
  const diskTotal = disk.blocks * disk.bsize;
  const load = os.loadavg();
  return {
    hostname: os.hostname(),
    platform,
    kernel: os.release(),
    cores: os.cpus().length,
    cpuPercent: cpu,
    load: [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0],
    memTotal,
    memUsed: memTotal - memAvailable,
    swapTotal,
    swapUsed: swapTotal - (mem.SwapFree ?? 0),
    diskTotal,
    diskUsed: diskTotal - disk.bavail * disk.bsize,
    uptimeSeconds: os.uptime(),
  };
}
