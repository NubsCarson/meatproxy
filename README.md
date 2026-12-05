# MeatProxy

**Ask ChatGPT instead of using your friend as a meat proxy.**

Live demo: [https://meatproxy.nubs.site](https://meatproxy.nubs.site)

MeatProxy is a zero-dependency, 1:1 ChatGPT UI parody and AI prompt deeplink generator. Paste the question your friend just texted you, get an auto-copied stealth `/share/:id` link, and let the animated cursor walk them through typing it into ChatGPT, Claude, Perplexity, or Grok.

## Features

- **1:1 ChatGPT interface:** Light, dark, and system themes using modern CSS (`light-dark()`, `field-sizing: content`, native `<dialog closedby="any">`, `[popover]`), crisp Lucide SVG icons, and zero emojis.
- **Stealth `/share/:id` links:** Clean short URLs with ChatGPT OpenGraph previews and a stateless `CompressionStream('deflate-raw')` `/?c=...` fallback when no backend is available.
- **Multi-AI routing:** Single top-left model picker supporting ChatGPT, ChatGPT Search, ChatGPT Temp Chat, Claude, Perplexity, and Grok.
- **3 simple tones + Meat Proxy context:** Choose between Sarcastic, Chill, or Brutal playback copy, with an optional "Meat Proxy context" toggle in Settings (on by default) that tells the target AI why they were sent there.
- **Snappy playback & meme export:** Animated cursor tutorial with pause/skip controls, reduced-motion support, cancelable 5-second auto-open countdown, mobile Universal Link handling, inline counter-roast editing, and PNG meme screenshot export.
- **Long-prompt safety:** Automatic 1,850-character URL guard with 1-click copy-and-open plus `/raw/:id` plain-text prompt links.
- **Zero dependencies:** Runs locally on plain Node.js (`server.mjs`) or globally at the edge on Cloudflare Workers + D1 (`worker.js`).

## Local Development

Requires Node.js 20+ (no `npm install` needed).

```bash
npm run dev
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Local links and aggregate counters are stored in `data/` (gitignored).

### Build & Syntax Check

```bash
npm run build
```

Validates all `.js` / `.mjs` modules with `node --check` and writes static client assets to `dist/`.

## Self-Hosting on Cloudflare Workers + D1

1. Install Wrangler (globally or via `npx wrangler`) and sign in:

   ```bash
   npx wrangler login
   ```

2. Create a D1 database:

   ```bash
   npx wrangler d1 create meatproxy-db
   ```

3. Copy the returned `database_id` into `wrangler.jsonc` (replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`). Optionally uncomment the `routes` block in `wrangler.jsonc` to bind a custom domain.

4. Apply the D1 schema:

   ```bash
   npm run db:migrate
   ```

5. Build and deploy:

   ```bash
   npm run deploy
   ```

## Privacy & Zero-PII Design

- MeatProxy does not log IP addresses, user agents, cookies, or tracking identifiers.
- Aggregate counters in `/api/stats` store only anonymous event totals by target AI, tone, and wrapper type — never prompt text or user data.
- Parody and AI deeplink utility only; not affiliated with OpenAI, Anthropic, Perplexity, or xAI.

## License

[MIT](LICENSE)
