/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";

import { mailBoard } from "@/mail/contract";
import { type Draft, ui } from "@/ui";

import { postDraft, pressDraft, richText, styleDraft, type styles, writeDraft } from "./draft";
import { clip, column, row, looks } from "./look";
import { Key, Label } from "./parts";

const hints: Record<Draft["mode"], string> = {
  reply: "Write your reply",
  all: "Write your reply to everyone",
  forward: "Add a note",
  new: "Write your message",
};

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
        height: 28,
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
          as="quiet"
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
      <Key id="send" as="hot" off={!ready} onClick={onSend}>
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

const marks: readonly (readonly [(typeof styles)[number], string, object])[] = [
  ["bold", "B", { fontWeight: 700 }],
  ["italic", "I", { fontStyle: "italic" }],
  ["underline", "U", { textDecoration: "underline" }],
  ["bullets", "•", {}],
  ["numbers", "1.", {}],
  ["quote", "“", {}],
];

function Marks() {
  const look = useData(looks);
  const style = useRun(styleDraft);
  return (
    <div style={{ ...row, height: 32, gap: 2 }}>
      {marks.map(([name, sign, drawn]) => (
        <div key={name} style={row}>
          {name === "bullets" ? (
            <div
              style={{
                width: 1,
                height: 14,
                marginLeft: 4,
                marginRight: 6,
                backgroundColor: look.edge,
              }}
            />
          ) : null}
          <div
            testId={`mark-${name}`}
            role="button"
            aria-label={name}
            onClick={() => style.run({ input: { style: name } })}
            style={{
              ...row,
              width: 24,
              height: 24,
              justifyContent: "center",
              borderRadius: look.r.ctl,
              cursor: "pointer",
              userSelect: "none",
              hover: { backgroundColor: look.veil1 },
            }}
          >
            <text style={{ color: look.text2, fontSize: 12, lineHeight: 18, ...drawn }}>
              {sign}
            </text>
          </div>
        </div>
      ))}
    </div>
  );
}

function Styled({ text }: { text: string }) {
  const look = useData(looks);
  const source = useData(richText);
  if (!source || !text) return null;
  return (
    <div
      testId="draft-preview"
      style={{
        maxHeight: 180,
        paddingTop: 8,
        paddingBottom: 8,
        borderTopWidth: 1,
        borderColor: look.soft,
        overflowY: "scroll",
      }}
    >
      <markdown source={source} style={{ color: look.fg, fontSize: 13, fontFamily: look.font }} />
    </div>
  );
}

export function DraftForm({ draft, docked = false }: { draft: Draft; docked?: boolean }) {
  const look = useData(looks);
  const write = useRun(writeDraft);
  const press = useRun(pressDraft);
  const send = useRun(postDraft);
  const seat = look.seat[docked ? "docked" : "inline"];
  const ready = draft.phase !== "sending" && draft.to.split(/[\s,;]+/).some(Boolean);

  return (
    <div
      testId="composer"
      onKeyDown={(event) => {
        const { ctrl = false, cmd = false, shift = false } = event.modifiers ?? {};
        if (!ctrl && !cmd) return;
        press.run({ input: { key: event.key ?? "", ctrl: true, shift } });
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
      <Marks />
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
          marginBottom: 6,
          color: look.fg,
          fontSize: 13,
          lineHeight: 21,
          fontFamily: look.font,
        }}
      />
      <Styled text={draft.text} />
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
