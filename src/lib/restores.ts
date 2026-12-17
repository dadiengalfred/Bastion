import "server-only";
import { removeUpload } from "./uploads";

// Which upload each running restore reads, so the file can go once the restore ends. Lost on a
// restart; the day-old sweep in uploads.ts catches those.
const pending = new Map<number, string>();

export function rememberRestoreUpload(activity: number, upload: string) {
  pending.set(activity, upload);
}

export function forgetRestoreUpload(activity: number) {
  const upload = pending.get(activity);
  if (!upload) return;
  pending.delete(activity);
  removeUpload(upload);
}
