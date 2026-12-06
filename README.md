# MeatProxy

[![MeatProxy: Stop being your friends' AI.](docs/hero.png)](https://meatproxy.help)

**Stop being your friends' meat proxy for AI.**

**Try it: [https://meatproxy.help](https://meatproxy.help)**

Someone texts you a question they could have asked ChatGPT. Paste it into MeatProxy, send back the link, and they get a pixel-perfect ChatGPT page that types their question out for them, then drops them into a real ChatGPT, Claude, Perplexity, or Grok chat with the prompt already filled in.

- **Live:** [meatproxy.help](https://meatproxy.help)
- **Example link:** [meatproxy.help/share/Ux7ob2F8](https://meatproxy.help/share/Ux7ob2F8)
- **Promo video:** [marketing/meatproxy-promo.mp4](marketing/meatproxy-promo.mp4)

Zero runtime dependencies. Runs on plain Node.js locally, or on Cloudflare Workers + D1 in production.

## How it works

1. **Paste their question.** Your friend texts you something ChatGPT could have answered. Drop it into [meatproxy.help](https://meatproxy.help).
2. **Send the link.** You get a short `meatproxy.help/share/...` link that previews like a normal shared ChatGPT conversation.
3. **Watch it type.** They open it, a ChatGPT-style page types their question out for them, then forwards them to the real AI with the prompt already filled in.

---

## Features

| Feature | What it does |
| --- | --- |
| **1:1 ChatGPT UI** | Faithful ChatGPT layout in light, dark, and system themes, built with modern CSS (`light-dark()`, `field-sizing: content`, native `<dialog>` and `[popover]`) and crisp inline SVG icons. |
| **Stealth link previews** | `/share/:id` and `/c/:id` strip the web manifest and render target-matched OpenGraph / Twitter `summary_large_image` cards ("ChatGPT - Shared Conversation", "Claude - Shared Conversation", "Perplexity - Shared Thread", or "Grok - Shared Conversation") in Discord, iMessage, Slack, and X with zero MeatProxy branding in `<head>`. |
| **Animated typing playback** | An animated cursor types the question into the composer and presses send. Pause and skip controls, `prefers-reduced-motion` support, and a cancelable auto-open countdown. Append `?preview=1` to preview a link without incrementing open counts. |
| **Meat Proxy prompt context** | Optional (on by default) prompt wrapper that tells the target AI why your friend was sent there, so the answer arrives with a gentle roast. Toggle it in Settings. |
| **Multi-AI deeplinks** | One model picker for ChatGPT, ChatGPT Search, ChatGPT Temporary Chat, Claude, Perplexity, and Grok. On mobile, links use Universal Links so the native app opens when installed. |
| **Three tones** | Sarcastic, Chill, or Brutal playback copy. |
| **Counter-roast editing** | Edit the punchline inline before you send it. |
| **Meme receipt export** | Copy or download a high-DPI PNG screenshot of the exchange, rendered client-side on `<canvas>`. |
| **Long-prompt fallback** | Prompts that would push a deeplink past ~1,850 characters get a one-click copy-and-open flow plus a `/raw/:id` plain-text link the AI can fetch. |
| **Zero-PII stats** | Aggregate counters only (links minted, opens, exports, by AI / tone / wrapper). No prompt text, no IPs, no user IDs. |

---

## Project Structure

| Path | Role |
| --- | --- |
| `index.html` | App shell, homepage SEO / OpenGraph / Twitter metadata (between `<!-- OG:START -->` and `<!-- OG:END -->`). |
| `styles.css` | ChatGPT-accurate theming and layout. |
| `app.js` | Client app: composer, playback engine, settings, history, sharing. |
| `presets.js` | AI targets, deeplink builders, prompt wrappers, tone copy. Shared by browser, Node, and Worker. |
| `receipt.js` | High-DPI PNG meme receipt renderer. |
| `icons.js` | Inline SVG icon set. |
| `server.mjs` | Zero-dependency local Node server with JSON file storage in `data/`. |
| `worker.js` | Cloudflare Worker: API, stealth share embeds, `/raw/:id`, canonical host redirect. |
| `schema.sql` | D1 schema (`links`, `stats`). |
| `wrangler.jsonc` | Worker + D1 + static assets config. |
| `build.mjs` | Syntax-checks every module and copies static assets to `dist/`. |
| `favicon.svg`, `favicon-32.png`, `favicon-192.png`, `apple-touch-icon.png`, `site.webmanifest` | Icons and web app manifest (manifest stripped on `/share/:id` and `/c/:id`). |
| `og-home.png`, `og-share.png` | 1200x630 social preview cards (homepage and stealth share). |
| `marketing/` | 1080p promo video (`meatproxy-promo.mp4`), high-res logos (`logo.jpg`, `logo-cursor.jpg`), and launch tweet assets (`launch-tweet.jpg`, `tweet.png`, `tweet.html`, `tweet.txt`). |
| `_headers` | Cloudflare static-asset cache headers (1-day cache for OG cards and icons). |
| `robots.txt`, `sitemap.xml` | Crawl rules; share, raw, and API routes are disallowed. |

### Routes

| Route | Description |
| --- | --- |
| `GET /` | The app. |
| `GET /share/:id`, `GET /c/:id` | Shared link playback with stealth ChatGPT embed metadata and `noindex, nofollow`. |
| `GET /raw/:id` | Final prompt as `text/plain` for long-prompt fallback. |
| `POST /api/links` | Mint a short link. |
| `GET /api/links/:id` | Fetch a link record. |
| `POST /api/events` | Increment an aggregate counter. |
| `GET /api/stats` | Read aggregate counters. |

---

## Quick Start

Requires Node.js 20 or newer. There is nothing to install.

```bash
git clone https://github.com/NubsCarson/meatproxy.git
cd meatproxy
npm run dev
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Set `PORT` to use a different port. Links and counters are stored locally in `data/` (gitignored).

Build for deployment:

```bash
npm run build
```

This runs `node --check` on every module and writes the static client to `dist/`.

---

## Self-Host on Cloudflare Workers + D1

1. **Sign in to Cloudflare.**

   ```bash
   npx wrangler login
   ```

2. **Create a D1 database.**

   ```bash
   npx wrangler d1 create meatproxy-db
   ```

3. **Configure `wrangler.jsonc`.** Replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the `database_id` printed in the previous step.

4. **Apply the schema.**

   ```bash
   npm run db:migrate
   ```

   This runs `npx wrangler d1 execute meatproxy-db --remote --file=schema.sql`.

5. **Build and deploy.**

   ```bash
   npm run deploy
   ```

6. **Attach a custom domain (optional).** Uncomment the `routes` block in `wrangler.jsonc` (add a comma after the closing `]` of `d1_databases`) and set your hostname:

   ```jsonc
   "routes": [
     { "pattern": "your-domain.example", "custom_domain": true }
   ]
   ```

   Redeploy with `npm run deploy`. Alternatively, add the domain in the Cloudflare dashboard under **Workers & Pages > meatproxy > Settings > Domains & Routes**.

> To keep a private config with your real database ID and routes, copy `wrangler.jsonc` to `wrangler.local.jsonc` (gitignored) and deploy with `npx wrangler deploy -c wrangler.local.jsonc`.

---

## Privacy and Security

- **Aggregate counters only.** Stats are anonymous event totals by AI target, tone, and wrapper. No prompt text is ever counted.
- **No tracking.** No IP addresses, user agents, cookies, fingerprints, or third-party analytics are logged or stored.
- **Shared links stay out of search.** `/share/:id` and `/c/:id` send `noindex, nofollow`, and `robots.txt` disallows `/share/`, `/c/`, `/raw/`, and `/api/`.
- **Locked-down raw prompts.** `/raw/:id` is served as `text/plain` with `Content-Security-Policy: default-src 'none'` and `X-Robots-Tag: noindex, nofollow`.
- **Escaped server-side injection.** Link data embedded into HTML is JSON-serialized and escaped (`<`, `>`, `&`, U+2028, U+2029) to prevent script injection; metadata attributes are HTML-escaped.
- **Not affiliated** with OpenAI, Anthropic, Perplexity, or xAI. MeatProxy is a parody and deeplink utility; all trademarks belong to their owners.

---

## Contributing

Issues and pull requests are welcome at [github.com/NubsCarson/meatproxy](https://github.com/NubsCarson/meatproxy/issues). Run `npm run build` before opening a PR.

## License

[MIT](LICENSE)
