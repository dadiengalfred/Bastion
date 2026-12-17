// Ed25519 key pairs in OpenSSH's own formats, built with node:crypto so no ssh-keygen is needed.
import { generateKeyPairSync, randomBytes } from "node:crypto";

function str(data: Buffer | string): Buffer {
  const body = typeof data === "string" ? Buffer.from(data) : data;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  return Buffer.concat([len, body]);
}

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};

/** "ssh-ed25519 AAAA… comment", the line that goes in authorized_keys. */
export function opensshPublicKey(pub: Buffer, comment: string): string {
  return `ssh-ed25519 ${Buffer.concat([str("ssh-ed25519"), str(pub)]).toString("base64")} ${comment}`;
}

/** An unencrypted "-----BEGIN OPENSSH PRIVATE KEY-----" file (openssh-key-v1). */
export function opensshPrivateKey(seed: Buffer, pub: Buffer, comment: string, check = randomBytes(4).readUInt32BE()): string {
  const publicBlob = Buffer.concat([str("ssh-ed25519"), str(pub)]);
  let secret = Buffer.concat([u32(check), u32(check), str("ssh-ed25519"), str(pub), str(Buffer.concat([seed, pub])), str(comment)]);
  const pad: number[] = [];
  for (let i = 1; (secret.length + pad.length) % 8 !== 0; i++) pad.push(i);
  secret = Buffer.concat([secret, Buffer.from(pad)]);
  const body = Buffer.concat([
    Buffer.from("openssh-key-v1\0"),
    str("none"),
    str("none"),
    str(""),
    u32(1),
    str(publicBlob),
    str(secret),
  ]).toString("base64");
  const lines = body.match(/.{1,70}/g) ?? [];
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines.join("\n")}\n-----END OPENSSH PRIVATE KEY-----\n`;
}

export function generateSshKey(comment: string): { privateKey: string; publicKey: string } {
  const { privateKey } = generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" });
  if (!jwk.d || !jwk.x) throw new Error("Couldn't generate an SSH key");
  const seed = Buffer.from(jwk.d, "base64url");
  const pub = Buffer.from(jwk.x, "base64url");
  return { privateKey: opensshPrivateKey(seed, pub, comment), publicKey: opensshPublicKey(pub, comment) };
}
