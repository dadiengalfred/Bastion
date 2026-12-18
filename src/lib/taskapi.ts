import "server-only";
import { z } from "zod";
import { jsonError } from "./api";
import { requireEngine } from "./engine";
import { normaliseSchedule, type TaskOwner } from "./enginecore";

const Schedule = z
  .string()
  .trim()
  .max(100)
  .transform((v, ctx) => {
    const cron = normaliseSchedule(v);
    if (!cron) {
      ctx.addIssue({ code: "custom", message: "Use hourly, daily, weekly, monthly or a cron line like 0 3 * * *" });
      return z.NEVER;
    }
    return cron;
  });

const fields = {
  name: z.string().trim().min(1, "Give it a name").max(100),
  command: z.string().trim().min(1, "Enter the command to run").max(4000),
  schedule: Schedule,
  container: z.string().trim().max(100).nullable(),
  timeout: z.coerce.number().int().min(1).max(36_000),
  enabled: z.boolean(),
};

export const TaskInput = z.object({
  ...fields,
  container: fields.container.optional(),
  timeout: fields.timeout.default(300),
  enabled: fields.enabled.default(true),
});

// No defaults here: a field left out of a change must stay as it is.
export const TaskPatch = z.object(fields).partial();

/** URL segment → engine owner. "app" is a service built by Bastion, "svc" a catalogue app. */
export function ownerKind(kind: string): TaskOwner | null {
  return kind === "app" ? "applications" : kind === "svc" ? "services" : null;
}

/** The owner's name for the audit log, and the containers a catalogue app's tasks may run in. */
export async function taskOwner(kind: TaskOwner, uuid: string): Promise<{ name: string; containers: string[] | null }> {
  const e = requireEngine();
  if (kind === "applications") return { name: (await e.application(uuid)).name, containers: null };
  const service = await e.service(uuid);
  return { name: service.name, containers: [...(service.applications ?? []), ...(service.databases ?? [])].map((c) => c.name) };
}

export function badContainer(containers: string[] | null, container: string | null | undefined) {
  if (containers === null) return container ? jsonError("Services built by Bastion run tasks in their own container", 400) : null;
  if (!container || !containers.includes(container)) return jsonError("Choose which part of the app runs the task", 400);
  return null;
}
