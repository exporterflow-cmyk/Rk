# Events by Yash — live dashboard system

Publish from the dashboard changes the live Render website
(https://events-by-yash.onrender.com/) without a redeploy.

## How it works

1. The static site stays on Render exactly as now (never sleeps).
2. One small script (`site-patch/content-loader.js`) is added to the site.
   On every visit it fetches `eventsbyyash/content.json` from GitHub
   (cache-busted) and applies it: announcement, heading, hero text,
   phone/WhatsApp, Instagram, address, hours, services, gallery and hero
   photos/captions. If the fetch ever fails, the original page shows
   unchanged — the site can never go blank because of the dashboard.
3. The dashboard (`backend/`, zero-dependency Node) runs as a free Render
   web service. Login is a single admin password. Publish commits
   `content.json` to GitHub; photo uploads commit resized JPEGs to
   `eventsbyyash/uploads/`. The next site visit reads the new content.
4. Free-tier catch: the dashboard service sleeps after 15 idle minutes, so
   the first dashboard open can take about a minute to wake. Customers
   never see this — the public site is static and content comes from GitHub.

## Deploy checklist

1. GitHub: create a fine-grained personal access token, repository access
   = only `exporterflow-cmyk/Rk`, permissions = Contents read/write.
   The token goes only into Render environment variables, never into chat
   or code.
2. Render: New → Web Service from repo `exporterflow-cmyk/Rk`,
   root directory `events-by-yash-live-dashboard/backend`,
   build command empty, start `node server.js`, instance Free.
   Env vars: `ADMIN_PASSWORD` (chosen by Deva/Yash), `SESSION_SECRET`
   (long random), `GITHUB_TOKEN` (from step 1).
3. Push to the repo: `events-by-yash-live-dashboard/` (backend),
   `eventsbyyash/content.json`, `eventsbyyash/content-loader.js`, and the
   patched `eventsbyyash/index.html` (one script tag added before </body>).
4. Render static site `events-by-yash`: Manual Deploy → Deploy latest
   commit (auto-deploy does not trigger for this repo setup).
5. Verify: open the dashboard, publish a test announcement, refresh the
   live site and see it, then publish again without it.

## Later, with the client's domain

Point the domain at the static site as usual. For `domain.in/admin`,
add a Render static-site rewrite from `/admin/*` to the dashboard
service, or simply give Yash the dashboard URL as a phone bookmark.
Production hardening before handover: change the admin password with
Yash present, confirm the token is scoped to this one repo, and keep a
copy of `content.json` (GitHub history is the backup).

## Dashboard v2 (local build, not yet deployed)

Client-friendly management UI in a muted dark palette (bg #0B0B0B,
cards #1C1C1C, borders #303030, white primary buttons), sidebar:
Overview, Website Editor, Media Library, Version History, Website
Health, Settings. Designed so a non-technical client cannot easily
damage the site: only approved content fields are editable, layout and
code stay locked.

- Overview: live status, last published, pending-draft indicator,
  quick actions, recent activity from publish history.
- Editor: existing fields plus SEO title/description, testimonials and
  FAQs (loader renders those sections only when non-empty, before the
  contact section; SEO title/meta applied on load). Schema is backward
  compatible — old content.json without the new fields still loads.
- Draft safety: autosave to localStorage, restore-on-login notice,
  discard draft, unsaved indicator, leave-page warning. Live site is
  untouched until Publish.
- Preview + publish: live-site iframe plus draft summary, changed-field
  diff, plain-language validation (errors block, SEO/caption gaps warn),
  explicit publish confirmation, success confirmation. Note the live
  site can take a few minutes to reflect a publish due to caching.
- Version history: `GET /api/history`, `GET /api/version?sha=`,
  `POST /api/restore` — restore publishes the old content as a NEW
  commit; GitHub history is never rewritten.
- Media library: `GET /api/media`, upload reuse, search, copy link,
  used-on-website detection; `DELETE /api/media` only inside the
  uploads folder and blocked (409) while a photo is still used.
- Health: `GET /api/health-check` (authed) — dashboard configured,
  content readable, live site reachable; green/yellow/red in plain
  language. Optional env `SITE_URL` overrides the checked URL.
- All new endpoints require the login token and validate server-side;
  errors are plain language, no secrets are returned.

Deferred, honestly labelled in the UI as "not connected yet" (no fake
numbers): analytics (needs a real analytics source), lead/enquiry
inbox (site enquiries go to WhatsApp; needs a form + storage), page
management (site is one page; needs templates + routing), role-based
permissions (single client login today; needs user accounts), domain/
SSL status (needs the client domain connected first).

Deploying v2 later: push backend + loader + content.json, manual-deploy
the dashboard service (env unchanged) and the static site once (loader
changed), then publish a test announcement and revert, as in the
checklist above.
