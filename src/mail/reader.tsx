import { useNavigate, useRouter } from "@tanstack/react-router";
import { useData, useResource, useRun } from "@tinkered/react";
import { type ReactNode, Suspense } from "react";

import { type Draft, ui } from "@/ui";
import { FocusedInput } from "@/ui/focused-input";
import { Go } from "@/ui/go";
import {
  ArchiveIcon,
  BackIcon,
  ClipIcon,
  ImageIcon,
  ForwardIcon,
  ReplyAllIcon,
  ReplyIcon,
  ShieldIcon,
  SpamIcon,
  StarIcon,
  TrashIcon,
  UnreadIcon,
  WideIcon,
} from "@/ui/icons";

import { InviteCard } from "./calendar";
import { sendDraft } from "./compose";
import {
  type Account,
  type Address,
  type MailAction,
  mailApi,
  mailBoard,
  type Opened,
  type ThreadItem,
} from "./contract";
import { editorModule } from "./editor-module";
import { Face } from "./face";
import { forget, hopeAct, hopeMark, hopes } from "./hope";
import { Dest, When } from "./inbox";
import { Finds, Teach } from "./route";

type OpenAnswer = Opened | { kind: "gone"; id: string };

export function People({
  list,
  alias = "",
  me = "",
  shown = 3,
}: {
  list: Address[];
  alias?: string;
  me?: string;
  shown?: number;
}) {
  const rest = list.slice(shown);

  return (
    <>
      {list.slice(0, shown).map((p, i) => {
        const address = p.address.toLowerCase();
        const own = address === me || (alias !== "" && address === alias);
        return (
          <span
            key={`${p.address}${i}`}
            className={own ? "person me" : "person"}
            title={p.address}
            data-ui="person"
            data-key={p.address}
          >
            {own
              ? alias && address === alias
                ? alias.slice(0, alias.indexOf("@"))
                : "me"
              : p.name || p.address}
          </span>
        );
      })}
      {rest.length > 0 && (
        <span className="person more" title={rest.map((p) => p.address).join(", ")} data-ui="more">
          +{rest.length}
        </span>
      )}
    </>
  );
}

export function Size({ bytes }: { bytes: number }) {
  const text =
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`;
  return <>{text}</>;
}

export function Reader({ out, box, images }: { out: OpenAnswer; box: string; images: boolean }) {
  switch (out.kind) {
    case "gone":
      return (
        <section className="reader idle" aria-label="Message" data-ui="reader">
          <small className="label">Gone</small>
          <p className="quiet">This message is no longer in the box.</p>
        </section>
      );
    case "message":
      return <Message key={out.thread[0]?.id ?? out.id} message={out} box={box} images={images} />;
  }
}

function ImageNotice({ message, box, images }: { message: Opened; box: string; images: boolean }) {
  if (message.remote === 0) return null;
  const hidden = !images && !message.trusted;

  return (
    <div className="notice" aria-label="Remote images" data-ui="images">
      {message.trusted ? <ShieldIcon /> : <ImageIcon />}
      <ImageState message={message} hidden={hidden} />
      {hidden && (
        <Go
          to={["box", box, message.id]}
          search="?images=true"
          className="link"
          title="Show remote images once (i)"
          data={{ "data-act": "images", "data-ui": "show-images" }}
        >
          Show
        </Go>
      )}
      {message.domain && <Trust message={message} />}
    </div>
  );
}

function ImageState({ message, hidden }: { message: Opened; hidden: boolean }) {
  if (message.trusted) return <span>Images from {message.domain}</span>;
  if (!hidden) return <span>Images shown</span>;

  return (
    <span>
      <b>{message.remote}</b> {message.remote === 1 ? "image" : "images"} hidden
    </span>
  );
}

function Trust({ message }: { message: Opened }) {
  const trust = useRun(mailApi["image.trust"]);
  const router = useRouter();
  const what = message.trusted
    ? `Stop loading images from ${message.domain} by themselves`
    : `Always load images from ${message.domain}`;

  return (
    <button
      type="button"
      className="link"
      title={what}
      aria-pressed={message.trusted}
      data-ui="trust"
      disabled={trust.isPending}
      onClick={() =>
        void trust
          .runAsync({ input: { domain: message.domain, trust: !message.trusted } })
          .then(() => router.invalidate())
      }
    >
      {message.trusted ? "Stop" : `Always from ${message.domain}`}
    </button>
  );
}

function Foot({ message, box, images }: { message: Opened; box: string; images: boolean }) {
  if (message.attachments.length === 0 && message.remote === 0) return null;

  return (
    <footer className="sheet-foot" data-ui="page-foot">
      {message.attachments.length > 0 && (
        <ul
          className="files"
          aria-label={`${message.attachments.length} attachments`}
          data-ui="files"
        >
          {message.attachments.map((a) => (
            <li key={a.part} data-ui="file" data-key={String(a.part)}>
              <File id={message.id} part={a.part} name={a.name} size={a.size} />
            </li>
          ))}
        </ul>
      )}
      <ImageNotice message={message} box={box} images={images} />
    </footer>
  );
}

function ActButton({
  id,
  box,
  action,
  label,
  keyHint,
  on,
  children,
}: {
  id: string;
  box: string;
  action: MailAction;
  label: string;
  keyHint: string;
  on?: boolean;
  children: ReactNode;
}) {
  const act = useRun(hopeAct);
  const settle = useRun(forget);
  const navigate = useNavigate();
  const router = useRouter();
  const stays = action === "star" || action === "unstar";

  return (
    <button
      type="button"
      className={`icon-key${on === undefined ? "" : " star"}${on ? " on" : ""}`}
      title={`${label} (${keyHint})`}
      aria-label={label}
      aria-pressed={on}
      data-act={stays ? "star" : action}
      data-ui={stays ? "star" : action}
      onClick={() => {
        const going = act.runAsync({ input: { ids: [id], box, action } });
        if (!stays) {
          void navigate({ to: "/box/$box", params: { box } });
          return;
        }
        void going
          .then((out) => (out === "done" ? router.invalidate() : undefined))
          .then(() => settle.run({ input: { ids: [id] } }));
      }}
    >
      {children}
    </button>
  );
}

function MoveTo({ id, box }: { id: string; box: string }) {
  const act = useRun(hopeAct);
  const navigate = useNavigate();
  const account = id.slice(0, id.indexOf(":"));
  const folders = useData(mailBoard.folders.where({})).filter((f) => f.account === account);
  const here = box.includes("~") ? box.slice(box.indexOf("~") + 1) : "INBOX";

  return (
    <select
      className="move"
      data-ui="move"
      aria-label="Move to folder"
      title="Move to folder"
      value=""
      onChange={(event) => {
        const to = event.target.value;
        if (!to) return;

        act.run({ input: { ids: [id], box, action: "move", to } });
        void navigate({ to: "/box/$box", params: { box } });
      }}
    >
      <option value="">Move…</option>
      {folders
        .filter((f) => f.id !== here)
        .map((f) => (
          <option key={f.id} value={f.id} data-ui="folder" data-key={f.id}>
            {f.kind === "label" ? f.name : f.kind[0]?.toUpperCase() + f.kind.slice(1)}
          </option>
        ))}
    </select>
  );
}

function Answer({ message }: { message: Opened }) {
  const start = useRun(ui.startDraft);
  const id = message.id;
  const account = id.slice(0, id.indexOf(":"));
  const own = useData(mailBoard.accounts.where({})).find((a) => a.id === account);
  const self = new Set([own?.email ?? "", message.alias].map((a) => a.toLowerCase()));
  const sender = message.from.address;
  const others = [...message.to, ...message.cc]
    .map((p) => p.address)
    .filter((a, i, all) => all.indexOf(a) === i)
    .filter((a) => !self.has(a.toLowerCase()) && a.toLowerCase() !== sender.toLowerCase());
  const base = { account, reply: id, subject: message.subject };

  return (
    <>
      <button
        type="button"
        className="icon-key"
        title="Reply (r)"
        aria-label="Reply"
        data-act="reply"
        data-ui="reply"
        onClick={() => start.run({ input: { ...base, mode: "reply", to: sender, cc: "" } })}
      >
        <ReplyIcon />
      </button>
      <button
        type="button"
        className="icon-key"
        title="Reply all (a)"
        aria-label="Reply all"
        data-act="reply-all"
        data-ui="reply-all"
        disabled={others.length === 0}
        onClick={() =>
          start.run({ input: { ...base, mode: "all", to: sender, cc: others.join(", ") } })
        }
      >
        <ReplyAllIcon />
      </button>
      <button
        type="button"
        className="icon-key"
        title="Forward (Shift+F)"
        aria-label="Forward"
        data-act="forward"
        data-ui="forward"
        onClick={() => start.run({ input: { ...base, mode: "forward", to: "", cc: "" } })}
      >
        <ForwardIcon />
      </button>
    </>
  );
}

function Tools({ message, box }: { message: Opened; box: string }) {
  const mark = useRun(hopeMark);
  const navigate = useNavigate();
  const id = message.id;
  const starred = useData(hopes, (h) => h.starred[id]) ?? message.starred;

  return (
    <div className="tools" role="toolbar" aria-label="Mail actions" data-ui="actions">
      <Answer message={message} />
      <span className="sep" />
      <ActButton
        id={id}
        box={box}
        action={starred ? "unstar" : "star"}
        label={starred ? "Unstar" : "Star"}
        keyHint="s"
        on={starred}
      >
        <StarIcon />
      </ActButton>
      <button
        type="button"
        className="icon-key"
        title="Mark unread (u)"
        aria-label="Mark unread"
        data-ui="unread"
        onClick={() => {
          mark.run({ input: { ids: [id], unread: true } });
          void navigate({ to: "/box/$box", params: { box } });
        }}
      >
        <UnreadIcon />
      </button>
      <span className="sep" />
      <ActButton id={id} box={box} action="archive" label="Archive" keyHint="e">
        <ArchiveIcon />
      </ActButton>
      <ActButton id={id} box={box} action="trash" label="Delete" keyHint="#">
        <TrashIcon />
      </ActButton>
      <ActButton id={id} box={box} action="spam" label="Report spam" keyHint="!">
        <SpamIcon />
      </ActButton>
      <MoveTo id={id} box={box} />
      <span className="sep" />
      <Teach id={id} />
      <Wide />
    </div>
  );
}

function Wide() {
  const on = useData(ui.wide);
  const toggle = useRun(ui.toggleWide);
  const what = on ? "Exit full width (f)" : "Full width (f)";

  return (
    <button
      type="button"
      className="icon-key"
      title={what}
      aria-label={what}
      aria-pressed={on}
      data-act="wide"
      data-ui="wide"
      onClick={() => toggle.run()}
    >
      <WideIcon on={on} />
    </button>
  );
}

function Message({ message, box, images }: { message: Opened; box: string; images: boolean }) {
  const owner = message.id.slice(0, message.id.indexOf(":"));
  const mark = useData(mailBoard.accounts.where({})).find((a) => a.id === owner);
  const items = message.thread.some((t) => t.id === message.id) ? message.thread : [];
  const at = items.findIndex((t) => t.id === message.id);
  const self: ThreadItem = {
    id: message.id,
    fromName: message.from.name,
    fromAddr: message.from.address,
    date: message.date,
    unread: false,
    text: "",
    srcdoc: message.srcdoc,
    to: message.to,
    cc: message.cc,
  };

  return (
    <section className="reader" aria-label="Message" data-ui="reader">
      <header className="reader-head" data-ui="reader-head">
        <h2 title={message.subject} data-ui="subject">
          <Go
            to={["box", box]}
            exact
            className="back icon-key"
            title="Back (Esc)"
            data={{ "data-ui": "back" }}
          >
            <BackIcon />
          </Go>
          {message.subject || "(no subject)"}
        </h2>
        <Tools key={message.id} message={message} box={box} />
      </header>
      <div
        className="pages"
        data-ui="pages"
        aria-label={items.length ? `Conversation of ${items.length} mails` : undefined}
      >
        {(items.length === 0 ? [self] : items).map((item, i) => (
          <Sheet
            key={item.id}
            item={item.id === message.id ? self : item}
            on={item.id === message.id}
            mark={mark}
            alias={message.alias}
            n={items.length ? `${i + 1}/${items.length}` : ""}
            lead={
              item.id === message.id ? (
                <>
                  <InviteCard message={message} />
                  <Finds message={message} />
                </>
              ) : null
            }
          >
            {item.id === message.id ? (
              <Foot message={message} box={box} images={images} />
            ) : (
              <SheetGo item={item} box={box} near={i - at} />
            )}
          </Sheet>
        ))}
      </div>
      <Composer message={message} />
    </section>
  );
}

function Composer({ message }: { message: Opened }) {
  const draft = useData(ui.draft);
  if (draft.phase === "closed" || draft.reply !== message.id) return null;

  return <DraftForm draft={draft} />;
}

const draftNames: Record<Draft["mode"], string> = {
  reply: "Reply",
  all: "Reply all",
  forward: "Forward",
  new: "New mail",
};

export function DraftForm({ draft }: { draft: Draft }) {
  const send = useRun(sendDraft);

  return (
    <form
      className="composer"
      aria-label={draftNames[draft.mode]}
      aria-busy={draft.phase === "sending"}
      data-ui="composer"
      data-mode={draft.mode}
      data-phase={draft.phase}
      onSubmit={(event) => {
        event.preventDefault();
        send.run();
      }}
    >
      <DraftFields draft={draft} />
      <Suspense fallback={<div className="editor-body" aria-busy="true" data-ui="editor-wait" />}>
        <DraftText draft={draft} />
      </Suspense>
      <DraftFoot draft={draft} />
    </form>
  );
}

function DraftText({ draft }: { draft: Draft }) {
  const { Editor } = useResource(editorModule);

  return <Editor draft={draft} />;
}

function DraftFields({ draft }: { draft: Draft }) {
  const edit = useRun(ui.editDraft);
  const sending = draft.phase === "sending";
  const To = draft.mode === "forward" || draft.mode === "new" ? FocusedInput : "input";

  return (
    <>
      <label className="field" data-ui="to">
        <small className="label">To</small>
        <To
          value={draft.to}
          readOnly={sending}
          spellCheck={false}
          onChange={(event) => edit.run({ input: { to: event.target.value } })}
        />
      </label>
      {(draft.cc || draft.mode === "all") && (
        <label className="field" data-ui="cc">
          <small className="label">Cc</small>
          <input
            value={draft.cc}
            readOnly={sending}
            spellCheck={false}
            onChange={(event) => edit.run({ input: { cc: event.target.value } })}
          />
        </label>
      )}
      <label className="field" data-ui="subject">
        <small className="label">Subject</small>
        <input
          value={draft.subject}
          readOnly={sending}
          onChange={(event) => edit.run({ input: { subject: event.target.value } })}
        />
      </label>
    </>
  );
}

function DraftFoot({ draft }: { draft: Draft }) {
  const close = useRun(ui.closeDraft);
  const sending = draft.phase === "sending";
  const ready = draft.to.split(/[\s,;]+/).some(Boolean);

  return (
    <div className="composer-foot" data-ui="composer-foot">
      <DraftFrom draft={draft} />
      <QuoteSwitch draft={draft} />
      {draft.error && (
        <small className="label warn" title={draft.error} data-ui="send-error">
          {draft.error}
        </small>
      )}
      <button
        type="button"
        className="key"
        disabled={sending}
        data-ui="discard"
        onClick={() => close.run()}
      >
        Discard
      </button>
      <button
        type="submit"
        className="key send"
        disabled={sending || !ready}
        title="Send (Ctrl+Enter)"
        data-ui="send"
      >
        {sending ? "Sending…" : draft.phase === "failed" ? "Try again" : "Send"}
      </button>
    </div>
  );
}

function QuoteSwitch({ draft }: { draft: Draft }) {
  const edit = useRun(ui.editDraft);
  if (!draft.reply) return null;

  return (
    <button
      type="button"
      className="key quiet-key"
      role="switch"
      aria-checked={draft.quote}
      disabled={draft.phase === "sending"}
      title={draft.quote ? "The original mail goes below yours" : "Only your text goes"}
      data-ui="quote-original"
      onClick={() => edit.run({ input: { quote: !draft.quote } })}
    >
      {draft.quote ? "With the original" : "Without the original"}
    </button>
  );
}

function DraftFrom({ draft }: { draft: Draft }) {
  const accounts = useData(mailBoard.accounts.where({}));
  const edit = useRun(ui.editDraft);
  const from = accounts.find((a) => a.id === draft.account);
  if (draft.mode !== "new" || accounts.length < 2) {
    return (
      <small className="label" data-ui="from">
        From {from ? from.email : draft.account}
      </small>
    );
  }

  return (
    <label className="label from-pick" data-ui="from">
      From
      <select
        value={draft.account}
        disabled={draft.phase === "sending"}
        onChange={(event) => edit.run({ input: { account: event.target.value } })}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.email}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NewMail() {
  const draft = useData(ui.draft);
  if (draft.phase === "closed" || draft.mode !== "new") return null;

  return (
    <div className="dock" data-ui="dock">
      <DraftForm draft={draft} />
    </div>
  );
}

function Sheet({
  item,
  on,
  mark,
  alias,
  n,
  lead,
  children,
}: {
  item: ThreadItem;
  on: boolean;
  mark: Account | undefined;
  alias: string;
  n: string;
  lead: ReactNode;
  children: ReactNode;
}) {
  const sender = item.fromName || item.fromAddr;

  return (
    <article
      className={`sheet${on ? " on" : ""}${item.unread ? " unread" : ""}`}
      aria-current={on ? "page" : undefined}
      data-ui="page"
      data-key={item.id}
    >
      <div key="who" className="who" data-ui="who">
        <Face address={item.fromAddr} name={sender} size="lg" />
        <div className="who-top" data-ui="from">
          <b title={item.fromAddr}>{sender}</b>
          <small>{item.fromAddr}</small>
          <When at={item.date} />
          {n && <small className="sheet-n">{n}</small>}
        </div>
        <SheetTo item={item} mark={mark} alias={alias} />
      </div>
      {lead}
      <SheetBody key="body" item={item} on={on} />
      {children}
    </article>
  );
}

function SheetTo({
  item,
  mark,
  alias,
}: {
  item: ThreadItem;
  mark: Account | undefined;
  alias: string;
}) {
  if (item.to.length + item.cc.length === 0) return null;
  const me = mark?.email.toLowerCase();

  return (
    <div className="who-to" data-hue={mark?.hue} data-ui="to">
      <Dest mark={mark} alias="" />
      <span className="to">
        <People list={item.to} alias={alias} me={me} />
        {item.cc.length > 0 && (
          <span className="cc" data-ui="cc">
            <small>cc</small>
            <People list={item.cc} alias={alias} me={me} />
          </span>
        )}
      </span>
    </div>
  );
}

function SheetGo({ item, box, near }: { item: ThreadItem; box: string; near: number }) {
  const name = near === -1 ? "thread-prev" : near === 1 ? "thread-next" : "";

  return (
    <Go
      to={["box", box, item.id]}
      className="sheet-go"
      title={`Open ${item.fromName}'s mail`}
      data={name ? { "data-act": name, "data-ui": "open" } : { "data-ui": "open" }}
    >
      {null}
    </Go>
  );
}

function SheetBody({ item, on }: { item: ThreadItem; on: boolean }) {
  if (!item.srcdoc) {
    return (
      <span className="sheet-text" data-ui="text">
        {item.text || "Open to read this mail."}
      </span>
    );
  }

  return (
    <iframe
      className="body"
      data-ui="body"
      title={`${item.fromName || item.fromAddr}'s mail`}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      data-mail={item.id}
      referrerPolicy="no-referrer"
      tabIndex={on ? undefined : -1}
      srcDoc={item.srcdoc}
    />
  );
}

export function OpenFailed({ error }: { error: unknown }) {
  const fault = mailApi.fault.is(error) ? error.fault : "failed";

  return (
    <section className="reader idle" aria-label="Message" data-ui="reader">
      <small className="label warn">Could not open · {fault}</small>
      <p className="quiet flat">
        The mail could not be fetched from its provider. It will be tried again when you open it.
      </p>
    </section>
  );
}

function File({ id, part, name, size }: { id: string; part: number; name: string; size: number }) {
  const leave = useRun(ui.leave);

  return (
    <button
      type="button"
      className="file"
      data-ui="open"
      title={`Open ${name}`}
      onClick={() =>
        leave.run({ input: { url: `/api/att/${encodeURIComponent(id)}/${part}`, away: true } })
      }
    >
      <ClipIcon />
      <span className="name">{name}</span>
      <small className="label">
        <Size bytes={size} />
      </small>
    </button>
  );
}
