# Travel Tabletop v3

A rules-enforcing Magic: The Gathering app for two players sharing one device. Read `docs/prd.md`
and `docs/technical-design.md` before changing behaviour.

## The shared-device principles

`docs/prd.md`, "Players and the shared device", lists seven principles for who is asked, what
shows and when the phone changes hands. Every behaviour there follows from them, and
`docs/technical-design.md`, "Invariants", names the one place each is enforced and its test.

- A change must follow from a principle. If it can't, propose a change to the principles first and
  agree it with Lawrence; never add an exception in code.
- Visibility is decided only in `src/host/session.ts`; automatic answers only in
  `src/host/controller.ts`; shared moments only in `src/host/moments.ts`. The UI asks; it doesn't decide.
- `tests/principles.test.ts` checks them over random games. Keep it passing; extend it when a
  principle gains a case.

## Working

- Discuss a design change with Lawrence before implementing it.
- Clean, simple code. No relative names ("new", "old", "legacy") in permanent names.
- The gate before every commit: `npm run typecheck`, `npm run lint`, `npx vitest run`,
  `npx playwright test`. Pushing to main deploys (the "Check and deploy" workflow).
- The PRD and technical design live in Claude Docs; `docs/*.md` are copies. Edit the doc, export it
  as markdown, run `python3 scripts/pad-tables.py <export> <out>`, and bring over only the changed
  sections (the export loses pictures and embeds, and escapes some characters).
