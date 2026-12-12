import "server-only";
import type { SessionView } from "@/components/security/SessionList";
import { describeAgent, formatAgo } from "./format";
import { can, canManage } from "./permissions";
import type { Session, SessionInfo } from "./session";
import { findUserById } from "./users";

export function toSessionViews(list: SessionInfo[], viewer: Session, now = Date.now()): SessionView[] {
  const roles = new Map<number, ReturnType<typeof findUserById>>();
  return list.map((s) => {
    if (!roles.has(s.userId)) roles.set(s.userId, findUserById(s.userId));
    const owner = roles.get(s.userId);
    const own = s.userId === viewer.user.id;
    return {
      id: s.id,
      username: s.username,
      device: describeAgent(s.userAgent),
      ip: s.ip,
      lastSeen: formatAgo(s.lastSeenAt, now),
      started: formatAgo(s.createdAt, now),
      current: s.id === viewer.id,
      revocable:
        own || (!!owner && can(viewer.user.role, "sessions:manage") && canManage(viewer.user.role, owner.role)),
    };
  });
}
