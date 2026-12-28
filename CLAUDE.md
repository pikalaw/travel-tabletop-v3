# Travel Tabletop v3.5

A rules-enforcing Magic: The Gathering app for two players sharing one device, or one person
against Claude (v3.5). Read `docs/prd.md` and `docs/technical-design.md` before changing behaviour.

## The shared-device principles

`docs/prd.md`, "Players and the shared device", lists seven principles for who is asked, what
shows and when the phone changes hands. Every behaviour there follows from them, and
`docs/technical-design.md`, "Invariants", names the one place each is enforced and its test.

- A change must follow from a principle. If it can't, propose a change to the principles first and
  agree it with Lawrence; never add an exception in code.
- Visibility is decided only in `src/host/session.ts`; automatic answers only in
  `src/host/controller.ts`; shared moments only in `src/host/moments.ts`. The UI asks; it doesn't decide.
- `tests/principles.test.ts` checks them over random games. Keep it passing; extend it when a
  principle gains a case. The one-person cases (against Claude) are in `tests/session.test.ts`.

## AI seats (Claude's from v3.5)

- AI-seat code lives in `src/host/ai/`, each provider's in its own folder (`src/host/ai/claude/`),
  and runs only when a seat is an AI's: a game between two people never reaches it. A seat answers
  through the same engine API and controller as a person (`chooseFor`), so it can do only what a
  person may.
- A provider is a `Brain` (`src/host/ai/brain.ts`): it sees the game only through `Seen`, never the
  state, and never decides what counts as an answer; the shared seat (`seat.ts`) does. Its prompts,
  tools, thread, caching, client and prices are its own.
- No test calls a provider's API: each provider's stand-in (`claude/standin.ts`, `gemini/standin.ts`)
  plays it in unit and browser tests. Real runs go through `scripts/measure-claude.ts`, with a budget.
- An API key lives in the git-ignored `.claude-key` (Gemini's in `.gemini-key`), never in a commit,
  a log or a message: pipe run output through
  `sed -E 's/sk-ant-[A-Za-z0-9_-]+/[key]/g; s/AIza[0-9A-Za-z_-]{35}/[key]/g; s/AQ\.[0-9A-Za-z_-]{20,}/[key]/g'`
  (Gemini keys come as `AIza…` or `AQ.…`). Gemini's key goes in
  the `x-goog-api-key` header, never a URL.
- Prompts are versioned (`src/host/ai/claude/prompts/vN.ts`): never edit a version a run has used;
  copy it as the next and point `PROMPT` at it.

## Working

- Discuss a design change with Lawrence before implementing it.
- Clean, simple code. No relative names ("new", "old", "legacy") in permanent names.
- The gate before every commit: `npm run typecheck`, `npm run lint`, `npx vitest run`,
  `npx playwright test`; commit only when every step passed. Keep each step's full output in a file
  and read the summary from it, so a failure's details survive. A failing property test is in
  `test-failures/properties.jsonl` with the command that replays it. Pushing to main deploys (the
  "Check and deploy" workflow).
- A test's failure must say enough to act on: a check in a loop names what it was checking (the game
  seed, the decision, the case), and a random input is logged with how to replay it.
- Versions: `package.json`'s `version` is the release, MAJOR.MINOR.PATCH (fixes bump PATCH,
  features MINOR), shown on the home screen beside the commit. A release is a version bump pushed
  to main; the workflow tags the first passing build of it (`v3.5.0`), so tags come only from it.
  A push without a bump deploys but isn't a release. Bump only when Lawrence agrees: suggest a
  release when a meaningful batch has landed ("the fixes from your last game are in; tag 3.5.1?").
- Analyses of play (decks, matchups, game files) go in `analysis/`: one file per question, named for its
  topic, its numbers from `scripts/<topic>.ts` and its raw output in `analysis/data/<topic>/`; add it to
  the index in `analysis/README.md` (the layout is described there).
- The PRD and technical design live in Claude Docs; `docs/*.md` are copies. Edit the doc, export it
  as markdown, run `python3 scripts/pad-tables.py <export> <out>`, and bring over only the changed
  sections (the export loses pictures and embeds, and escapes some characters).
