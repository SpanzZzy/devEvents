import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_STATE_FILE = path.join(path.resolve("data"), "state.json");
const DEFAULT_MAX_AGE_DAYS = 365;

function resolveStateFile(stateFile) {
  return path.resolve(stateFile ?? process.env.DEVEVENTS_STATE_PATH ?? DEFAULT_STATE_FILE);
}

export async function loadState(stateFile) {
  const targetFile = resolveStateFile(stateFile);
  await mkdir(path.dirname(targetFile), { recursive: true });

  try {
    const raw = await readFile(targetFile, "utf8");
    const parsed = JSON.parse(raw);
    const seenAt = new Map();

    // Support both the newer timestamped map (`posted`) and legacy `postedKeys`.
    if (parsed.posted && typeof parsed.posted === "object" && !Array.isArray(parsed.posted)) {
      for (const [key, timestamp] of Object.entries(parsed.posted)) {
        if (typeof key === "string" && key) {
          seenAt.set(key, typeof timestamp === "string" ? timestamp : parsed.updatedAt ?? new Date().toISOString());
        }
      }
    }

    if (Array.isArray(parsed.postedKeys)) {
      const fallbackTimestamp = typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString();
      for (const key of parsed.postedKeys) {
        if (typeof key === "string" && key && !seenAt.has(key)) {
          seenAt.set(key, fallbackTimestamp);
        }
      }
    }

    return {
      initialized: Boolean(parsed.initialized),
      postedKeys: new Set(seenAt.keys()),
      seenAt,
    };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { initialized: false, postedKeys: new Set(), seenAt: new Map() };
  }
}

export async function saveState(state, options = {}) {
  const targetFile = resolveStateFile(options.stateFile);
  const nowIso = options.now instanceof Date ? options.now.toISOString() : new Date().toISOString();
  const maxAgeDays = Number.isFinite(options.maxAgeDays) ? options.maxAgeDays : DEFAULT_MAX_AGE_DAYS;
  const cutoffMs = (options.now instanceof Date ? options.now.getTime() : Date.now()) - maxAgeDays * 86_400_000;
  const activeKeys = options.activeKeys instanceof Set
    ? options.activeKeys
    : (Array.isArray(options.activeKeys) ? new Set(options.activeKeys) : null);

  await mkdir(path.dirname(targetFile), { recursive: true });

  const seenAt = state.seenAt instanceof Map ? state.seenAt : new Map();
  for (const key of state.postedKeys) {
    if (!seenAt.has(key)) seenAt.set(key, nowIso);
  }

  const posted = {};
  for (const [key, timestamp] of [...seenAt.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!state.postedKeys.has(key)) continue;

    // Never prune a key that is still present in the current feed snapshot.
    const parsedTime = Date.parse(timestamp);
    const isExpired = Number.isFinite(parsedTime) && parsedTime < cutoffMs;
    if (isExpired && (!activeKeys || !activeKeys.has(key))) {
      seenAt.delete(key);
      state.postedKeys.delete(key);
      continue;
    }

    posted[key] = timestamp;
  }

  state.seenAt = seenAt;

  const payload = {
    initialized: Boolean(state.initialized),
    posted,
    updatedAt: nowIso,
  };

  const temporaryFile = `${targetFile}.tmp`;
  await writeFile(temporaryFile, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await rename(temporaryFile, targetFile);
}
