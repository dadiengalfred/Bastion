import "server-only";
import { z } from "zod";
import { db } from "./db";
import type { Container } from "./docker";
import { env } from "./env";

const PROTECTED_KEY = "protected_projects";

export const ProjectList = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_.-]+$/),
  )
  .max(50);

/**
 * Compose projects the panel must never stop or restart. Defaults to the database stack, so a
 * fresh install can't take its own database down by accident.
 */
export function protectedProjects(): string[] {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(PROTECTED_KEY) as
    | { value: string }
    | undefined;
  const defaults = [...new Set([env().SUPABASE_COMPOSE_PROJECT, ...env().BASTION_PROTECTED_PROJECTS])];
  if (!row) return defaults;
  const parsed = ProjectList.safeParse(JSON.parse(row.value));
  return parsed.success ? parsed.data : defaults;
}

export function setProtectedProjects(projects: string[]): void {
  const unique = [...new Set(projects)];
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(PROTECTED_KEY, JSON.stringify(unique));
}

export function isProtected(container: Pick<Container, "project">, projects = protectedProjects()): boolean {
  return container.project !== null && projects.includes(container.project);
}
