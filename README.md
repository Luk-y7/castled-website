# castled.live website

The marketing site for castled.live, served at https://castled.live. Plain HTML and CSS, with no build step and no framework. The product name is written `castled.live` (lower case, even at the start of a sentence) everywhere a visitor can see it.

## Address and redirects

- The site's address is **https://castled.live**. Pages use clean URLs: `/privacy`, `/faq`, `/pricing`, `/how-it-works`, `/early-access`, `/release-notes`, `/terms`.
- `castled.pages.dev` and `www.castled.live` redirect to `castled.live`, with the same path and query (`functions/_middleware.js`). GET and HEAD get a 301; every other method gets a 308, so a form POST keeps its method and body. Everything else is served as normal: `castled.live` itself, localhost, and preview deployments (`<hash>.castled.pages.dev`), which keep their pages.dev address and are not redirected.
- Cloudflare setup: Workers & Pages > `castled` > Custom domains lists `castled.live` and `www.castled.live`. The Pages project is still named `castled`, and that does not change.
- **The redirect only works once `castled.live` is attached as a custom domain and loads.** Until then it would send visitors to an address that does not answer. So push the redirect only after https://castled.live/ loads in a browser.
- The redirect target is a fixed host in the code, never taken from the request, so a crafted path or Host header cannot send anyone to another site.
- The middleware matches every path, so every request to the site now runs the Function (Cloudflare counts those against the free Workers plan's daily Functions requests; check its current limit if the site gets busy).
- Every page has `<link rel="canonical" href="https://castled.live/<page>">` in its head (the home page is `https://castled.live/`). Add one to any new page, using the clean path without `.html`.

## Pages

| File | Page |
| --- | --- |
| `index.html` | Home |
| `how-it-works.html` | How it works |
| `pricing.html` | Pricing |
| `faq.html` | FAQ |
| `early-access.html` | Early access application form |
| `release-notes.html` | Release notes, one section per version (the app's "Release notes" button opens it) |
| `privacy.html` | Privacy Policy |
| `terms.html` | Terms of Service |
| `assets/board.png` | The chess board picture used on Home and How it works |
| `assets/favicon.svg` | Browser tab icon |
| `functions/api/early-access.js` | Cloudflare Pages Function that receives and stores early access applications |
| `functions/_middleware.js` | Cloudflare Pages middleware that redirects `castled.pages.dev` and `www.castled.live` to `castled.live` |

## Adding a release

Copy the newest `<section class="release" ...>` in `release-notes.html`, paste it above it, and change its `id` (`v0-1-0` for 0.1.0), its `data-version`, the title id and `aria-labelledby`, the date and the bullets. Keep only the groups (New, Improved, Fixed) that have items, and move finished things out of "Coming soon". The newest version must match `version` in the app's `package.json`; the test checks it.

## Preview

Open `index.html` in a browser, or run `npx serve .` in this folder and open the address it prints. The early access form needs the Function, so it only works on Cloudflare or under `npx wrangler pages dev . --kv EARLY_ACCESS` (local test storage, nothing is sent anywhere).

## Tests

The early access Function and the redirect have unit tests (fake storage, fake network, fake requests, nothing is sent anywhere). They need Node 20 or newer and no install step:

```
node --test --no-warnings tests/early-access.test.mjs
node --test --no-warnings tests/redirect.test.mjs
node --test --no-warnings tests/brand.test.mjs
node --test --no-warnings tests/release-notes.test.mjs
node --test --no-warnings tests/links.test.mjs
```

`node --test --no-warnings tests/*.test.mjs` runs all five. The brand test fails if the name is written with a capital C anywhere a visitor can see it, if a page title does not name castled.live, if a page lacks its canonical link, or if the Chess.com footer wording changes. The redirect has been tested only with fake requests; it has never run on Cloudflare. The release notes test also checks that every page links to the release notes page and that the newest version matches the app's `package.json` (it looks for the app in the folder next to this one, and skips that one check when it is not there). It also fails if the home page, the FAQ, the pricing page or How it works offer Windows without saying it is coming soon (streaming on Windows is still on the release notes' Coming soon list), so change both together when Windows streaming ships. The links test fails on a placeholder or broken link, a picture with no alt attribute, a form field with no label, a skipped heading level, a second contact address, or any price other than $0 (the Pro price is not decided). The early access test also fails if a text box on the form has no `maxlength` equal to the Function's limit for it (a longer paste would be refused with a 413 and the visitor would only see "something went wrong").

## Deploying

Cloudflare Pages deploys this repo from `main` automatically. There is no build step. The build output directory is the repo root.

## Early access form setup

The form posts to `/api/early-access`, which saves each application in Workers KV. This is already set up for the `castled` project (namespace `castled-early-access`, bound as `EARLY_ACCESS`). If you ever recreate the project, do this once in the Cloudflare dashboard:

1. Storage & databases > KV > Create a namespace, for example `castled-early-access`.
2. Workers & Pages > `castled` > Settings > Bindings > Add > KV namespace. Variable name `EARLY_ACCESS`, pick that namespace, save. Then redeploy (Deployments > the latest one > Retry deployment) so the binding takes effect.
3. Optional: add a plain-text variable `EARLY_ACCESS_WEBHOOK` with a Discord or Slack incoming-webhook URL to get a message for each application.
4. To get every application **by email** (this is not on by default; without it nothing is emailed, the applications only sit in KV):
   1. Make a free account at [resend.com](https://resend.com) using the address that should receive the emails, `lukevideo500@gmail.com`. Resend's shared test sender (`onboarding@resend.dev`, which the Function uses by default) can only send to the address the Resend account was created with, so the account must use that address.
   2. In Resend: API Keys > Create API Key (permission "Sending access") and copy the key.
   3. In Cloudflare: Workers & Pages > `castled` > Settings > Variables and Secrets > Add. Type **Secret**, name `RESEND_API_KEY`, paste the key, for the **Production** environment. Save, then redeploy (Deployments > the latest one > Retry deployment).
   4. Test it by sending yourself an application on the live form. The email arrives from "castled.live early access" with the applicant's answers, and Reply goes to the applicant.

   Optional plain-text variables: `NOTIFY_EMAIL` (send to a different address; with the shared test sender that address must be the Resend account's own) and `EARLY_ACCESS_FROM` (a sender on a domain you have verified in Resend, which lifts that limit).

   If no email arrives: Cloudflare > `castled` > the latest deployment > Functions > Real-time logs, then submit the form. The Function logs `RESEND_API_KEY is not set` or `email not sent, Resend answered <status>: <reason>`. The application itself is always saved first, and the applicant always sees success once it is saved, whether or not the email went out. Sending the same answers again does not email again; changed answers send an "Updated" email.

Until step 2 is done, the form shows "your application wasn't sent" and points people to the contact email. It never claims success without saving.

Applications are stored under the key `email:<lowercased address>`, so applying twice updates one entry. To read them: KV > the namespace > View, or `npx wrangler kv key list --namespace-id <id>` and `npx wrangler kv key get "email:someone@example.com" --namespace-id <id>`.

## Before you change things

- `index.html` has the Google site verification tag in `<head>`. Keep it.
- Every page has the Google Tag Manager tag (`GTM-WVN9TC3K`) right after `<head>`. Add it to any new page, once.
- Keep `privacy.html` and `terms.html` at these paths. Your Twitch and Google app settings probably link to them (now https://castled.live/privacy and https://castled.live/terms; the old castled.pages.dev addresses redirect).
- Brand: write the name `castled.live`, lower case, in anything a visitor sees or hears (titles, descriptions, headings, text, alt text, emails). Keep real names as they are: file names, CSS classes, the GitHub repository and the Cloudflare project (`castled`).
- The early access form stores answers in Cloudflare and emails a copy through Resend (see "Early access form setup"). If you move them somewhere else, update the "Early access applications" section of the Privacy Policy to match.
- The options on the form (Twitch, Mac, and so on) are also listed in `functions/api/early-access.js`. If you rename an option on the page, rename it there too, or the form will reject it.
- Every page is self-contained. The header and footer are repeated on each page, so change them on every page.
- Chess.com wording: the site may say "Compatible with Chess.com" and "Not affiliated with Chess.com", plus factual answers in the FAQ and legal pages. Don't use Chess.com's logo, piece sets, board colors or feature names.
- Colors: background `#0B0C10`, panels `#141519`, lines `#24262C`, text `#E9EAEE`, `#9FA3AD` and `#7E828C`, accent `#5CC8FF`, amber `#F2B544`. Red `#FF5A36` means "live" and is used for nothing else. Fonts: Inter, and IBM Plex Sans for the wordmark.
- The scroll effects use CSS scroll-driven animations. Browsers without them, and people with reduced motion turned on, get a still page.

## Credits

The chess pieces in `assets/board.png` are Papercut by Nikolay Anzarov, licensed CC BY 4.0. The credit is on `terms.html`.
