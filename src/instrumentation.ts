export async function register() {
  // Only in the Node server process: the watch talks to Docker and the panel database.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startWatch } = await import("./lib/watch");
    startWatch();
  }
}
