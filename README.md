# Gravito

Gravito is a browser game by Diego Soranzo. Arrange 3–9 words between two poles and see how closely your associations match your friends’ choices.

## How to play

1. Create a room and share its six-digit code. The host chooses the number of rounds and cards (3–9, default 7) and can add GravitAI.
2. Everyone, including the Master, secretly orders the same set of words. Drag each word toward the pole it fits best, then confirm.
3. The Master reveals cards alternately from the top and bottom toward the center. Each word appears on every board. Take turns explaining your choices.

Start each round with floor(cards² / 2) points and lose one for each place a word differs from the Master’s order. The Master earns the best other player’s score. The role rotates each round and the highest total wins. Two players share a score and see a bar chart of completed rounds instead of standings and pair comparisons. The closest pair earns no extra points.

With GravitAI in the room, the host can enable **Always Master**. In this mode, the host reveals the cards and only humans score and appear in the standings. Select any revealed card to revisit its explanation or open **GravitAI explanations** in the round summary.

## Installation and local storage

Install from Chrome on Android or use **Share → Add to Home Screen** in Safari on iOS. After the first online load, the service worker caches the app, rules and decks. **Offline practice** runs five unscored rounds locally. Multiplayer and GravitAI require a connection.

Your browser remembers your language, night mode and sound preferences, along with vibration settings on supported phones. Each player can switch languages independently. When the host adds GravitAI successfully, the browser stores the eight-digit PIN in local storage. The server checks it again on every addition. If rejected, the app clears the saved PIN and prompts for a replacement.

The current tab stores the session token and draft. Return to the same tab, wait for automatic reconnection or press **Reconnect** if prompted. Reloading the tab also works. The room survives a host disconnect. Wait for the host or Master to return for actions that require them. If the host permanently loses the session, create a new room.

## Run locally

Use Node.js 24 from the repository root. Local development requires no Cloudflare or OpenAI account.

```sh
npm ci
npm run build
npm run dev
```

Open http://127.0.0.1:8787. Rebuild after client changes. Vite produces the app in `dist/`, then `scripts/cache.mjs` generates the service worker and cache version from the built files.

### Verify changes

```sh
npm test
npm run build
npx wrangler deploy --dry-run
npm run test:rooms
npm run test:ai
npx playwright install --with-deps chromium
GRAVITO_TEST_AI_MOCK=1 npm run test:e2e
```

The room tests use local workerd and SQLite. The AI tests simulate provider responses. Keep the mock configuration in `tests/` local. To reuse an installed browser, set `CHROMIUM_PATH`. For the installability check, set `PWA_CHROMIUM_PATH` to a full Chrome or Chromium executable.

## Architecture

- The `gravito` Cloudflare Worker serves the PWA and accepts same-origin WebSockets at `/api/rooms/<code>`. Players can use different networks. The host controls progression without running a server or opening ports.
- Each room uses one SQLite-backed `GameRoom` Durable Object. It persists sessions, private orders and AI operations, validates commands and expires after 24 hours of inactivity. Positions become public one word at a time. Complete orders appear only in results.
- Cloudflare limits each IP at each location to approximately 20 creations and 120 other connections per minute. Each socket allows 40 commands per 10-second window, excluding automatic pings.
- `src/engine.ts` controls rounds and `src/scoring.ts` calculates scores. The Worker reads `src/data/words.csv` and `src/data/poles.csv` as plain text. Each word has adjacent English and Italian labels. Each pole pair has two such groups. Keep shared labels consistent across files and avoid embedded commas. The server uses English labels for new rounds. Clients recognize either label so that saved Italian rounds still work.

### Drawing cards

The host chooses the word draw in the lobby. Guests see the selection in their language. Rematches keep the setting. Offline practice uses Balanced.

- **Random** draws from all 400 pairs and 800 words without using history. No hand can repeat a word or include its poles.
- **Balanced** (default) combines the 120 pairs in `src/data/pools.csv` with 120 more in `src/data/bridges.csv`. One word comes from each side, except in three-card hands which use just one randomly selected side. One third of the hand, rounded down, comes from the full word deck. The remaining words come from the flexible group.
- **Close links** uses only `pools.csv`. Draw one word from each group, or two from each side and one flexible word for six or more cards. Fill the remaining slots from the same pool, with a ceiling of half the hand rounded up per group.

Both curated modes track the last 30 draws privately across rematches, avoiding recent pairs, the five most recent themes and previously drawn words. If necessary the oldest words become available first. Only the Master determines the scoring order.

Each pool row references a pair by its two English labels in `poles.csv`. The three word columns contain pipe-separated English keys from `words.csv` for the first side, flexible associations and the second side. Keep each word unique within the row and omit the poles themselves. The theme groups related contrasts for rotation.

## Deploy to Cloudflare

1. Verify your Cloudflare account. Register a free `workers.dev` subdomain if prompted under **Workers & Pages**. Copy the account ID from **Overview**. The workflow creates the Worker and SQLite classes.
2. Under **My Profile → API Tokens → Create Token**, create a custom token with **Account → Workers Scripts → Edit** scoped to the Gravito account. Save it when issued. The default domain needs no DNS or Workers Routes permissions.
3. In the official GitHub repository, open **Settings → Secrets and variables → Actions**. Save `CLOUDFLARE_API_TOKEN` as a repository secret and `CLOUDFLARE_ACCOUNT_ID` as a variable. The variable enables deployment. Keep credentials out of source control.
4. Merge the reviewed pull request into `main`. The **Gravito** workflow verifies changes before deploying the Worker, assets and migrations in `wrangler.jsonc`. Pull requests run checks only. If configured after merging, select **Actions → Gravito → Run workflow → main**. Avoid setting up a second Cloudflare build.
5. Find the actual URL in the deploy job output, typically `https://gravito.<subdomain>.workers.dev`. Use the same address for everyone. Complete a round across mobile data and Wi-Fi, then reload both tabs.
6. If migrating from GitHub Pages, leave the old site available until verification finishes. Removing its workflow leaves the last deployment online. Rooms, caches and sessions are separate across origins. Let games finish, share the new URL and reinstall the PWA before choosing **Settings → Pages → Unpublish site**.

## Optional AI setup

In **Workers & Pages → gravito → Settings → Variables and Secrets**, add all three values as secrets and select **Deploy**. They persist across GitHub deployments.

| Secret | Value |
| --- | --- |
| `OPENAI_API_SECRET` | Dedicated OpenAI project key with access to the Responses API and selected model |
| `GRAVITO_AI_ACCESS_PIN` | Eight random digits, including any leading zeros. Share only with authorized hosts. |
| `AI_PRICING` | `gpt-6-luna:<input>:<output>` with verified maximum rates in nanodollars per token |

Check the [official pricing](https://developers.openai.com/api/docs/pricing/) for your project’s standard tier. Multiply each USD price per million tokens by 1,000 and round up to a positive integer. Use the highest applicable input rate, including cache writes. Leave `AI_PRICING` unset if uncertain. Mock values are for testing only. The Worker checks format and model identity but cannot verify your contract or future price changes.

To change the default GPT-6 Luna model, update `AI_MODEL` in `wrangler.jsonc` and the model ID and both rates in `AI_PRICING`. Mismatches disable AI. Use a token-billed text model supporting Responses, structured output, `reasoning.effort=none` and the limits below. To disable AI, set `AI_ENABLED` to `"false"` or remove the key. Pending calls may finish.

### Privacy and spending limits

- The shared `AIBudget` blocks new authorizations after five failed PINs in a room or 30 globally within ten minutes. Authorized games continue.
- The provider receives the English poles, 3–9 alphabetized English words and the languages of connected humans. The request omits roles, names, PINs, room codes and player orders. The Worker validates one placement per word and one explanation per requested language. Each card releases its own explanations when revealed. If a new language is unavailable, the client displays an available version until the next round.
- Each attempt reserves 8,192 input and 1,024 output tokens, with a 4,096-byte request body limit. The estimated USD 2 daily budget resets at midnight UTC. Only valid usage within bounds reduces the reservation. Monitor OpenAI usage separately. Estimates depend on configured rates and exclude Cloudflare and other applications.
- For an initial paid trial, set `AI_ACCEPTANCE` to `"true"` before adding secrets. This adds cumulative limits of three attempts and an estimated USD 5 within the daily limits. Restore `"false"` for normal use.
- Requests time out after 12 seconds. On failure, the host can retry once with a new reservation or restart without AI. A server restart does not automatically repeat an interrupted call.
