# Trial: checks that run the real app (2026-12-24)

This folder is a trial. It is not part of
`bun run check`, and it is not for main yet.

- `store-model.test.ts`: random calls of every
  operation in `src/mail/store.server.ts`.
  It holds three laws that fit any app:
  no raw error, a "no" writes nothing, and other
  people's data beside mine changes nothing.
- `sync-model.test.ts`: random plays of the mail
  sync against a small Gmail. It is red on
  purpose: read, read, unread done fast loses
  the last one.

Run it with a checkout of `tinkered` beside this
one, on the branch `claude/project-thread-4tbfpk`:

```bash
TINKERED=../tinkered bun --bun vp test run \
  -c trial/vite.config.ts
```

`walk.ts` is the same walk for the command: it
needs `@tinkered/cli` with `tinker walk` (ADR
0231). `walk.test.ts` is the test file form.

```bash
bunx tinker walk
```
