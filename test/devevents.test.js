import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  buildDedupeKey,
  cityMatches,
  extractMetaDescription,
  extractMetaImage,
  formatPrize,
  formatTeamSize,
  normalizeRecord,
  shouldIncludeListing,
} from "../src/techsnap.js";
import {
  formatTime12Hour,
  formatTopicHashtags,
  toWebhookEmbed,
} from "../src/webhook-format.js";
import { loadState, saveState } from "../src/storage.js";

test("formatPrize prefers prize_text, then prize_inr, then formats prizes array without [object Object]", () => {
  assert.equal(
    formatPrize({
      prize_text: "Total cash prizes: ₹20,000",
      prize_inr: 20000,
      prizes: [{ title: "Winner", amount: 10000, currency: "INR" }],
    }),
    "Total cash prizes: ₹20,000",
  );

  assert.equal(
    formatPrize({ prize_inr: 50000, prizes: [{ title: "Winner", amount: 50000, currency: "INR" }] }),
    "₹50,000",
  );

  const objectArrayResult = formatPrize({
    prizes: [
      { title: "Winner", amount: 10000, currency: "INR", details: "Certificate" },
      { title: "Runner-up", amount: null, currency: null, details: "Pre-placement interview" },
    ],
  });
  assert.equal(objectArrayResult, "Winner: ₹10,000 (Certificate); Runner-up: Pre-placement interview");
  assert.ok(!objectArrayResult.includes("[object Object]"));
});

test("formatTeamSize handles object, string, and numeric values cleanly", () => {
  assert.equal(formatTeamSize({ min: 2, max: 4 }), "2–4");
  assert.equal(formatTeamSize({ min: 1, max: 1 }), "Solo (1)");
  assert.equal(formatTeamSize({ min: 3 }), "3+");
  assert.equal(formatTeamSize({ max: 5 }), "Up to 5");
  assert.equal(formatTeamSize("2 to 4"), "2 to 4");
  assert.equal(formatTeamSize(null), undefined);
});

test("cityMatches handles exact matches and common Indian city aliases", () => {
  assert.equal(cityMatches("Mumbai", ["mumbai"]), true);
  assert.equal(cityMatches("Chennai", ["mumbai"]), false);
  assert.equal(cityMatches("Delhi NCR", ["delhi"]), true);
  assert.equal(cityMatches("Bengaluru", ["bangalore"]), true);
  assert.equal(cityMatches(null, ["mumbai"]), false);
});

test("shouldIncludeListing filters hackathons by city, online mode, and closed status", () => {
  const cfg = { cities: ["mumbai"], includeOnline: true };
  const offlineOnlyCfg = { cities: ["mumbai"], includeOnline: false };

  const mumbaiInPerson = normalizeRecord(
    { title: "Mumbai Hack", url: "https://techsnap.in/hackathons/mumbai-1", apply_url: "https://unstop.com/h/1", mode: "in_person", city: "Mumbai", registration_status: "open" },
    "hackathons",
  );
  const delhiInPerson = normalizeRecord(
    { title: "Delhi Hack", url: "https://techsnap.in/hackathons/delhi-1", apply_url: "https://unstop.com/h/2", mode: "in_person", city: "Delhi NCR", registration_status: "open" },
    "hackathons",
  );
  const unknownCityInPerson = normalizeRecord(
    { title: "Mystery Hack", url: "https://techsnap.in/hackathons/unk-1", apply_url: "https://unstop.com/h/3", mode: "in_person", city: null, registration_status: "open" },
    "hackathons",
  );
  const onlineOpen = normalizeRecord(
    { title: "Online Hack", url: "https://techsnap.in/hackathons/on-1", apply_url: "https://unstop.com/h/4", mode: "online", city: null, registration_status: "open" },
    "hackathons",
  );
  const mumbaiClosed = normalizeRecord(
    { title: "Closed Mumbai Hack", url: "https://techsnap.in/hackathons/mumbai-2", apply_url: "https://unstop.com/h/5", mode: "in_person", city: "Mumbai", registration_status: "closed" },
    "hackathons",
  );

  assert.equal(shouldIncludeListing(mumbaiInPerson, cfg), true);
  assert.equal(shouldIncludeListing(delhiInPerson, cfg), false);
  assert.equal(shouldIncludeListing(unknownCityInPerson, cfg), false);
  assert.equal(shouldIncludeListing(onlineOpen, cfg), true);
  assert.equal(shouldIncludeListing(onlineOpen, offlineOnlyCfg), false);
  assert.equal(shouldIncludeListing(mumbaiClosed, cfg), false);
});

test("buildDedupeKey deduplicates identical URLs across events and hackathons feeds", () => {
  const eventItem = normalizeRecord(
    {
      title: "BuildFest 2026",
      url: "https://techsnap.in/events/buildfest-2026",
      register_url: "https://unstop.com/hackathons/buildfest-2026/?utm_source=techsnap&ref=abc",
      mode: "online",
    },
    "events",
    "mumbai",
  );
  const hackathonItem = normalizeRecord(
    {
      title: "BuildFest 2026",
      url: "https://techsnap.in/hackathons/buildfest-2026",
      apply_url: "https://unstop.com/hackathons/buildfest-2026",
      mode: "online",
    },
    "hackathons",
  );

  assert.equal(buildDedupeKey(eventItem), buildDedupeKey(hackathonItem));
  assert.equal(eventItem.key, hackathonItem.key);
});

test("embed builders produce safe minimal Discord embeds with color coding, 12-hr IST, hashtags, and footer source", () => {
  const item = normalizeRecord(
    {
      title: "Mumbai AI Hack",
      description: "Build AI apps\nover a weekend.",
      url: "javascript:alert(1)",
      apply_url: "https://example.com/apply",
      start_date: "2027-01-10",
      end_date: "2027-01-11",
      start_time_ist: "16:00",
      end_time_ist: "18:30",
      application_deadline: "2027-01-05",
      mode: "in_person",
      city: "Mumbai",
      fee_inr: 200,
      free: false,
      prize_inr: 50000,
      team_size: { min: 2, max: 4 },
      registered_count: 1250,
      organiser: "Mumbai Builders",
      poster_url: "https://example.com/poster.png",
      tracks: ["AI", "Web3"],
      topics: ["startup-events", "ai-events"],
      eligibility: "Undergraduate students",
    },
    "hackathons",
  );

  const webhook = toWebhookEmbed(item);

  assert.equal(webhook.color, 0xff5555);
  assert.equal(webhook.url, undefined);
  assert.ok(!webhook.description.includes("javascript:"));
  assert.ok(!webhook.description.includes("Source:"));
  assert.ok(webhook.description.includes("> Build AI apps\n> over a weekend."));
  assert.ok(webhook.description.includes("-# #startup #ai"));
  assert.ok(webhook.fields.length <= 10);
  assert.equal(webhook.fields.find((f) => f.name === "Topics"), undefined);
  assert.equal(webhook.fields.find((f) => f.name === "Time (IST)")?.value, "4:00 PM – 6:30 PM");
  assert.equal(webhook.title, "Mumbai AI Hack");
  assert.deepEqual(webhook.image, { url: "https://example.com/poster.png" });
  assert.equal(webhook.thumbnail, undefined);
  assert.equal(webhook.footer.text, "devEvents • Hackathon • Techsnap (CC BY 4.0)");
  assert.equal(webhook.fields.find((f) => f.name === "Entry")?.value, "₹200");
  assert.equal(webhook.fields.find((f) => f.name === "Prize")?.value, "₹50,000");
  assert.equal(webhook.fields.find((f) => f.name === "Team size")?.value, "2–4");

  const distinctThumb = toWebhookEmbed({ ...item, thumbnailUrl: "https://example.com/thumb.png" });
  assert.deepEqual(distinctThumb.image, { url: "https://example.com/poster.png" });
  assert.deepEqual(distinctThumb.thumbnail, { url: "https://example.com/thumb.png" });

  const dupLocation = toWebhookEmbed(normalizeRecord({ title: "Meetup", venue: "Mumbai, India", city: "Mumbai" }, "events", "mumbai"));
  assert.equal(dupLocation.fields.find((f) => f.name === "Location")?.value, "Mumbai, India");
  const distinctLocation = toWebhookEmbed(normalizeRecord({ title: "Meetup", venue: "DevX", city: "Mumbai" }, "events", "mumbai"));
  assert.equal(distinctLocation.fields.find((f) => f.name === "Location")?.value, "DevX, Mumbai");

  const longDescItem = normalizeRecord(
    {
      title: "Long Event",
      description: `${"Line of details about this developer event.\n".repeat(30)}`,
    },
    "events",
    "mumbai",
  );
  const longDescEmbed = toWebhookEmbed(longDescItem);
  assert.ok(longDescEmbed.description.length <= 650);
  assert.ok(longDescEmbed.description.endsWith("..."));

  const freeEmbed = toWebhookEmbed(normalizeRecord({ title: "Free Meetup", free: true }, "events", "mumbai"));
  assert.equal(freeEmbed.color, 0x55ff55);
  assert.equal(freeEmbed.footer.text, "devEvents • Tech event • Techsnap (CC BY 4.0)");

  const unknownEmbed = toWebhookEmbed(normalizeRecord({ title: "Unverified Fee Meetup", free: false }, "events", "mumbai"));
  assert.equal(unknownEmbed.color, 0x55ffff);
  assert.equal(unknownEmbed.fields.find((f) => f.name === "Entry"), undefined);

  assert.equal(formatTime12Hour("00:05"), "12:05 AM");
  assert.equal(formatTime12Hour("12:30"), "12:30 PM");
  assert.equal(formatTopicHashtags(["startup-events", "funding-events", "entrepreneur-events"]), "#startup #funding #entrepreneur");
  assert.equal(formatTopicHashtags(["Quizzes & Treasure Hunt", "ai-events"]), "#quizzes #treasurehunt #ai");
});

test("extractMetaImage finds og:image and twitter:image safely", () => {
  const ogHtml = '<meta property="og:image" content="https://cdn.example.com/poster.jpg?w=800&amp;h=420">';
  assert.equal(extractMetaImage(ogHtml, "https://example.com/event"), "https://cdn.example.com/poster.jpg?w=800&h=420");

  const twHtml = '<meta content="/img/card.png" name="twitter:image">';
  assert.equal(extractMetaImage(twHtml, "https://example.com/event"), "https://example.com/img/card.png");

  const unsafeHtml = '<meta property="og:image" content="http://insecure.example.com/poster.jpg">';
  assert.equal(extractMetaImage(unsafeHtml, "https://example.com/event"), undefined);

  const descHtml = '<meta property="og:description" content="Join **24 hrs** of\nbuilding &amp; shipping.">';
  assert.equal(extractMetaDescription(descHtml), "Join **24 hrs** of\nbuilding & shipping.");

  const ldHtml = '<script type="application/ld+json">{"@type":"Event","description":"Full description here.\\nSecond line."}</script><meta property="og:description" content="Short...">';
  assert.equal(extractMetaDescription(ldHtml), "Full description here.\nSecond line.");
});

test("storage reads legacy postedKeys and prunes only expired inactive entries", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "devevents-test-"));
  const stateFile = path.join(tempDir, "state.json");

  try {
    await writeFile(
      stateFile,
      JSON.stringify({
        initialized: true,
        postedKeys: ["url:https://example.com/old-inactive", "url:https://example.com/old-active"],
        updatedAt: "2024-01-01T00:00:00.000Z",
      }),
      "utf8",
    );

    const state = await loadState(stateFile);
    assert.equal(state.initialized, true);
    assert.equal(state.postedKeys.size, 2);

    state.postedKeys.add("url:https://example.com/new");
    await saveState(state, {
      stateFile,
      now: new Date("2026-12-25T00:00:00.000Z"),
      activeKeys: new Set(["url:https://example.com/old-active"]),
      maxAgeDays: 365,
    });

    const saved = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal("url:https://example.com/old-inactive" in saved.posted, false);
    assert.equal("url:https://example.com/old-active" in saved.posted, true);
    assert.equal("url:https://example.com/new" in saved.posted, true);
    assert.equal(saved.postedKeys, undefined);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
