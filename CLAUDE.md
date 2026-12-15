# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

DailyTongue is a voice-first English speaking coach: a FastAPI backend in `BE/` and a React (Vite) frontend in `FE/`. The root `README.md` holds the full API table, the env-var table and the reasoning behind each design decision; read it before changing behaviour it describes, and update it when you do.

## Commands

The development machine is Windows. Call the venv's Python directly; the `Scripts\*.exe` launchers break if the venv folder is moved.

Backend, from `BE/`:

```powershell
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt   # includes requirements.txt + pytest
.venv\Scripts\python.exe -m uvicorn main:app --reload             # http://127.0.0.1:8000, docs at /docs
.venv\Scripts\python.exe -m pytest                                # all tests
.venv\Scripts\python.exe -m pytest tests/test_scenes.py           # one file
.venv\Scripts\python.exe -m pytest tests/test_activity.py -k midnight   # by name
```

Frontend, from `FE/`:

```bash
npm install
npm run dev                          # http://localhost:5173
npm test                             # vitest run
npx vitest run src/scene.test.js -t "contractions"   # one file / one test by name
npm run build
```

There is no linter or formatter configured for either side.

Running the backend needs `BE/.env` with `OPENAI_API_KEY` and `DATABASE_URL` (Postgres, normally Neon), and `ffmpeg` on PATH. `main.py` raises at import if `DATABASE_URL` is missing, and startup fails if the speech-to-text model cannot load (about 630 MB, downloaded on first start).

## Architecture

### Request flow

The browser calls `/api/*`, and the Vite dev proxy strips `/api` and forwards to FastAPI. The backend has no CORS middleware, so the proxy is the only way the two talk in development. `FE/src/api.js` has one function per backend endpoint; add new calls there.

A Free Talk turn is three separate requests, so the learner sees each result as soon as it is ready:

1. `POST /transcribe`: ffmpeg decodes the upload, then the local Parakeet model transcribes it (`BE/verbatim.py`).
2. `POST /respond`: Kai replies (`gpt-4.1-mini` with the `create_scene` tool), then `gpt-4o-mini-tts` voices the reply.
3. `POST /conversations/{id}/feedback`: Ila the tutor returns structured corrections. It is requested only after Kai's reply arrives.

`POST /chat` does all three in one request for clients that don't need the split.

### Backend layout

- `main.py` holds the app, the three prompts (`SYSTEM_PROMPT` for Kai, `SCENE_PROMPT`, `TUTOR_PROMPT` for Ila), every endpoint, every Pydantic model and `init_db()`.
- `scenes.py` and `activity.py` hold logic that touches neither OpenAI nor the pool (scene validation, `cache_key`, IST day splitting). Tests import these directly, which is why they run without a database or API key. Keep new testable logic in modules like these, not in `main.py`.
- `db.py` is a hand-written connection pool on pg8000. Use `with pool.connection() as conn:`; the block commits on success and rolls back on an exception. `conn.execute(sql, params)` takes `%s` placeholders and returns rows as dicts.
- `verbatim.py` is the only transcriber. The model loads once in the app lifespan and transcription is blocking, so call it through `asyncio.to_thread`. A lock allows one transcription at a time.

There are no migrations. `init_db()` runs at startup, so schema changes go there as `CREATE TABLE IF NOT EXISTS` or `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

### Agents

- **Kai** is the conversation partner. It sees only the last 20 messages of its own conversation and never sees Ila's feedback.
- **Ila** is the tutor. She sees both sides of the conversation, returns a `TutorFeedback` object through `chat.completions.parse`, and never speaks in the chat. She is not used in scene practice.
- Scenes are created when Kai calls the `create_scene` tool. A second prompt writes the scene as JSON, and the server validates it (two distinct characters, 4–60 lines, every speaker is one of the two).

### Frontend

- `scene.js` parses `**Name:** line` dialogues out of Kai's messages and scores spoken lines with a word-level edit distance. Scoring runs in the browser, not on the backend.
- `useRecorder.js` records and stops after silence. `useLiveCaption.js` shows a draft from the browser's Web Speech API while recording; the backend transcript replaces it.
- `usePracticeTimer.js` counts active seconds and sends a heartbeat to `POST /activity` every 15 s.

## Constraints that are easy to break

- **Transcripts must keep the learner's mistakes.** The tutor can only correct what it is shown. Do not pass a prompt, script line or other hint to the transcriber, and do not add cleanup that changes words (`verbatim.tidy` only fixes capitalisation). `/transcribe` still accepts an `expected` field from scene practice and ignores it on purpose. `tests/test_verbatim.py` checks this with a recorded fixture; it skips when `onnx_asr` or `soundfile` is not installed.
- **The live caption is never the source of truth.** Kai, Ila and scene scoring use only the backend transcript.
- **Kai and Ila's prompts assume word-for-word transcripts** that may contain garbled words, and tell the model to ask the learner to repeat a garbled word, not to correct it. Keep that if you edit the prompts.
- **Log every OpenAI call with `log_openai(...)`.** Scene line audio is generated once and stored in Postgres, and the log is how a replay is checked to make zero OpenAI calls.
- **Use pure-Python or already-working native dependencies.** Windows Smart App Control blocked psycopg's binary DLL and the CTranslate2 DLL that faster-whisper needs, which is why the project uses pg8000 and ONNX Runtime.
- **Neon drops idle connections.** The pool checks each connection before reuse and retires it after 120 s idle or 600 s total. Keep that behaviour if you touch `db.py`.
- **"Today" is India Standard Time everywhere.** Day boundaries use `activity.IST` on the backend and the same rule in the frontend; a heartbeat that crosses midnight is split between the two days. Timestamps in API responses are UTC text.
- **`verbatim.keep_full_speed()` opts the process out of Windows power throttling.** Without it, transcription is about 10× slower whenever the backend's terminal is behind the browser.
