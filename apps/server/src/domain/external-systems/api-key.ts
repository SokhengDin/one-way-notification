// API keys for external systems: generated here, shown to the admin once,
// stored only as a hash.

import { createHash, randomBytes } from "node:crypto";

/** Marks the string as one of our keys (easy to spot in logs and secret scanners). */
export const API_KEY_PREFIX = "ownk_";

/** How much of a key the dashboard shows, so admins can tell keys apart. */
const DISPLAY_LENGTH = API_KEY_PREFIX.length + 6;

export interface GeneratedApiKey {
  readonly key:     string;
  readonly prefix:  string;
  readonly hash:    string;
}

/** A new key: 256 random bits, base64url. */
export function generateApiKey(): GeneratedApiKey {
  const key = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, DISPLAY_LENGTH), hash: hashApiKey(key) };
}

/** Hex SHA-256; the same as the migration's encode(sha256(...), 'hex') for carried-over keys. */
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}
