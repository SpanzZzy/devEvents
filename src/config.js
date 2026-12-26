import { readFileSync } from "node:fs";
import path from "node:path";

const configPath = path.resolve(process.env.DEVEVENTS_CONFIG_PATH ?? "config.json");

function asBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeSlug(value, label) {
  const slug = String(value ?? "").trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(`Invalid ${label} "${value}". Use a lowercase city/topic slug such as "mumbai" or "ai-events".`);
  }
  return slug;
}

function unique(values) {
  return [...new Set(values)];
}

function loadConfig() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (error) {
    throw new Error(`Could not read ${configPath}: ${error.message}`);
  }

  // GitHub Actions can override the committed example city with a repository
  // variable. A comma-separated value supports one or many cities.
  const runtimeCities = process.env.DEVEVENTS_CITIES
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const configuredCities = runtimeCities?.length
    ? runtimeCities
    : (Array.isArray(raw.cities) ? raw.cities : []);
  const cities = unique(configuredCities.map((value) => normalizeSlug(value, "city")));

  if (cities.length === 0) {
    throw new Error("Set at least one city in config.json or the DEVEVENTS_CITIES environment variable.");
  }

  const eventTopics = unique((Array.isArray(raw.eventTopics) ? raw.eventTopics : [])
    .map((value) => normalizeSlug(value, "event topic")));

  return Object.freeze({
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "devEvents",
    cities,
    includeTechEvents: asBoolean(raw.includeTechEvents, true),
    includeHackathons: asBoolean(raw.includeHackathons, true),
    includeOnline: asBoolean(raw.includeOnline, true),
    // Empty means all curated listings in Techsnap's tech-events feed.
    eventTopics,
  });
}

export const config = loadConfig();

export function cityLabel(slug) {
  return String(slug ?? "")
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
