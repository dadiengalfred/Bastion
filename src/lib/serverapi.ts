import "server-only";
import { z } from "zod";
import { jsonError } from "./api";
import { engineContext, requireEngine } from "./engine";

export const ServerName = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,48}$/, "Use letters, numbers, spaces, dots, dashes or underscores");

export const ServerAddress = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (v) =>
      /^(\d{1,3}\.){3}\d{1,3}$/.test(v) ||
      /^[0-9a-f:]+$/.test(v) ||
      /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v),
    "Use the server's IP address or hostname",
  )
  .refine((v) => !/^(127\.|0\.|localhost$|::1$)/.test(v), "That's this machine; it's already listed");

export const CreateServer = z.object({
  name: ServerName,
  ip: ServerAddress,
  port: z.coerce.number().int().min(1).max(65_535).default(22),
  user: z
    .string()
    .trim()
    .regex(/^[a-z_][a-z0-9_-]{0,31}$/, "Use a Linux user name like root")
    .default("root"),
  description: z.string().trim().max(200).optional(),
});

/** This machine runs the panel and the hackathon apps; the engine's view of it is never changed from here. */
export async function refuseLocal(uuid: string) {
  const { serverUuid } = await engineContext();
  if (uuid === serverUuid) return jsonError("This server is managed by Bastion itself and can't be changed here", 400);
  const server = await requireEngine().server(uuid);
  if (server.is_coolify_host) return jsonError("This server is managed by Bastion itself and can't be changed here", 400);
  return null;
}
