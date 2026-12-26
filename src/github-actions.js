import { fetchAllListings, resolveEventMetadata } from "./techsnap.js";
import { loadState, saveState } from "./storage.js";
import { toWebhookEmbed } from "./webhook-format.js";
import { config, cityLabel } from "./config.js";

const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
const postExistingOnFirstRun = process.env.POST_EXISTING_ON_FIRST_RUN?.toLowerCase() === "true";
const initialPostLimit = Math.max(1, Math.min(10, Number(process.env.INITIAL_POST_LIMIT) || 3));
const maxPostsPerRun = Math.max(1, Math.min(25, Number(process.env.MAX_POSTS_PER_RUN) || 10));

if (!webhookUrl) {
  throw new Error("Missing DISCORD_WEBHOOK_URL. Add it under GitHub repository Settings → Secrets and variables → Actions.");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendWebhook(embed) {
  const url = new URL(webhookUrl);
  url.searchParams.set("wait", "true");

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: config.name,
        embeds: [embed],
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (response.ok) return;

    const body = await response.text().catch(() => "");
    if (response.status === 429 || response.status >= 500) {
      const retryAfterHeader = Number(response.headers.get("retry-after"));
      let retryAfterBody;
      try {
        retryAfterBody = JSON.parse(body).retry_after;
      } catch {
        // Ignore a non-JSON error body.
      }
      const waitSeconds = Number.isFinite(retryAfterBody)
        ? retryAfterBody
        : Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? retryAfterHeader
          : attempt * 2;

      if (attempt < 5) {
        console.warn(`[discord] HTTP ${response.status}; retrying in ${waitSeconds}s (attempt ${attempt}/5).`);
        await sleep(Math.min(waitSeconds * 1000, 30_000));
        continue;
      }
    }

    throw new Error(`Discord webhook returned HTTP ${response.status}: ${body.slice(0, 500)}`);
  }
}

async function main() {
  const { listings, errors } = await fetchAllListings();
  if (errors.length) console.warn(`[feeds] ${errors.join(" | ")}`);
  if (!listings.length && errors.length) {
    throw new Error("No feed could be read successfully; state was not changed.");
  }

  const activeKeys = new Set(listings.map((item) => item.key));
  const state = await loadState();

  if (!state.initialized) {
    if (errors.length) {
      throw new Error("Initial baseline paused because at least one feed failed. The next run will retry without losing older listings.");
    }

    let posted = 0;
    let failed = 0;
    const initialKeys = new Set(
      postExistingOnFirstRun
        ? listings.slice(0, initialPostLimit).map((item) => item.key)
        : [],
    );

    for (const item of listings) {
      if (initialKeys.has(item.key)) {
        try {
          const meta = await resolveEventMetadata(item);
          if (meta.imageUrl) item.imageUrl = meta.imageUrl;
          if (meta.description) item.description = meta.description;
          await sendWebhook(toWebhookEmbed(item));
          state.postedKeys.add(item.key);
          posted += 1;
          await sleep(1100);
        } catch (error) {
          failed += 1;
          console.error(`[post-failed] ${item.title}: ${error.message}`);
        }
      } else {
        state.postedKeys.add(item.key);
      }
    }

    state.initialized = true;
    await saveState(state, { activeKeys });
    console.log(`[baseline] Recorded ${listings.length} existing listings; posted ${posted}; ${failed} failed.`);
    if (failed > 0) process.exitCode = 1;
    return;
  }

  const unseen = listings.filter((item) => !state.postedKeys.has(item.key));
  const batch = unseen.slice(0, maxPostsPerRun);
  const deferred = Math.max(0, unseen.length - batch.length);

  let posted = 0;
  let failed = 0;
  for (const item of batch) {
    try {
      const meta = await resolveEventMetadata(item);
      if (meta.imageUrl) item.imageUrl = meta.imageUrl;
      if (meta.description) item.description = meta.description;
      await sendWebhook(toWebhookEmbed(item));
      state.postedKeys.add(item.key);
      await saveState(state, { activeKeys });
      posted += 1;
      console.log(`[posted] ${item.title}`);
      await sleep(1100);
    } catch (error) {
      failed += 1;
      console.error(`[post-failed] ${item.title}: ${error.message}`);
    }
  }

  if (posted === 0 && !errors.length) {
    await saveState(state, { activeKeys });
  }

  const deferredNote = deferred > 0 ? ` (${deferred} queued for next run)` : "";
  console.log(`[complete] Checked ${listings.length} listings across ${config.cities.map(cityLabel).join(", ")}; posted ${posted} new listings${deferredNote}; ${failed} failed.`);
  if (errors.length || failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`[fatal] ${error.stack ?? error.message}`);
  process.exitCode = 1;
});
