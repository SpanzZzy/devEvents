import { config } from "./config.js";

const EMBED_COLORS = Object.freeze({
  free: 0x55ff55, // Minecraft &a
  paid: 0xff5555, // Minecraft &c
  unknown: 0x55ffff, // Minecraft &b
});

function clean(value) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const parts = value
      .map((entry) => (entry === undefined || entry === null ? "" : String(entry).trim()))
      .filter(Boolean);
    return parts.length ? parts.join(", ") : undefined;
  }
  return String(value).trim() || undefined;
}

function clipSmart(value, maxLength) {
  const text = String(value ?? "").trim();
  if (text.length <= maxLength) return text;

  const slice = text.slice(0, maxLength - 3);
  const minCut = Math.floor(slice.length * 0.6);
  const newlineCut = slice.lastIndexOf("\n");
  if (newlineCut >= minCut) return `${slice.slice(0, newlineCut).trimEnd()}...`;

  const spaceCut = slice.lastIndexOf(" ");
  if (spaceCut >= minCut) return `${slice.slice(0, spaceCut).trimEnd()}...`;

  return `${slice.trimEnd()}...`;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatLocation(venue, city) {
  const cleanVenue = clean(venue);
  const cleanCity = clean(city);
  if (cleanVenue && cleanCity) {
    const cityPattern = new RegExp(`\\b${escapeRegExp(cleanCity)}\\b`, "i");
    if (cityPattern.test(cleanVenue)) return cleanVenue;
    return `${cleanVenue}, ${cleanCity}`;
  }
  return cleanVenue || cleanCity;
}

function prettyDate(value) {
  if (!value) return undefined;
  const dateText = String(value);
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateText)
    ? `${dateText}T00:00:00+05:30`
    : dateText;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return dateText;

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function formatTime12Hour(value) {
  if (!value) return undefined;
  const text = String(value).trim();
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text);
  if (!match) return text;

  const hours24 = Number(match[1]);
  const minutes = match[2];
  if (!Number.isInteger(hours24) || hours24 < 0 || hours24 > 23) return text;

  const suffix = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${minutes} ${suffix}`;
}

function clip(value, maxLength) {
  const text = String(value ?? "");
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

export function formatTopicHashtags(topics) {
  if (!Array.isArray(topics) || topics.length === 0) return undefined;

  const tags = [];
  const seen = new Set();
  for (const raw of topics) {
    const parts = String(raw ?? "").split(/[,&/|]+|\band\b/i);
    for (const part of parts) {
      const cleaned = part
        .trim()
        .toLowerCase()
        .replace(/-events?$/, "")
        .replace(/[^a-z0-9]+/g, "");
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      tags.push(`#${cleaned}`);
      if (tags.length >= 6) return tags.join(" ");
    }
  }

  return tags.length ? tags.join(" ") : undefined;
}

function safeHttpsUrl(value) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function colorFor(item) {
  if (item.feeInr && Number.isFinite(item.feeInr) && item.feeInr > 0) return EMBED_COLORS.paid;
  if (item.free === true) return EMBED_COLORS.free;
  // Techsnap sets `free: false` when pricing is unverified (no `fee_inr`), so treat it as unknown.
  return EMBED_COLORS.unknown;
}

function formatModeLabel(mode) {
  const normalized = String(mode ?? "").trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === "in_person" || normalized === "in-person") return "In person";
  if (normalized === "online") return "Online";
  if (normalized === "hybrid") return "Hybrid";
  return clean(mode);
}

function formatFeeLabel(item) {
  if (item.feeInr && Number.isFinite(item.feeInr) && item.feeInr > 0) {
    return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(item.feeInr)}`;
  }
  if (item.free === true) return "Free";
  return undefined;
}

function formatBlockquoteDescription(rawDescription, title) {
  const cleaned = clean(rawDescription);
  if (!cleaned) return undefined;

  const normalizeAlphaNum = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const titleKey = normalizeAlphaNum(title);

  const lines = cleaned
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line, index, arr) => !(line === "" && arr[index - 1] === ""));

  // Drop a leading line that just repeats the event title.
  while (lines.length > 0) {
    const firstKey = normalizeAlphaNum(lines[0]);
    if (lines[0] === "" || (titleKey && firstKey && firstKey.includes(titleKey) && lines[0].length <= title.length + 32)) {
      lines.shift();
      continue;
    }
    break;
  }

  const body = clipSmart(lines.join("\n").trim(), 600);
  if (!body) return undefined;
  return body.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
}

export function toWebhookEmbed(item) {
  const isHackathon = item.kind === "hackathons";
  const fields = [];
  const dateLabel = item.startDate
    ? `${prettyDate(item.startDate)}${item.endDate ? ` – ${prettyDate(item.endDate)}` : ""}`
    : undefined;

  if (dateLabel) fields.push({ name: "Date", value: clip(dateLabel, 1024), inline: true });
  if (item.deadline) fields.push({ name: "Deadline", value: clip(prettyDate(item.deadline), 1024), inline: true });

  const startTime = formatTime12Hour(item.startTime);
  const endTime = formatTime12Hour(item.endTime);
  if (startTime) {
    fields.push({
      name: "Time (IST)",
      value: clip(`${startTime}${endTime ? ` – ${endTime}` : ""}`, 1024),
      inline: true,
    });
  }

  const modeLabel = formatModeLabel(item.mode);
  if (modeLabel) fields.push({ name: "Mode", value: clip(modeLabel, 1024), inline: true });

  const location = formatLocation(item.venue, item.city);
  if (location) fields.push({ name: "Location", value: clip(location, 1024), inline: true });

  const feeLabel = formatFeeLabel(item);
  if (feeLabel) fields.push({ name: "Entry", value: clip(feeLabel, 1024), inline: true });

  if (item.organiser) fields.push({ name: "Organiser", value: clip(clean(item.organiser), 1024), inline: true });
  if (item.prize) fields.push({ name: "Prize", value: clip(clean(item.prize), 1024), inline: true });
  if (item.teamSize) fields.push({ name: "Team size", value: clip(clean(item.teamSize), 1024), inline: true });
  if (item.registeredCount) {
    fields.push({
      name: "Registered",
      value: new Intl.NumberFormat("en-IN").format(item.registeredCount),
      inline: true,
    });
  }
  if (item.tracks?.length) fields.push({ name: "Tracks", value: clip(clean(item.tracks), 300), inline: false });
  if (item.eligibility) fields.push({ name: "Eligibility", value: clip(clean(item.eligibility), 240), inline: false });

  const descriptionParts = [];
  const quotedDescription = formatBlockquoteDescription(item.description, item.title);
  if (quotedDescription) descriptionParts.push(quotedDescription);

  const registerUrl = safeHttpsUrl(item.registerUrl);
  const pageUrl = safeHttpsUrl(item.pageUrl);
  const links = [];
  if (registerUrl) links.push(`[Register / Apply](${registerUrl})`);
  if (pageUrl && pageUrl !== registerUrl) links.push(`[View details](${pageUrl})`);
  if (links.length) descriptionParts.push(links.join(" · "));

  const topicTags = formatTopicHashtags(item.topics);
  if (topicTags) descriptionParts.push(`-# ${topicTags}`);

  const kindLabel = isHackathon ? "Hackathon" : "Tech event";
  const footerText = `${config.name} • ${kindLabel} • Techsnap (CC BY 4.0)`;

  const embed = {
    color: colorFor(item),
    title: clip(item.title || "Untitled listing", 256),
    footer: { text: clip(footerText, 2048) },
  };

  if (descriptionParts.length) embed.description = clip(descriptionParts.join("\n\n"), 4096);

  const imageUrl = safeHttpsUrl(item.imageUrl);
  const thumbnailUrl = safeHttpsUrl(item.thumbnailUrl);
  if (imageUrl) {
    embed.image = { url: imageUrl };
    if (thumbnailUrl && thumbnailUrl !== imageUrl) {
      embed.thumbnail = { url: thumbnailUrl };
    }
  } else if (thumbnailUrl) {
    embed.thumbnail = { url: thumbnailUrl };
  }

  if (fields.length) embed.fields = fields.slice(0, 10);
  return embed;
}
