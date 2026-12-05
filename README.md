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

## Preview

Open `index.html` in a browser, or run `npx serve .` in this folder and open the address it prints.

## Before you change things

- `index.html` has the Google site verification tag in `<head>`. Keep it.
- Keep `privacy.html` and `terms.html` at these paths. Your Twitch and Google app settings probably link to them.
- The early access form does not send anywhere yet. It shows the thank-you message only. Connect it at the `TODO` in `early-access.html`, for example with a Cloudflare Pages Function or a form service. If you do, update the "Early access applications" section of the Privacy Policy to say where the answers are stored.
- Every page is self-contained. The header and footer are repeated on each page, so change them on every page.
- Chess.com wording: the site may say "Compatible with Chess.com" and "Not affiliated with Chess.com", plus factual answers in the FAQ and legal pages. Don't use Chess.com's logo, piece sets, board colors or feature names.
- Colors: background `#0B0C10`, panels `#141519`, lines `#24262C`, text `#E9EAEE`, `#9FA3AD` and `#7E828C`, accent `#5CC8FF`, amber `#F2B544`. Red `#FF5A36` means "live" and is used for nothing else. Fonts: Inter, and IBM Plex Sans for the wordmark.
- The scroll effects use CSS scroll-driven animations. Browsers without them, and people with reduced motion turned on, get a still page.

## Credits

The chess pieces in `assets/board.png` are Papercut by Nikolay Anzarov, licensed CC BY 4.0. The credit is on `terms.html`.
