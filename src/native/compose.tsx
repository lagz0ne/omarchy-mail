/** @jsxImportSource @gpuix/react */
import { operation } from "@tinkered/core";
import { useData, useRun } from "@tinkered/react";
import { z } from "zod";

import { sendDraft } from "@/mail/compose";
import { mailBoard } from "@/mail/contract";
import { draft, type Draft, editDraft, ui } from "@/ui";

import { clip, column, row, looks } from "./look";
import { Key, Label } from "./parts";

const hints: Record<Draft["mode"], string> = {
  reply: "Write your reply",
  all: "Write your reply to everyone",
  forward: "Add a note",
  new: "Write your message",
};

const linked = operation({
  label: "draft.linked",
  input: z.string(),
  run: (_, { input }) =>
    Bun.escapeHTML(input).replaceAll(
      /https?:\/\/[^\s<>"']+/g,
      (url) => `<a href="${url}">${url}</a>`,
    ),
});

const writeDraft = operation({
  label: "draft.write",
  input: z.object({ text: z.string() }),
  depends: { linked, editDraft },
  run: ({ linked, editDraft }, { input }) => {
    const { text } = input;
    const parts = text.trim() ? text.split(/\n{2,}/) : [];
    const html = parts
      .map((part) => part.split("\n").map((line) => linked.run({ input: line })))
      .map((lines) => `<p>${lines.join("<br>")}</p>`)
      .join("");
    return editDraft.run({ input: { text, html } });
  },
});

const postDraft = operation({
  label: "draft.post",
  depends: { draft: draft.atScope.controller, sendDraft },
  run: async ({ draft, sendDraft }) => {
    const { phase, to } = draft.get();
    if (phase === "sending" || !/[^\s,;]/.test(to)) return "unready" as const;
    return sendDraft.run();
  },
});

function Field({
  name,
  value,
  focus,
  onChange,
}: {
  name: "To" | "Cc" | "Subject";
  value: string;
  focus?: boolean;
  onChange: (value: string) => void;
}) {
  const look = useData(looks);
  return (
    <div
      style={{
        ...row,
        minHeight: 30,
        gap: 8,
        borderBottomWidth: 1,
        borderColor: look.soft,
      }}
    >
      <Label style={{ width: 52, flexShrink: 0 }}>{name}</Label>
      <input
        testId={`draft-${name.toLowerCase()}`}
        value={value}
        autoFocus={focus}
        theme={{ caret: look.warm }}
        onChange={(event) => onChange(event.value ?? "")}
        style={{
          flexGrow: 1,
          minWidth: 0,
          color: look.fg,
          fontSize: 13,
          lineHeight: 20,
          fontFamily: look.font,
        }}
      />
    </div>
  );
}

function From({ draft }: { draft: Draft }) {
  const accounts = useData(mailBoard.accounts.where({}));
  const edit = useRun(ui.editDraft);
  const at = accounts.findIndex((a) => a.id === draft.account);
  const from = accounts[at];
  const next = accounts[(at + 1) % accounts.length];
  const many = draft.mode === "new" && accounts.length > 1;

  return (
    <div
      testId="draft-from"
      onClick={() => many && next && edit.run({ input: { account: next.id } })}
      style={{ flexGrow: 1, minWidth: 0, cursor: many ? "pointer" : "default", userSelect: "none" }}
    >
      <Label style={clip}>{`From ${from?.email ?? draft.account}${many ? " · change" : ""}`}</Label>
    </div>
  );
}

const sendWords = { editing: "Send", closed: "Send", sending: "Sending…", failed: "Try again" };

function Actions({ draft, ready, onSend }: { draft: Draft; ready: boolean; onSend: () => void }) {
  const look = useData(looks);
  const edit = useRun(ui.editDraft);
  const close = useRun(ui.closeDraft);
  const sending = draft.phase === "sending";

  return (
    <div style={{ ...row, gap: 6 }}>
      <From draft={draft} />
      {draft.reply ? (
        <Key
          id="draft-quote"
          on={draft.quote}
          off={sending}
          onClick={() => edit.run({ input: { quote: !draft.quote } })}
        >
          {draft.quote ? "With the original" : "Without the original"}
        </Key>
      ) : null}
      {draft.error ? (
        <Label color={look.warm} style={{ ...clip, maxWidth: 220 }}>
          {draft.error}
        </Label>
      ) : null}
      <Key id="discard" off={sending} onClick={() => close.run()}>
        Discard
      </Key>
      <Key id="send" hot off={!ready} onClick={onSend}>
        {sendWords[draft.phase]}
      </Key>
    </div>
  );
}

function Fields({ draft }: { draft: Draft }) {
  const edit = useRun(ui.editDraft);
  const unnamed = draft.mode === "forward" || draft.mode === "new";
  return (
    <>
      <Field
        name="To"
        value={draft.to}
        focus={unnamed}
        onChange={(to) => edit.run({ input: { to } })}
      />
      {draft.cc || draft.mode === "all" ? (
        <Field name="Cc" value={draft.cc} onChange={(cc) => edit.run({ input: { cc } })} />
      ) : null}
      <Field
        name="Subject"
        value={draft.subject}
        onChange={(subject) => edit.run({ input: { subject } })}
      />
    </>
  );
}

export function DraftForm({ draft, docked = false }: { draft: Draft; docked?: boolean }) {
  const look = useData(looks);
  const write = useRun(writeDraft);
  const send = useRun(postDraft);
  const seat = look.seat[docked ? "docked" : "inline"];
  const ready = draft.phase !== "sending" && draft.to.split(/[\s,;]+/).some(Boolean);

  return (
    <div
      testId="composer"
      onKeyDown={(event) => {
        const { ctrl, cmd } = event.modifiers ?? {};
        if (event.key === "enter" && (ctrl || cmd)) {
          event.preventDefault();
          send.run();
        }
      }}
      style={{
        ...column,
        flexShrink: 0,
        gap: 4,
        paddingTop: 8,
        paddingBottom: 8,
        paddingLeft: 12,
        paddingRight: 12,
        marginLeft: seat.margin,
        marginRight: seat.margin,
        marginBottom: seat.margin,
        borderRadius: look.r.lg,
        backgroundColor: seat.back,
        boxShadow: seat.shadow,
      }}
    >
      <Fields draft={draft} />
      <textarea
        key={draft.key}
        testId="draft-text"
        value={draft.text}
        autoFocus={draft.mode === "reply" || draft.mode === "all"}
        placeholder={hints[draft.mode]}
        minRows={seat.rows.min}
        maxRows={seat.rows.max}
        theme={{ caret: look.warm }}
        onChange={(event) => write.run({ input: { text: event.value ?? "" } })}
        style={{
          width: "100%",
          marginTop: 6,
          marginBottom: 6,
          color: look.fg,
          fontSize: 13,
          lineHeight: 21,
          fontFamily: look.font,
        }}
      />
      <Actions draft={draft} ready={ready} onSend={() => send.run()} />
    </div>
  );
}

export function NewMail() {
  const draft = useData(ui.draft);
  if (draft.phase === "closed" || draft.mode !== "new") return null;
  return (
    <anchored fill="window" occlude={false} style={{ backgroundColor: "transparent" }}>
      <div style={{ position: "absolute", right: 16, bottom: 16, width: 640 }}>
        <DraftForm draft={draft} docked />
      </div>
    </anchored>
  );
}
