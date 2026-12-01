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

## Claude's seat (v3.5)

- Everything Claude-specific lives in `src/host/claude/` and runs only when a seat is Claude's: a
  game between two people never reaches it. Claude answers through the same engine API and
  controller as a person (`chooseFor`), so it can do only what a person may.
- No test calls the Anthropic API: the stand-in (`standin.ts`) plays Claude in unit and browser
  tests. Real runs go through `scripts/measure-claude.ts`, with a budget.
- An API key lives in the git-ignored `.claude-key`, never in a commit, a log or a message:
  pipe run output through `sed -E 's/sk-ant-[A-Za-z0-9_-]+/[key]/g'`.
- Prompts are versioned (`src/host/claude/prompts/vN.ts`): never edit a version a run has used;
  copy it as the next and point `PROMPT` at it.

## Working

- Discuss a design change with Lawrence before implementing it.
- Clean, simple code. No relative names ("new", "old", "legacy") in permanent names.
- The gate before every commit: `npm run typecheck`, `npm run lint`, `npx vitest run`,
  `npx playwright test`. Pushing to main deploys (the "Check and deploy" workflow).
- Versions: `package.json`'s `version` is the release, MAJOR.MINOR.PATCH (fixes bump PATCH,
  features MINOR), shown on the home screen beside the commit. A release is a version bump pushed
  to main; the workflow tags the first passing build of it (`v3.5.0`), so tags come only from it.
  A push without a bump deploys but isn't a release. Bump only when Lawrence agrees: suggest a
  release when a meaningful batch has landed ("the fixes from your last game are in; tag 3.5.1?").
- The PRD and technical design live in Claude Docs; `docs/*.md` are copies. Edit the doc, export it
  as markdown, run `python3 scripts/pad-tables.py <export> <out>`, and bring over only the changed
  sections (the export loses pictures and embeds, and escapes some characters).
