# Discord Account Manager

A web-based Discord account manager built originally as an Electron desktop app, converted to run as a full-stack web application. Developed by **Ahmed Dev** (`@4_3a`).

## Architecture

- **Backend**: Express.js server (`server.js`) on port 5000 serving both the REST API and static frontend files.
- **Frontend**: Vanilla JS + HTML/CSS with ES modules (`index.html`, `src/`).
- **Discord integration**: `discord.js-selfbot-v13` — maintains a live multi-client pool in server memory (one client per connected token).

### Key Files

- `server.js` — Express server: multi-client pool, anti-detection helpers, all REST endpoints (presence, bio, avatar, status rotation, activity simulator, messages, reactions).
- `src/api.js` — Browser-side shim that replaces `window.electronAPI` with fetch calls.
- `src/main.js` — Frontend entry point, theme + language toggle, mobile drawer.
- `src/utils/i18n.js` — Bilingual (English / Arabic) translation system with full RTL support. Re-renders all dynamic managers (Tokens / Messages / Reactions / Old) when language is switched.
- `src/utils/icons.js` — Inline Lucide-style SVG icon set (`icon(name, cls)`); zero network requests, themed via `currentColor`. Replaces all decorative emojis throughout the UI.
- `src/styles/icons.css` — Icon sizing rules + the lightweight CSS-only **snowfall background** (20 GPU-accelerated particles, respects `prefers-reduced-motion`).
- `src/components/` — UI managers:
  - Friends, Servers, DMs, Groups (legacy)
  - **TokensManager** — multi-account hub. Tabs: Accounts · Presence · Bio · **Avatar** · Rotate Status · **Activity Simulator**. Every tab supports both per-selection and **Apply to ALL connected** actions.
  - **MessagesManager** — send to server channels / all DMs / all groups, multi-message panels, repeat (fast/natural), schedule. In test mode every action shows a Discord-style preview toast.
  - **ReactionManager** — auto-react with mirror or specific emojis, auto-click buttons by name. Test mode shows preview toast.
  - **OldManager** (DM/Group) — message cards include a **Copy Link** button.
  - **PrivateManager** — real-time chat-style DM viewer. Pick any account, see all DMs with unread red-dot badges, switch accounts on the fly, open chat to type/reply, live-updated via SSE (`/api/private/stream`), bots-only filter and search included.
  - **StatsManager** — quick analytics dashboard (saved/connected accounts, servers, owned servers, total members, DMs split by humans/bots, groups, recent DM activity).
  - **LookupManager** — look up any server by ID. Returns full guild details if joined (text/voice channels, owner, your roles + join date, boosts, features, banner) or public preview (members, online, description) if not.
- All Friends / Servers / DMs / Groups managers now ship with an account-picker dropdown for true multi-account viewing; DMs add a **bots-only** toggle, Groups gracefully fall back to gradient initials when the icon is missing.
- `src/utils/` — Helpers: `tokenManager`, `messageDeleter` (parallel + adaptive throttle), `ui` (notifications, modals, **showTestPreview**), `i18n`.
- `src/styles/managers.css` — Styles for new managers + animations + RTL + responsive + test preview toast.
- `saved_tokens.json` — Persisted Discord tokens (local file).

## Multi-account / anti-detection

- Multiple tokens can be connected at once. The server keeps a `Map<name, client>` and one `activeName`.
- Legacy endpoints use the active client; new endpoints accept an optional `tokens[]` array to fan out actions.
- All sends go through a humanized helper (`sendTyping` + jittered delay) to mimic real users.
- Message deleter uses a small worker pool with global cooldown on 429s.

## Running

```
node server.js
```

The app runs on port 5000. When started outside Replit, it auto-opens the local URL in the default browser.

## Test mode

Type `test` in the login screen to enter offline test mode — credits show "Ahmed (Test)" with a Discord-style avatar so the UI can be explored without a real token.

## Deployment

Uses **VM deployment** (not autoscale) because the Discord clients maintain persistent in-memory state between requests.

## Credits

Developed and maintained by **Ahmed Dev** (`@4_3a`).
