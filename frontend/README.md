# HyprLead v2 — Frontend & Serverless API

Next.js 16 App Router application powering the **CreatVate Solutions** agency console, scoped restaurant client portal, public NFC/QR venue microsites (`/c/[code]`), content-addressed SHA-256 media uploads (`/api/media/[sha256]`), and Meta WhatsApp Cloud API webhooks/dispatch.

## Key Routes

- `/` — Redirects to `/dashboard` (authenticated) or `/login` (unauthenticated).
- `/clients` & `/clients/[workspaceId]` — Client-first workspace hub (Microsite & Menu, QR/NFC Cards, VIP Club & Vouchers, WhatsApp & Outreach).
- `/campaigns` & `/leads` — Agency B2B corporate discovery & WhatsApp Cloud API outreach queue.
- `/admin` — Agency Operations (queue health, pacing controls, workspace limits, audit log).
- `/c/[code]` & `/c/[code]/menu/[itemSlug]` — Public mobile-app venue microsite, menu slideshow, dish detail pages, and VIP opt-in sheet.

## Commands

```bash
npm run dev      # Start local dev server
npm run test     # Run server unit tests (validators, crypto, phone, pacing, QR, WhatsApp)
npm run build    # Production build (Vercel deploys this directory)
```

Keep `frontend/prisma/schema.prisma` byte-identical to `../prisma/schema.prisma`.
