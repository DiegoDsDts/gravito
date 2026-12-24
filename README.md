# Gravito

Arrange seven words between two poles and try to match the Master’s choices. Play in a browser with up to 20 participants, practice alone without scoring, or add GravitAI if the server has it enabled.

## Choose a language

Use the **EN / IT** selector in the header at any time. The app starts in Italian for Italian browsers and English otherwise. It remembers your choice on this device. Changing language keeps your room, card order and score. Other players can choose independently.

## Play a game

1. Enter a name, create a room and share the six-digit code privately. Anyone who knows it can join from their own device while the room is in the lobby.
2. The host chooses 1–30 rounds. **Classic pairs** draws a preset pair. **Random poles** draws two distinct poles independently from the full deck. Both modes randomize which pole appears at the top.
3. Everyone, including the Master, arranges the same seven words in secret. Drag each word toward the pole it fits best, then press **Confirm**. With a keyboard, focus a card and use ↑ or ↓. You can also pick it up with Space, move it and press Space again to drop it or Esc to cancel.
4. Once everyone confirms, the Master reveals positions **1, 7, 2, 6, 3, 5, 4**. Each reveal shows the same word on all boards. Take turns explaining your choices, starting with the Master. Scroll sideways to see more players. The Master’s board stays visible.
5. The host opens **Round summary** and advances the game. The Master role rotates in joining order.

The host can add GravitAI with an eight-digit access code, including for a two-player game. Its explanation appears below the boards one word at a time. When the AI is Master, the host reveals its cards.

### Scoring

Distance is the sum of the seven absolute position differences from the Master’s list. Each player earns **24 − distance** points, from 0 to 24. A word placed third instead of fifth costs 2 points. The badge shows the loss. Colors run from green for a match to red for a six-place gap.

The Master earns the best other player’s **round score**. The Master’s card colors use the smallest gap **for each word**, which can come from different players. The highest total wins. Two players share a score and aim for the highest total together.

**Standings** shows completed rounds. The summary also compares every pair, including pairs without the Master, using 24 minus the distance between their lists. Tap the unique closest pair to compare both boards by color without scores. Tied pairs receive no highlight. This comparison awards no extra points. Pair names and players tied in the standings appear in alphabetical order.

### Install and reconnect

On Android, open the HTTPS address in Chrome and choose **Install app** or **Add to Home screen**. On iPhone or iPad, use Safari’s **Share → Add to Home Screen** and enable **Open as Web App** if available. After the first online load, the home screen and rules work offline. Playing requires a connection.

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
- The provider receives instructions, role, poles and seven words. Names, PINs, room codes and other players’ orders stay on the server. GravitAI supplies English and Italian explanations in one response. The Worker validates both versions for all seven unique placements and releases each explanation only when that card is revealed. Older saved rounds may have only the original explanation.
- Each attempt reserves 8,192 input and 768 output tokens, with a 4,096-byte request body limit. Daily limits are 60 attempts and an estimated USD 2, resetting at midnight UTC. Only valid usage within bounds reduces the reservation. Monitor OpenAI usage separately. Estimates depend on configured rates and exclude Cloudflare and other applications.
- For an initial paid trial, set `AI_ACCEPTANCE` to `"true"` before adding secrets. This adds cumulative limits of three attempts and an estimated USD 5 within the daily limits. Restore `"false"` for normal use.
- Requests time out after 12 seconds. On failure, the host can retry once with a new reservation or restart without AI. A server restart does not automatically repeat an interrupted call.
