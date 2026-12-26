import { config, cityLabel } from "./config.js";

const BASE = "https://techsnap.in";

const CITY_ALIAS_GROUPS = [
  ["bangalore", "bengaluru"],
  ["delhi", "delhi-ncr", "new-delhi"],
  ["gurugram", "gurgaon"],
  ["mumbai", "bombay"],
  ["kolkata", "calcutta"],
  ["chennai", "madras"],
  ["kochi", "cochin"],
];

const CITY_ALIAS_MAP = new Map();
for (const group of CITY_ALIAS_GROUPS) {
  for (const alias of group) {
    CITY_ALIAS_MAP.set(alias, group);
  }
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function toSlug(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toStringList(value) {
  if (Array.isArray(value)) {
    return value
      .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function formatInr(amount) {
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(amount)}`;
}

function formatPrizeEntry(entry) {
  if (typeof entry === "string") return entry.trim();
  if (!entry || typeof entry !== "object") return "";

  const title = typeof entry.title === "string" ? entry.title.trim() : "";
  const details = typeof entry.details === "string" ? entry.details.trim() : "";
  const amount = Number(entry.amount);
  const hasAmount = Number.isFinite(amount) && amount > 0;
  const currency = typeof entry.currency === "string" && entry.currency.trim()
    ? entry.currency.trim().toUpperCase()
    : "INR";

  const amountText = hasAmount
    ? (currency === "INR" ? formatInr(amount) : `${currency} ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(amount)}`)
    : "";

  const valuePart = amountText && details
    ? `${amountText} (${details})`
    : (amountText || details);

  if (title && valuePart) return `${title}: ${valuePart}`;
  return title || valuePart;
}

export function formatPrize(record) {
  const directText = firstValue(record.prize_text, record.prize, record.prize_pool, record.total_prize);
  if (typeof directText === "string" && directText.trim()) return directText.trim();
  if (typeof directText === "number" && Number.isFinite(directText) && directText > 0) {
    return formatInr(directText);
  }

  const prizeInr = Number(record.prize_inr);
  if (Number.isFinite(prizeInr) && prizeInr > 0) {
    return formatInr(prizeInr);
  }

  if (Array.isArray(record.prizes) && record.prizes.length > 0) {
    const formatted = [...new Set(record.prizes.map(formatPrizeEntry).filter(Boolean))];
    if (formatted.length > 0) return formatted.slice(0, 4).join("; ");
  }

  return undefined;
}

export function formatTeamSize(value) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value === 1 ? "Solo (1)" : String(value);
  }
  if (typeof value === "object") {
    const min = Number(value.min);
    const max = Number(value.max);
    const hasMin = Number.isFinite(min) && min > 0;
    const hasMax = Number.isFinite(max) && max > 0;

    if (hasMin && hasMax) {
      if (min === max) return min === 1 ? "Solo (1)" : String(min);
      return `${min}–${max}`;
    }
    if (hasMin) return `${min}+`;
    if (hasMax) return `Up to ${max}`;
  }
  return undefined;
}

export function cityMatches(cityValue, targetCities) {
  const candidate = toSlug(cityValue);
  if (!candidate) return false;

  const candidateAliases = CITY_ALIAS_MAP.get(candidate) ?? [candidate];
  return targetCities.some((target) => {
    const targetSlug = toSlug(target);
    const targetAliases = CITY_ALIAS_MAP.get(targetSlug) ?? [targetSlug];
    return candidateAliases.some((alias) => targetAliases.includes(alias));
  });
}

function normalizeUrlForKey(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    for (const param of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(param) || /^ref$/i.test(param)) {
        url.searchParams.delete(param);
      }
    }
    url.searchParams.sort();
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    return `${url.origin}${pathname}${url.search}`;
  } catch {
    return undefined;
  }
}

export function buildDedupeKey(item, record = {}) {
  const normalizedRegisterUrl = normalizeUrlForKey(item.registerUrl);
  if (normalizedRegisterUrl) return `url:${normalizedRegisterUrl}`;

  const normalizedPageUrl = normalizeUrlForKey(item.pageUrl);
  if (normalizedPageUrl) return `url:${normalizedPageUrl}`;

  const stableId = firstValue(record.uuid, record.id, record.slug);
  if (stableId !== undefined) return `id:${String(stableId).trim().toLowerCase()}`;

  const fallbackTitle = toSlug(item.title) || "untitled";
  return `fallback:${fallbackTitle}:${item.startDate ?? item.deadline ?? "undated"}`;
}

function getRecords(payload, kind) {
  if (Array.isArray(payload)) return payload;

  const possibleArrays = [
    payload?.[kind],
    payload?.items,
    payload?.results,
    payload?.data,
    payload?.listings,
  ];

  return possibleArrays.find(Array.isArray) ?? [];
}

function buildFeedUrl(kind, city, topic) {
  const url = new URL(`${BASE}/${kind}/feed.json`);
  if (kind === "events" && city) url.searchParams.set("city", city);
  if (topic) url.searchParams.set("topic", topic);
  if (kind === "events" && !config.includeOnline) url.searchParams.set("online", "0");
  return url;
}

export function normalizeRecord(record, kind, citySlug, attribution) {
  const title = String(firstValue(
    record.title,
    record.name,
    record.event_name,
    record.hackathon_name,
    "Untitled listing",
  )).trim();

  const pageUrl = firstValue(record.url, record.page_url, record.event_url, record.link);
  const registerUrl = firstValue(
    record.register_url,
    record.registration_url,
    record.registration_link,
    record.apply_url,
  );

  const locationObject = record.location && typeof record.location === "object" ? record.location : {};
  const mode = firstValue(record.mode, record.format);
  const normalizedMode = String(mode ?? "").trim().toLowerCase();
  const reportedCity = firstValue(record.city, locationObject.city, record.venue_city);
  const city = reportedCity ?? (normalizedMode.startsWith("online") ? undefined : (citySlug ? cityLabel(citySlug) : undefined));
  const resolvedCitySlug = reportedCity ? toSlug(reportedCity) : (normalizedMode.startsWith("online") ? undefined : citySlug);
  const feeInrRaw = Number(record.fee_inr);
  const registeredCountRaw = Number(record.registered_count);

  const item = {
    kind,
    title,
    pageUrl: typeof pageUrl === "string" ? pageUrl : undefined,
    registerUrl: typeof registerUrl === "string" ? registerUrl : undefined,
    description: firstValue(record.description, record.summary, record.short_description),
    type: firstValue(record.type, record.category, kind === "hackathons" ? "Hackathon" : "Tech event"),
    startDate: firstValue(record.start_date, record.startDate, record.date, record.event_date),
    endDate: firstValue(record.end_date, record.endDate),
    deadline: firstValue(record.deadline, record.application_deadline, record.registration_deadline, record.closing_date),
    startTime: firstValue(record.start_time_ist, record.start_time),
    endTime: firstValue(record.end_time_ist, record.end_time),
    mode,
    city,
    citySlug: resolvedCitySlug,
    venue: firstValue(record.venue, locationObject.venue, locationObject.name),
    address: firstValue(record.address, locationObject.address),
    organiser: firstValue(record.organiser, record.organizer, record.host),
    free: record.free,
    feeInr: Number.isFinite(feeInrRaw) && feeInrRaw > 0 ? feeInrRaw : undefined,
    prize: formatPrize(record),
    registrationStatus: typeof record.registration_status === "string" ? record.registration_status.trim().toLowerCase() : undefined,
    teamSize: formatTeamSize(record.team_size),
    eligibility: typeof record.eligibility === "string" ? record.eligibility.trim() || undefined : undefined,
    registeredCount: Number.isFinite(registeredCountRaw) && registeredCountRaw > 0 ? registeredCountRaw : undefined,
    imageUrl: firstValue(
      record.poster_url,
      record.image_url,
      record.banner_url,
      record.cover_url,
      record.poster,
      record.image,
      record.thumbnail,
    ),
    tracks: toStringList(record.tracks),
    topics: toStringList(record.topics),
    attribution,
  };

  item.key = buildDedupeKey(item, record);
  return item;
}

export function shouldIncludeListing(item, activeConfig = config) {
  if (item.registrationStatus === "closed") return false;

  const normalizedMode = String(item.mode ?? "").trim().toLowerCase();
  const isOnline = normalizedMode.startsWith("online");

  if (isOnline) {
    return activeConfig.includeOnline;
  }

  // Techsnap's hackathons feed ignores ?city= and returns all-India listings,
  // so enforce city filtering client-side for both safety and accuracy.
  if (item.city) {
    return cityMatches(item.city, activeConfig.cities);
  }

  return false;
}

export async function fetchListings(kind, city, topic) {
  const feedUrl = buildFeedUrl(kind, city, topic);
  const response = await fetch(feedUrl, {
    headers: { "User-Agent": "devEvents/1.3 (community tech events notifier)" },
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    const scope = city ? ` for ${city}` : "";
    throw new Error(`Techsnap ${kind} feed${scope} returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const records = getRecords(payload, kind);
  const attribution = payload && !Array.isArray(payload) ? payload.attribution : undefined;

  return records
    .map((record) => normalizeRecord(record, kind, city, attribution))
    .filter((item) => shouldIncludeListing(item, config));
}

export async function fetchAllListings() {
  const jobs = [];

  if (config.includeTechEvents) {
    for (const city of config.cities) {
      const topics = config.eventTopics.length ? config.eventTopics : [undefined];
      for (const topic of topics) jobs.push({ kind: "events", city, topic });
    }
  }

  // Techsnap's hackathons feed is all-India and ignores ?city=, so fetch it once
  // and filter client-side against config.cities and config.includeOnline.
  if (config.includeHackathons) {
    jobs.push({ kind: "hackathons", city: undefined, topic: undefined });
  }

  if (jobs.length === 0) {
    throw new Error("Enable at least one of includeTechEvents or includeHackathons in config.json.");
  }

  const results = await Promise.allSettled(
    jobs.map(({ kind, city, topic }) => fetchListings(kind, city, topic)),
  );

  const byKey = new Map();
  const errors = [];

  results.forEach((result, index) => {
    const job = jobs[index];
    const jobLabel = `${job.kind}${job.city ? `/${job.city}` : "/all"}${job.topic ? `/${job.topic}` : ""}`;
    if (result.status === "fulfilled") {
      for (const item of result.value) {
        // Deduplicate across cities and across events/hackathons feeds.
        if (!byKey.has(item.key)) byKey.set(item.key, item);
      }
    } else {
      errors.push(`${jobLabel}: ${result.reason?.message ?? "Unknown feed error"}`);
    }
  });

  const listings = [...byKey.values()].sort((a, b) => {
    const dateA = a.startDate ?? a.deadline ?? "9999-12-31";
    const dateB = b.startDate ?? b.deadline ?? "9999-12-31";
    return String(dateA).localeCompare(String(dateB));
  });

  return { listings, errors };
}

export function sourceUrlFor(item) {
  const attributionUrl = item.attribution?.url;
  if (typeof attributionUrl === "string" && attributionUrl.startsWith("https://")) return attributionUrl;
  if (item.kind === "events" && item.citySlug) return `${BASE}/events/city/${encodeURIComponent(item.citySlug)}`;
  return `${BASE}/${item.kind}`;
}

function decodeHtmlEntities(value) {
  return String(value ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/gi, " ");
}

function safeHttpsImageUrl(rawUrl, baseUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return undefined;
  try {
    const resolved = new URL(decodeHtmlEntities(rawUrl.trim()), baseUrl);
    return resolved.protocol === "https:" ? resolved.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function extractMetaImage(html, baseUrl) {
  if (typeof html !== "string" || !html) return undefined;

  const patterns = [
    /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i,
    /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image(?::src)?["']/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) {
      const candidate = safeHttpsImageUrl(match[1], baseUrl);
      if (candidate) return candidate;
    }
  }

  return undefined;
}

function extractJsonLdDescription(html) {
  if (typeof html !== "string" || !html) return undefined;

  const matches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  let best;

  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry);
      return;
    }
    if (typeof node.description === "string") {
      const cleaned = decodeHtmlEntities(node.description).replace(/\r\n?/g, "\n").trim();
      if (cleaned && (!best || cleaned.length > best.length)) best = cleaned;
    }
    if (node["@graph"]) visit(node["@graph"]);
  };

  for (const match of matches) {
    try {
      visit(JSON.parse(match[1]));
    } catch {
      // Skip malformed JSON-LD blocks.
    }
  }

  return best;
}

export function extractMetaDescription(html) {
  if (typeof html !== "string" || !html) return undefined;

  const jsonLd = extractJsonLdDescription(html);
  const patterns = [
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i,
    /<meta[^>]+name=["']twitter:description["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:description["']/i,
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i,
  ];

  let metaDesc;
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) {
      const cleaned = decodeHtmlEntities(match[1]).replace(/\r\n?/g, "\n").trim();
      if (cleaned) {
        metaDesc = cleaned;
        break;
      }
    }
  }

  if (jsonLd && (!metaDesc || jsonLd.length >= metaDesc.length)) return jsonLd;
  return metaDesc;
}

async function fetchPageMetadata(pageUrl) {
  if (!safeHttpsImageUrl(pageUrl)) return {};

  try {
    const response = await fetch(pageUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; devEvents/1.3)",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(6_000),
    });

    if (!response.ok) return {};
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return {};
    }

    const html = await response.text();
    return {
      imageUrl: extractMetaImage(html, response.url || pageUrl),
      description: extractMetaDescription(html),
    };
  } catch {
    return {};
  }
}

export async function resolveEventMetadata(item) {
  let imageUrl = safeHttpsImageUrl(item?.imageUrl);
  let description = typeof item?.description === "string" && item.description.trim()
    ? item.description.trim()
    : undefined;

  if (imageUrl && description) return { imageUrl, description };

  // Prefer the official registration page (Luma, Meetup, etc.), then fall back to Techsnap.
  const candidates = [...new Set([item?.registerUrl, item?.pageUrl].filter(Boolean))];
  for (const candidate of candidates) {
    const meta = await fetchPageMetadata(candidate);
    if (!imageUrl && meta.imageUrl) imageUrl = meta.imageUrl;
    if (!description && meta.description) description = meta.description;
    if (imageUrl && description) break;
  }

  return { imageUrl, description };
}
