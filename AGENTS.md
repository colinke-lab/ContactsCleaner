# AGENTS.md

## Cursor Cloud specific instructions

This repository (`caliber-coach`) bundles four separate projects; only the Node.js backend runs in a Linux cloud VM:

| Project | Path | Runs in cloud VM? |
| --- | --- | --- |
| Caliber coach backend (Node.js/Express) | `caliber-api/` | Yes — this is the runnable service |
| WeChat Mini Program frontend | repo root (`app.js`, `pages/`, `app.json`) | No — needs WeChat DevTools (proprietary GUI, macOS/Windows) |
| Data ingestion scripts (Python) | `caliber-pipeline/` | No — one-off batch scripts needing a remote Qdrant + external API keys; no `requirements.txt` |
| Duplicate Contacts Cleaner (SwiftUI/iOS) | `DuplicateContactsCleaner/` | No — needs Xcode/macOS |

### Backend service: `caliber-api`

- Run (dev): `npm run dev` (nodemon) or `npm start` / `node server.js`, from `caliber-api/`. Listens on port `3000`.
- Web UI: `http://localhost:3000/coach/` (`/` 302-redirects there). Serves `caliber-api/public/index.html`; the page calls `/api/coach*` on the same host:3000.
- No build step, and no lint/test tooling is configured (the `test` scripts in both `package.json` files are placeholders that just error).

### Critical startup gotcha (non-obvious)

`node server.js` **crashes immediately at startup if `DEEPSEEK_API_KEY` is unset** — the OpenAI SDK client is constructed at module load (`server.js`, `new OpenAI({ apiKey: process.env.DEEPSEEK_API_KEY })`) and throws `Missing credentials` when the value is absent. The value is only checked for *presence* at boot, not validity:

- To just boot the server and exercise the web UI + local endpoints, any non-empty placeholder works, e.g. `DEEPSEEK_API_KEY=placeholder node server.js`.
- To get real AI replies from `POST /api/coach`, set a **valid** DeepSeek key (add `DEEPSEEK_API_KEY` in the Secrets pane). With an invalid/placeholder key, `/api/coach` reaches the model call and returns a graceful HTTP 500 (`教练大脑（API）连接超时或报错`).

Optional keys (only needed for those features; the server boots without them): `DASHSCOPE_API_KEY` / `VIDEO_DASHSCOPE_API_KEY` (video coach `POST /api/coach/video`), `EMBEDDING_OPENAI_API_KEY` (RAG retrieval), `QDRANT_URL` (defaults to a remote Tencent-cloud Qdrant that is unreachable from here), `COACH_ADMIN_SECRET` (enables the admin delete endpoint).

### What works without any external API key

The persistence/memory endpoints run fully locally and are the best keyless end-to-end check:

- `POST /api/coach/memory/thread` (save conversation) and `GET /api/coach/memory/thread?external_user_id=...` (read it back).
- Data is written under `caliber-api/data/` (`coach-memory/`, `coach-soul-memory/`), which is git-ignored (`**/data/`).
- `POST /api/coach/feedback` defaults to `COACH_FEEDBACK_DIR=/var/data/caliber-coach-feedback` (not writable here); override `COACH_FEEDBACK_DIR` to a writable path to use it.
