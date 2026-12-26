# devEvents

[![CI](https://github.com/SpanzZzy/devEvents/actions/workflows/ci.yml/badge.svg)](https://github.com/SpanzZzy/devEvents/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520.11-339933?logo=node.js&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-0-blue)

A **zero-dependency** Discord webhook notifier that tracks curated tech events and hackathons via [Techsnap](https://techsnap.in) and posts newly discovered listings on a schedule using GitHub Actions—no server, no database, and no always-on Discord bot required.

The default configuration tracks **Mumbai** (in-person and hybrid events), and can be adapted to any supported Indian city—or include online listings—using `config.json` or a GitHub Actions variable.

---

## Features

- **Zero dependencies:** Runs purely on Node.js built-ins (`fetch`, `node:fs`, `node:test`)—no `npm install` needed in CI or locally.
- **Smart client-side hackathon filtering:** Techsnap's hackathons feed is all-India and ignores `?city=` / `?online=0`, so `devEvents` fetches it once and filters by city (including common aliases like `bengaluru` ↔ `bangalore`, `delhi-ncr` ↔ `delhi`), `includeOnline`, and skips `closed` listings.
- **Clean, minimal Discord embeds:**
  - Plain, non-linked titles with compact `Register / Apply · View details` links.
  - Event descriptions pulled from **JSON-LD** (`og:description` / `meta[name="description"]` fallback), rendered concisely in a Discord `>` blockquote with repeated leading titles stripped.
  - Automatic event posters pulled from `og:image` / `twitter:image` (official Luma/Meetup/event posters first, Techsnap OG card fallback), with a thumbnail only when a distinct image is available.
  - **12-hour IST** timestamps and `-# #hashtag` topic subtext.
  - Plain-text source attribution in the footer (`devEvents • Tech event • Techsnap (CC BY 4.0)`).
  - Honest pricing colors based on Minecraft color codes:
    | Pricing | Color | Behavior |
    |---|---|---|
    | Free (`free: true`) | `#55FF55` (`&a`) | Shows `Entry: Free` |
    | Paid (`fee_inr > 0`) | `#FF5555` (`&c`) | Shows `Entry: ₹<amount>` |
    | Unknown (no `fee_inr`, unverified) | `#55FFFF` (`&b`) | Omits `Entry` instead of guessing |
  - Rich hackathon fields when available: `Deadline`, `Prize` (fixes `prize_text` / `prize_inr` / object-array formatting), `Team size`, `Registered`, `Tracks`, and `Eligibility`.
- **Reliable duplicate prevention:**
  - Keys are normalized registration/application URLs (lowercase host, stripped hashes, trailing slashes, and `utm_*`/`ref` params) **without** a feed-type prefix, so cross-feed or multi-city duplicates post only once.
  - Atomic state saves (`data/state.json.tmp` → rename) with timestamped entries and automatic pruning of inactive entries older than 365 days.
  - Per-run cap (`MAX_POSTS_PER_RUN`) so bulk upstream imports queue cleanly instead of flooding Discord.
- **Retry & rate-limit handling:** Handles Discord `429` (`retry_after`) and `5xx` responses with up to 5 attempts and exponential fallback.

---

## Example Embed (Mumbai)

### Preview

<table>
  <tr>
    <td align="center"><strong>Tech Event</strong><br><img src="docs/screenshots/devEvents-Event.png" alt="Mumbai tech event Discord embed" width="320"></td>
    <td align="center"><strong>Hackathon</strong><br><img src="docs/screenshots/devEvents-Hackathon.png" alt="Mumbai hackathon Discord embed" width="320"></td>
  </tr>
</table>

### Rendered structure (example)

```text
▎ Global Startups Club | Startup Networking Mumbai 2026    [Thumbnail]
▎
▎ > Join founders, builders, and early-stage teams in Mumbai
▎ > for demos, open networking, and Q&A.
▎
▎ Register / Apply · View details
▎
▎ -# #startup #entrepreneur
▎
▎ Date           Time (IST)         Mode
▎ 26 Dec 2026    2:00 PM – 5:00 PM  In person
▎
▎ Location                  Organiser
▎ DevX, Mumbai              Mumbai Startups & Business Meetups
▎
▎ [ Event Poster Image ]
▎
▎ devEvents • Tech event • Techsnap (CC BY 4.0)
```

*(Color bar: `#55FF55` for Free, `#FF5555` for confirmed Paid with fee, `#55FFFF` when pricing isn't verified.)*

---

## How It Works

```text
GitHub Actions cron (4×/day)
        │
        ▼
Fetch Techsnap JSON feeds
  ├── events/feed.json?city=<city>   (filtered server-side)
  └── hackathons/feed.json           (fetched once, filtered client-side)
        │
        ▼
Normalize, deduplicate & compare against data/state.json
        │
        ├── First run? Record baseline IDs (no channel flood)
        └── Later runs? Take up to MAX_POSTS_PER_RUN unseen listings
                │
                ▼
        Fetch JSON-LD / og:description & og:image (per new item only)
                │
                ▼
        POST minimal embed to DISCORD_WEBHOOK_URL (429/5xx retries)
                │
                ▼
        Atomically update & commit data/state.json [skip ci]
```

---

## Quick Start (GitHub Actions + Discord Webhook)

### 1. Create a Discord webhook

1. Open your target Discord channel → **Edit Channel → Integrations → Webhooks**.
2. Create a webhook (e.g. `devEvents`) and copy its URL.
3. Keep the URL private—anyone with it can post to that channel.

### 2. Configure cities & filters (`config.json`)

```json
{
  "name": "devEvents",
  "cities": ["mumbai"],
  "includeTechEvents": true,
  "includeHackathons": true,
  "includeOnline": false,
  "eventTopics": []
}
```

| Field | Description |
|---|---|
| `name` | Webhook username and footer label (default: `devEvents`). |
| `cities` | Lowercase city slugs, e.g. `["mumbai"]` or `["mumbai", "bangalore"]`. Common aliases (`bengaluru`, `delhi-ncr`, `new-delhi`, `gurugram`, `kochi`) are matched automatically. |
| `includeTechEvents` | Include Techsnap's curated tech-events feed (`true`/`false`). |
| `includeHackathons` | Include Techsnap's hackathons feed (`true`/`false`). |
| `includeOnline` | Include online-only listings (`true`/`false`). |
| `eventTopics` | Optional topic slugs for tech events (e.g. `["ai-events"]`, `["genai-events"]`). Leave `[]` for all topics. |

### 3. Set up your GitHub repository

1. Fork or copy this repository to your account.
   > **Privacy tip:** On a **public** repo, Actions run logs and `data/state.json` (which contains posted event URLs/slugs) are publicly visible—only Secrets are hidden. If you want your tracked city, state, and run logs kept private, use a **private** repository (GitHub Free includes ~2,000 free Linux Actions min/month; this workflow uses ~30–60 min/month).
2. Go to **Settings → Secrets and variables → Actions → Secrets**.
3. Add a repository secret named `DISCORD_WEBHOOK_URL` with your Discord webhook URL.
4. *(Optional)* Add repository **Variables** to customize behavior without editing `config.json`:

| Variable | Purpose | Default |
|---|---|---|
| `DEVEVENTS_CITIES` | Comma-separated city override (e.g. `bangalore` or `mumbai,delhi`) | `config.json` `cities` |
| `POST_EXISTING_ON_FIRST_RUN` | Set `true` to post a small batch during the first baseline run | `false` |
| `INITIAL_POST_LIMIT` | Listings to post on the first run when enabled (`1`–`10`) | `3` |
| `MAX_POSTS_PER_RUN` | Max new listings posted per run (`1`–`25`); extras queue for the next run | `10` |

### 4. Enable & run

1. Open the **Actions** tab and enable workflows if prompted.
2. Select **devEvents updates → Run workflow** to trigger your first run.
3. Scheduled runs execute **4× daily** (`17 2,8,14,20 * * *` UTC):
   - **07:47 AM IST** (`02:17 UTC`)
   - **01:47 PM IST** (`08:17 UTC`)
   - **07:47 PM IST** (`14:17 UTC`)
   - **01:47 AM IST** (`20:17 UTC`)

*(Note: GitHub may delay scheduled workflows by a few minutes during peak load. If you copy this repo with an existing `data/state.json`, clear/delete `data/state.json` before your first run if you want a fresh baseline for a different city.)*

---

## Project Structure

```text
.github/workflows/
  ci.yml              # Runs syntax checks & unit tests on push/PR
  devevents.yml       # Scheduled Discord webhook notifier + state commit
config.json           # Default configuration (Mumbai)
data/
  state.json          # Sample Mumbai baseline / deduplication state
src/
  config.js           # Loads config.json + DEVEVENTS_CITIES override
  github-actions.js   # Webhook runner, retry logic, baseline & post cap
  storage.js          # Atomic state read/write, legacy migration, pruning
  techsnap.js         # Techsnap feed client, filters, dedupe, page metadata
  webhook-format.js   # Discord embed builder (colors, 12-hr IST, blockquote, footer)
test/
  devevents.test.js   # Zero-dependency node:test unit suite
```

---

## Local Testing & Development

Requires **Node.js 20.11+** (Actions runs **Node 24**). No `npm install` needed.

```bash
# Syntax check all source and test files
npm run check

# Run unit tests
npm test

# Run once locally with your webhook URL
DISCORD_WEBHOOK_URL="https://discord.com/api/webhooks/..." npm run run-once
```

---

## Data Sources & Attribution

`devEvents` reads public JSON feeds from [Techsnap](https://techsnap.in):

- Tech events: `https://techsnap.in/events/feed.json?city=CITY`
- Hackathons: `https://techsnap.in/hackathons/feed.json`

Announcements include plain-text `Techsnap (CC BY 4.0)` attribution in the embed footer. See Techsnap's [events widget docs](https://techsnap.in/events/widget), [hackathons widget docs](https://techsnap.in/hackathons/widget), and [source methodology](https://techsnap.in/events/about) for coverage details and license terms.

---

## Troubleshooting

- **Workflow missing:** Ensure `.github/workflows/devevents.yml` is on the default branch (`main`) and Actions are enabled.
- **HTTP 401 / 404 from Discord:** Recreate the webhook and update the `DISCORD_WEBHOOK_URL` secret.
- **First run posts nothing:** Expected on a fresh state—it records existing listings as a baseline so your channel isn't flooded.
- **State not saving back:** Confirm the workflow has `contents: write` permission and branch protection isn't blocking `github-actions[bot]`.
- **Scheduled runs pause:** GitHub disables scheduled workflows after 60 days without repo activity; re-enable from the Actions tab.
- **No events for a city:** Double-check the lowercase city slug and verify Techsnap has upcoming listings for it.
