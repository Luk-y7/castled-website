# Castled website

The marketing site for Castled, served at castled.pages.dev. Plain HTML and CSS, with no build step and no framework.

## Pages

| File | Page |
| --- | --- |
| `index.html` | Home |
| `how-it-works.html` | How it works |
| `pricing.html` | Pricing |
| `faq.html` | FAQ |
| `early-access.html` | Early access application form |
| `privacy.html` | Privacy Policy |
| `terms.html` | Terms of Service |
| `assets/board.png` | The chess board picture used on Home and How it works |
| `assets/favicon.svg` | Browser tab icon |
| `functions/api/early-access.js` | Cloudflare Pages Function that receives and stores early access applications |

## Preview

Open `index.html` in a browser, or run `npx serve .` in this folder and open the address it prints. The early access form needs the Function, so it only works on Cloudflare or under `npx wrangler pages dev . --kv EARLY_ACCESS` (local test storage, nothing is sent anywhere).

## Deploying

Cloudflare Pages deploys this repo from `main` automatically. There is no build step. The build output directory is the repo root.

## Early access form setup

The form posts to `/api/early-access`, which saves each application in Workers KV. This is already set up for the `castled` project (namespace `castled-early-access`, bound as `EARLY_ACCESS`). If you ever recreate the project, do this once in the Cloudflare dashboard:

1. Storage & databases > KV > Create a namespace, for example `castled-early-access`.
2. Workers & Pages > `castled` > Settings > Bindings > Add > KV namespace. Variable name `EARLY_ACCESS`, pick that namespace, save. Then redeploy (Deployments > the latest one > Retry deployment) so the binding takes effect.
3. Optional: add a plain-text variable `EARLY_ACCESS_WEBHOOK` with a Discord or Slack incoming-webhook URL to get a message for each application.

Until step 2 is done, the form shows "your application wasn't sent" and points people to the contact email. It never claims success without saving.

Applications are stored under the key `email:<lowercased address>`, so applying twice updates one entry. To read them: KV > the namespace > View, or `npx wrangler kv key list --namespace-id <id>` and `npx wrangler kv key get "email:someone@example.com" --namespace-id <id>`.

## Before you change things

- `index.html` has the Google site verification tag in `<head>`. Keep it.
- Keep `privacy.html` and `terms.html` at these paths. Your Twitch and Google app settings probably link to them.
- The early access form stores answers in Cloudflare (see "Early access form setup"). If you move them somewhere else, update the "Early access applications" section of the Privacy Policy to match.
- The options on the form (Twitch, Mac, and so on) are also listed in `functions/api/early-access.js`. If you rename an option on the page, rename it there too, or the form will reject it.
- Every page is self-contained. The header and footer are repeated on each page, so change them on every page.
- Chess.com wording: the site may say "Compatible with Chess.com" and "Not affiliated with Chess.com", plus factual answers in the FAQ and legal pages. Don't use Chess.com's logo, piece sets, board colors or feature names.
- Colors: background `#0B0C10`, panels `#141519`, lines `#24262C`, text `#E9EAEE`, `#9FA3AD` and `#7E828C`, accent `#5CC8FF`, amber `#F2B544`. Red `#FF5A36` means "live" and is used for nothing else. Fonts: Inter, and IBM Plex Sans for the wordmark.
- The scroll effects use CSS scroll-driven animations. Browsers without them, and people with reduced motion turned on, get a still page.

## Credits

The chess pieces in `assets/board.png` are Papercut by Nikolay Anzarov, licensed CC BY 4.0. The credit is on `terms.html`.
