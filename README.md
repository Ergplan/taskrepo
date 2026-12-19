# jouleWise Tasks

Internal team task app at https://tasks.joulewise.tech, on Vercel (project `joulewise-tasks`, team Aayuda Energy, region bom1).

## What it does

- **Tasks:** assign, start, comment, checklist, close with an update, reopen; due dates, priority, weekly or monthly repeats. Admins can delete tasks.
- **Clients:** every task belongs to a client folder (or General). There is a Clients page with a card per client. Admins, and whoever added a client, can edit it (name, logo, colour) or delete it. Deleting moves its tasks to General or to another client; admins can also delete the tasks with it. Celebrations is built in.
- **Board:** inside a client, To do, In progress and Done lanes of glass notes. Each open note has a Change details button (for its creator and admins) that opens the task's form, which is also how a task moves to another client.
- **New tasks** must have a client; "+ New client…" in the picker creates one on the spot.
- **Left menu:** Tasks, Clients, Activity, Messages, and Team, which opens into a list of people (each shows that person's open tasks). Below it, Client pages (Haldiram), locked for anyone not let in. The task views (All open, Mine, Assigned by me, Overdue, Closed) always cover every client.
- **Chat:** Slack-style, with a channel per client plus direct messages, attachments up to 4 MB, and unread counts. A client's channel also shows inside its folder. Comments on a client's tasks appear in its channel. Kept in Postgres (Neon).
- **Admin views:** on-time finishes, plus "Due in the next two weeks", a per-person map of open tasks by due date with hover callouts.
- **Ratings and shout-outs:** the assigner rates a closed task; admins give shout-outs.
- **Emails:** through Resend, for assigned, changed, closed and reopened tasks, comments, and sign-in links. Nobody gets mail about their own actions.
- **Haldiram page** (`/haldiram`, own sign-in at `/haldiram/login`): plants, categories, dates, milestones, files, comments, exports and an Ask tab, shared with Haldiram's people. Admins choose which team members can open it at `/access` (Client page access).
- **Claude:** an Ask Claude button on each task opens claude.ai with the task written in. Also, each person can connect their own Claude to `https://tasks.joulewise.tech/mcp` (Account page). It acts as them, with tools such as `whats_new`, `list_tasks`, `create_task` and `close_task`.

## Code map

| Path | What |
|---|---|
| `app/page.tsx` | Tasks page (home, client folders, board and list) |
| `app/clients/` | Clients page and its styles |
| `app/messages/page.tsx`, `app/chat.tsx` | Chat (also used inside folders, in `single` mode) |
| `app/board.tsx` | Folders, on-time card, team map, client edit and delete forms |
| `app/task.tsx`, `app/ui.tsx` | Task cards, notes and form fields |
| `app/client.tsx` | Client components: left menu, filters, scroll keeping |
| `app/haldiram/`, `lib/hx*.ts` | The Haldiram client page (Postgres tables `hx_*`) |
| `app/access/`, `lib/access.ts` | Who on the team can open client pages |
| `app/actions.ts`, `app/more.ts` | Server actions |
| `app/api/` | Chat API, file downloads, logos, CSV export, health |
| `app/mcp/route.ts`, `app/oauth/`, `app/.well-known/` | Claude connector (MCP and OAuth) |
| `lib/data.ts`, `lib/store.ts` | Tasks, people and clients: one JSON document in the private Vercel Blob store, with conditional writes |
| `lib/chat.ts` | Chat tables in Postgres, created and filled on first use |
| `lib/ops.ts`, `lib/board.ts` | Task rules and board numbers |
| `lib/mail.ts`, `lib/auth.ts`, `lib/claude.ts`, `lib/logos.ts` | Email, sign-in, Claude tokens, generated logos |
| `app/glass.css` | The glass look (the only theme in use) |

## Environment variables (Vercel)

- `BLOB_READ_WRITE_TOKEN`: the Blob store for app data and chat files
- `SESSION_SECRET`, `SETUP_CODE`
- `DATABASE_URL`: Neon Postgres, set by the Neon integration. Without it, Messages falls back to simple one-to-one messages.
- `RESEND_API_KEY`, `MAIL_FROM` (default `jouleWise Tasks <tasks@joulewise.tech>`), optional `APP_URL`
- Optional `OPENAI_API_KEY`, for generated client logos and the Haldiram Ask tab

## Run locally

```
npm install
SETUP_CODE=anything npm run dev
```

Without a Blob token, data goes to `.data/`. Set `DATABASE_URL` to a local Postgres to try the chat.

## Tests

Python Playwright with real Chrome, plus Node scripts, in `tests/`. Build, start on port 3111 against an empty `.data`, then run a suite, for example:

```
npx next build
SETUP_CODE=x npx next start -p 3111
BASE=http://localhost:3111 SETUP_CODE=x DATA_DIR=$PWD/.data python3 tests/suite.py
```

- `suite.py`: 99 click cases
- `persona.py`: 43 checks across admin, member and newcomer
- `chat.py`, `folderchat.py`: chat (needs `CHAT_DB` or a local Postgres)
- `clients.py`: Clients page, edit and delete
- `heat.py`: team map
- `drag.py`, `devices.py`
- `flow.mjs`, `claude.mjs`, `security.mjs`, `mail.mjs`

`run-all.sh` runs the set; on a small machine, run heavy suites one at a time. `seed.mjs` fills a local copy with test data. All accounts in tests are generated test values on localhost.
