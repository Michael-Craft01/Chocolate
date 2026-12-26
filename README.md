# HyprLead v2 — CreatVate Solutions

In-house, multi-tenant restaurant outreach, NFC/QR venue microsites, VIP diner club, and spaced WhatsApp Cloud API platform for **CreatVate Solutions**.

## Architecture

| Layer | Location | Runtime | Purpose |
| --- | --- | --- | --- |
| **Web App & Serverless API** | `frontend/` | Vercel (Next.js 16 App Router) | Agency & Client portal, `/clients` hubs, `/c/[code]` NFC/QR venue microsites, SHA-256 media uploads, Meta WhatsApp Cloud API webhooks, and spaced dispatch endpoint (`/api/internal/dispatch`). |
| **Headless Lead Discovery** | `src/` | GitHub Actions (`lead-engine.yml`) | Playwright + Cheerio + Gemini/Gemma scraper discovering nearby B2B corporate prospects from Google & Apple Maps. |
| **Database** | `prisma/schema.prisma` & `frontend/prisma/schema.prisma` | Supabase PostgreSQL | Kept byte-identical across root and `frontend/`. |
| **Scheduled Dispatch** | `.github/workflows/whatsapp-dispatch.yml` | GitHub Actions cron (every 15 min) | Pings `POST /api/internal/dispatch` with `ENGINE_TRIGGER_SECRET` to send queued WhatsApp messages on independent per-number pacing clocks. |

## Access Model (RBAC)

- **Invite-only agency platform:** `/` redirects authenticated users to `/dashboard` (`ADMIN`) or `/clients` (`CLIENT`), and unauthenticated users to `/login`. Public `/signup` is disabled.
- **`ADMIN`**: Full access to `Overview`, `Clients`, `Campaigns`, `Leads`, `Settings`, and `Operations` (`/admin`).
- **`CLIENT`**: Scoped strictly to their assigned restaurant workspace(s) (`My Venue` → `/clients/[workspaceId]`) — microsite/menu photos, QR/NFC cards, VIP subscribers, and voucher redemption.

## Local Development & Verification

```bash
# Root (headless discovery engine)
npm ci --ignore-scripts
npx prisma generate
npx tsc --noEmit
npm test

# Frontend (Next.js app + WhatsApp/QR/VIP server logic)
cd frontend
npm ci
npx prisma generate
npx tsc --noEmit
npm test
npm run build
```

See `.env.example` and `frontend/.env.example` for active environment variables.
