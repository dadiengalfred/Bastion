import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { hashPassword } from "../src/lib/password.ts";

// Reads the password from stdin so it never lands in shell history.
const rl = createInterface({ input: stdin, output: stdout, terminal: false });
const password = (await rl.question("")).trim();
rl.close();
if (password.length < 12) {
  console.error("Use at least 12 characters.");
  process.exit(1);
}
console.log(await hashPassword(password));
