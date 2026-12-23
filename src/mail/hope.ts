import { data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailAction, mailApi, mailBoard } from "./contract";

type Flags = Readonly<Record<string, boolean>>;

export type Hopes = {
  readonly away: Flags;
  readonly unread: Flags;
  readonly starred: Flags;
  readonly notice: { readonly n: number; readonly text: string };
};

const none: Hopes = { away: {}, unread: {}, starred: {}, notice: { n: 0, text: "" } };

export const hopes = data<Hopes>({ label: "mail.hopes", initial: none });

const verbs = tag<Readonly<Record<z.infer<typeof mailAction>, string>>>({
  label: "hope.verbs",
  default: {
    archive: "archive",
    trash: "trash",
    spam: "mark as spam",
    inbox: "move to the inbox",
    star: "star",
    unstar: "unstar",
    move: "move",
  },
});

const hope = operation({
  label: "mail.hope.set",
  input: z.object({
    ids: z.array(z.string()),
    flag: z.enum(["away", "unread", "starred"]),
    on: z.boolean(),
  }),
  depends: { kept: hopes.atScope.controller },
  run: ({ kept }, { input }) => {
    const was = kept.get();
    const set = Object.fromEntries(input.ids.map((id) => [id, input.on]));
    kept.set({ ...was, [input.flag]: { ...was[input.flag], ...set } });
    return input.ids.length;
  },
});

export const forget = operation({
  label: "mail.hope.forget",
  input: z.object({ ids: z.array(z.string()) }),
  depends: { kept: hopes.atScope.controller },
  run: ({ kept }, { input }) => {
    const was = kept.get();
    const [away, unread, starred] = [was.away, was.unread, was.starred].map((flags) =>
      Object.fromEntries(Object.entries(flags).filter(([id]) => !input.ids.includes(id))),
    );
    const next = { ...was, away: away ?? {}, unread: unread ?? {}, starred: starred ?? {} };
    kept.set(next);
    return next;
  },
});

export const tell = operation({
  label: "mail.hope.tell",
  input: z.object({ text: z.string() }),
  depends: { kept: hopes.atScope.controller },
  run: ({ kept }, { input }) => {
    const was = kept.get();
    kept.set({ ...was, notice: { n: was.notice.n + 1, text: input.text } });
    return input.text;
  },
});

const missed = operation({
  label: "mail.hope.missed",
  input: z.object({ action: mailAction, failed: z.number(), unsupported: z.number() }),
  depends: { tell, verbs },
  run: ({ tell, verbs }, { input }) => {
    const verb = verbs[input.action];
    const count = input.failed + input.unsupported;
    const what = count === 1 ? "this mail. It is" : `${count} mails. They are`;
    const text =
      input.failed === 0
        ? `This account cannot ${verb} mail here.`
        : `Could not ${verb} ${what} back.`;
    return tell.run({ input: { text } });
  },
});

export const dismiss = operation({
  label: "mail.hope.dismiss",
  depends: { kept: hopes.atScope.controller },
  run: ({ kept }) => {
    const was = kept.get();
    if (!was.notice.text) return "quiet" as const;

    kept.set({ ...was, notice: { n: was.notice.n, text: "" } });
    return "dismissed" as const;
  },
});

export const hopeAct = operation({
  label: "mail.hope.act",
  input: z.object({
    ids: z.array(z.string()).check(z.minLength(1), z.maxLength(1000)),
    box: z.string(),
    action: mailAction,
    to: z.optional(z.string()),
  }),
  depends: {
    hope,
    actAll: mailApi["mail.actAll"],
    invalidate: mailBoard.invalidate,
    forget,
    missed,
  },
  run: async (deps, { input }) => {
    const { ids, action } = input;
    const star = action === "star" || action === "unstar";
    deps.hope.run({
      input: star
        ? { ids, flag: "starred", on: action === "star" }
        : { ids, flag: "away", on: true },
    });

    const out = await deps.actAll.run({ input }).catch(() => null);
    await deps.invalidate.run({ input: { messages: {} } });
    const failed = out ? out.failed : ids.length;
    const unsupported = out ? out.unsupported : 0;
    if (failed + unsupported === 0) {
      if (!star) deps.forget.run({ input: { ids } });
      return "done" as const;
    }

    deps.forget.run({ input: { ids } });
    deps.missed.run({ input: { action, failed, unsupported } });
    return "missed" as const;
  },
});

export const hopeMark = operation({
  label: "mail.hope.mark",
  input: z.object({
    ids: z.array(z.string()).check(z.minLength(1), z.maxLength(1000)),
    unread: z.boolean(),
  }),
  depends: {
    hope,
    markAll: mailApi["mail.markAll"],
    invalidate: mailBoard.invalidate,
    forget,
    tell,
  },
  run: async (deps, { input }) => {
    deps.hope.run({ input: { ids: input.ids, flag: "unread", on: input.unread } });

    const out = await deps.markAll.run({ input }).catch(() => null);
    await deps.invalidate.run({ input: { messages: {}, folders: {} } });
    deps.forget.run({ input: { ids: input.ids } });
    if (out) return "marked" as const;

    const what = input.ids.length === 1 ? "this mail" : `${input.ids.length} mails`;
    deps.tell.run({
      input: { text: `Could not mark ${what} ${input.unread ? "unread" : "read"}.` },
    });
    return "missed" as const;
  },
});

type Said = "yes" | "no" | "maybe";

export const said = data<Readonly<Record<string, Said>>>({ label: "mail.said", initial: {} });

const unsaid = tag<Readonly<Record<"missing" | "needs" | "gone" | "failed", string>>>({
  label: "hope.unsaid",
  default: {
    missing: "This invite is not in your calendar yet. Try again in a minute.",
    needs: "Connect this account's calendar to answer.",
    gone: "This mail is gone.",
    failed: "Could not send your answer.",
  },
});

export const hopeAnswer = operation({
  label: "mail.hope.answer",
  input: z.object({ id: z.string(), uid: z.string(), answer: z.enum(["yes", "no", "maybe"]) }),
  depends: { kept: said.atScope.controller, ask: mailApi["invite.answer"], tell, unsaid },
  run: async ({ kept, ask, tell, unsaid }, { input }) => {
    const was = kept.get();
    kept.set({ ...was, [input.uid]: input.answer });

    const out = await ask.run({ input }).catch(() => ({ kind: "failed" as const }));
    if (out.kind === "answered") return out.kind;

    const { [input.uid]: _, ...rest } = kept.get();
    const before = was[input.uid];
    kept.set(before ? { ...rest, [input.uid]: before } : rest);
    tell.run({ input: { text: unsaid[out.kind] } });
    return out.kind;
  },
});

export const signIn = operation({
  label: "mail.signIn",
  input: z.object({ provider: z.enum(["google", "microsoft", "gmail"]) }),
  depends: { ask: mailApi["signin.open"], tell },
  run: async ({ ask, tell }, { input }) => {
    const out = await ask.run({ input }).catch(() => ({ kind: "failed" as const }));
    tell.run({
      input: {
        text:
          out.kind === "opened"
            ? "Finish signing in in your browser. Mail picks it up from there."
            : "Could not open your browser.",
      },
    });
    return out.kind;
  },
});
