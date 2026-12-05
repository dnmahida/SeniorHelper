import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

// ===========================================================================
// JSON-file store — persistent storage for the SeniorHelper backend
// ---------------------------------------------------------------------------
// One JSON file per collection inside a data directory:
//
//   families.json      — families, keyed by SHA-256 tokenHash at runtime
//                          (Map). The raw Bearer token is NEVER on disk.
//   pairings.json      — pairing codes, keyed by code at runtime (Map);
//                          the raw token is memory-only and stripped before
//                          persisting (see toPairingRecord in index.ts).
//   vault.json         — vault entries (array)
//   sessions.json      — help sessions (array)
//   push-tokens.json   — Expo push tokens (array)
//
// Writes are atomic: write a temp file in the same directory, then rename
// over the target, so a crash mid-write never leaves a half-written file.
//
// Data directory resolution (in order):
//   1. DATA_DIR env var (explicit override — also the way tests point the
//      store at a scratch dir).
//   2. Azure App Service (WEBSITE_SITE_NAME is set): /home/seniorhelper-data.
//      The /home share persists across restarts AND zip redeploys, while
//      wwwroot is wiped on every deploy — data must never live in wwwroot
//      or in the repo.
//   3. Locally: ./data under the backend working directory.
//
// Adding a new collection later (e.g. settings, accounts/OTP) needs no
// store changes: call store.loadCollection<T>("settings", fallback) at
// startup and store.saveCollection("settings", data) after each mutation.
// The store is deliberately collection-name-generic; the typed registry of
// which collections exist lives in src/index.ts.
// ===========================================================================

export function resolveDataDir(): string {
  const envDir = process.env.DATA_DIR?.trim();
  if (envDir) return resolve(envDir);
  if (process.env.WEBSITE_SITE_NAME) return "/home/seniorhelper-data";
  return resolve(process.cwd(), "data");
}

export class JsonStore {
  readonly dir: string;

  constructor(dir: string = resolveDataDir()) {
    this.dir = dir;
    mkdirSync(this.dir, { recursive: true });
  }

  /** Load one collection; returns `fallback` when the file is missing or unreadable. */
  loadCollection<T>(name: string, fallback: T): T {
    const file = join(this.dir, `${name}.json`);
    if (!existsSync(file)) return fallback;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as T;
    } catch (e) {
      console.error(
        `[store] failed to parse ${file} — starting with an empty ${name} collection`,
        e,
      );
      return fallback;
    }
  }

  /** Persist one collection atomically (temp file + rename). Synchronous, so a
      restart can never lose a mutation that already got a response. */
  saveCollection<T>(name: string, data: T): void {
    const file = join(this.dir, `${name}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    renameSync(tmp, file);
  }
}
