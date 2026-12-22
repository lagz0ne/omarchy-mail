import { useData, useRun } from "@tinkered/react";

import { sendDraft } from "@/mail/compose";
import { mailBoard } from "@/mail/contract";
import { type Draft, ui } from "@/ui";

import { clip, column, row, useLook } from "./look";
import { Key, Label } from "./parts";

const hints: Record<Draft["mode"], string> = {
  reply: "Write your reply",
  all: "Write your reply to everyone",
  forward: "Add a note",
  new: "Write your message",
};

const linked = (line: string) =>
  Bun.escapeHTML(line).replaceAll(/https?:\/\/[^\s<>"']+/g, (url) => `<a href="${url}">${url}</a>`);

const htmlOf = (text: string) =>
  text.trim() === ""
    ? ""
    : text
        .split(/\n{2,}/)
        .map((part) => `<p>${part.split("\n").map(linked).join("<br>")}</p>`)
        .join("");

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
  const look = useLook();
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

export function DraftForm({ draft, docked }: { draft: Draft; docked?: boolean }) {
  const look = useLook();
  const edit = useRun(ui.editDraft);
  const close = useRun(ui.closeDraft);
  const send = useRun(sendDraft);
  const sending = draft.phase === "sending";
  const ready = draft.to.split(/[\s,;]+/).some(Boolean);
  const post = () => {
    if (ready && !sending) send.run();
  };

  return (
    <div
      testId="composer"
      onKeyDown={(event) => {
        const { ctrl, cmd } = event.modifiers ?? {};
        if (event.key === "enter" && (ctrl || cmd)) {
          event.preventDefault();
          post();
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
        marginLeft: docked ? 0 : 6,
        marginRight: docked ? 0 : 6,
        marginBottom: docked ? 0 : 6,
        borderRadius: look.r.lg,
        backgroundColor: docked ? look.raised : look.up,
        boxShadow: docked ? look.float : look.lifted,
      }}
    >
      <Field
        name="To"
        value={draft.to}
        focus={draft.mode === "forward" || draft.mode === "new"}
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
      <textarea
        key={draft.key}
        testId="draft-text"
        value={draft.text}
        autoFocus={draft.mode === "reply" || draft.mode === "all"}
        placeholder={hints[draft.mode]}
        minRows={docked ? 10 : 6}
        maxRows={docked ? 18 : 10}
        theme={{ caret: look.warm }}
        onChange={(event) => {
          const text = event.value ?? "";
          edit.run({ input: { text, html: htmlOf(text) } });
        }}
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
        <Key id="send" hot off={sending || !ready} onClick={post}>
          {sending ? "Sending…" : draft.phase === "failed" ? "Try again" : "Send"}
        </Key>
      </div>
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
