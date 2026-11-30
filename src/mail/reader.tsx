import { useNavigate, useRouter } from "@tanstack/react-router";
import { useData, useRun } from "@tinkered/react";
import type { ReactNode } from "react";

import { ui } from "@/ui";
import { Go } from "@/ui/go";
import {
  ArchiveIcon,
  BackIcon,
  ClipIcon,
  ImageIcon,
  ShieldIcon,
  SpamIcon,
  StarIcon,
  TrashIcon,
  UnreadIcon,
  WideIcon,
} from "@/ui/icons";

import {
  type Account,
  type ActAnswer,
  type Address,
  type MailAction,
  mailApi,
  mailBoard,
  type Opened,
  type ThreadItem,
} from "./contract";
import { Face } from "./face";
import { Dest, When } from "./inbox";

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
      return <Message key={out.id} message={out} box={box} images={images} />;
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
  const act = useRun(mailApi["mail.act"]);
  const navigate = useNavigate();
  const router = useRouter();
  const stays = action === "star" || action === "unstar";

  return (
    <>
      <button
        type="button"
        className={`icon-key${on === undefined ? "" : " star"}${on ? " on" : ""}`}
        title={`${label} (${keyHint})`}
        aria-label={label}
        aria-pressed={on}
        data-act={stays ? "star" : action}
        data-ui={stays ? "star" : action}
        disabled={act.isPending}
        onClick={() =>
          void act.runAsync({ input: { id, box, action } }).then((out) => {
            if (out.kind !== "done") return undefined;
            return stays ? router.invalidate() : navigate({ to: "/box/$box", params: { box } });
          })
        }
      >
        {children}
      </button>
      <Unsupported out={act.data} />
    </>
  );
}

function MoveTo({ id, box }: { id: string; box: string }) {
  const act = useRun(mailApi["mail.act"]);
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
      disabled={act.isPending}
      onChange={(event) => {
        const to = event.target.value;
        if (!to) return;

        void act
          .runAsync({ input: { id, box, action: "move", to } })
          .then((out) =>
            out.kind === "done" ? navigate({ to: "/box/$box", params: { box } }) : undefined,
          );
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

function Tools({ message, box }: { message: Opened; box: string }) {
  const mark = useRun(mailApi["mail.mark"]);
  const id = message.id;

  return (
    <div className="tools" role="toolbar" aria-label="Mail actions" data-ui="actions">
      <ActButton
        id={id}
        box={box}
        action={message.starred ? "unstar" : "star"}
        label={message.starred ? "Unstar" : "Star"}
        keyHint="s"
        on={message.starred}
      >
        <StarIcon />
      </ActButton>
      <button
        type="button"
        className="icon-key"
        title="Mark unread (u)"
        aria-label="Mark unread"
        data-ui="unread"
        onClick={() => mark.run({ input: { id, unread: true } })}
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

function Unsupported({ out }: { out: ActAnswer | undefined }) {
  switch (out?.kind) {
    case undefined:
    case "done":
      return null;
    case "unsupported":
      return (
        <small className="label warn" data-ui="unsupported">
          No {out.action} folder here
        </small>
      );
    case "gone":
      return (
        <small className="label warn" data-ui="gone">
          Gone
        </small>
      );
  }
}

function Message({ message, box, images }: { message: Opened; box: string; images: boolean }) {
  const owner = message.id.slice(0, message.id.indexOf(":"));
  const mark = useData(mailBoard.accounts.where({})).find((a) => a.id === owner);
  const items = message.thread.some((t) => t.id === message.id) ? message.thread : [];
  const at = items.findIndex((t) => t.id === message.id);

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
        <Tools message={message} box={box} />
      </header>
      <div
        className="pages"
        data-ui="pages"
        aria-label={items.length ? `Conversation of ${items.length} mails` : undefined}
      >
        {items.length === 0 ? (
          <Sheet message={message} box={box} images={images} mark={mark} n="" />
        ) : (
          items.map((item, i) =>
            item.id === message.id ? (
              <Sheet
                key={item.id}
                message={message}
                box={box}
                images={images}
                mark={mark}
                n={`${i + 1}/${items.length}`}
              />
            ) : (
              <SheetPeek
                key={item.id}
                item={item}
                box={box}
                n={`${i + 1}/${items.length}`}
                act={i === at - 1 ? "thread-prev" : i === at + 1 ? "thread-next" : ""}
              />
            ),
          )
        )}
      </div>
    </section>
  );
}

function Sheet({
  message,
  box,
  images,
  mark,
  n,
}: {
  message: Opened;
  box: string;
  images: boolean;
  mark: Account | undefined;
  n: string;
}) {
  const sender = message.from.name || message.from.address;

  return (
    <article className="sheet on" aria-current="page" data-ui="page" data-key={message.id}>
      <div className="who" data-ui="who">
        <Face address={message.from.address} name={sender} size="lg" />
        <div className="who-top" data-ui="from">
          <b title={message.from.address}>{sender}</b>
          <small>{message.from.address}</small>
          <When at={message.date} />
          {n && <small className="sheet-n">{n}</small>}
        </div>
        <div className="who-to" data-hue={mark?.hue} data-ui="to">
          <Dest mark={mark} alias="" />
          <span className="to">
            <People list={message.to} alias={message.alias} me={mark?.email.toLowerCase()} />
            {message.cc.length > 0 && (
              <span className="cc" data-ui="cc">
                <small>cc</small>
                <People list={message.cc} alias={message.alias} me={mark?.email.toLowerCase()} />
              </span>
            )}
          </span>
        </div>
      </div>
      <iframe
        className="body"
        data-ui="body"
        title={message.subject}
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={message.srcdoc}
      />
      <Foot message={message} box={box} images={images} />
    </article>
  );
}

function SheetPeek({
  item,
  box,
  n,
  act,
}: {
  item: ThreadItem;
  box: string;
  n: string;
  act: string;
}) {
  return (
    <article className={item.unread ? "sheet unread" : "sheet"} data-ui="page" data-key={item.id}>
      <Go
        to={["box", box, item.id]}
        className="sheet-go"
        title={`Open ${item.fromName}'s mail`}
        data={act ? { "data-act": act, "data-ui": "open" } : { "data-ui": "open" }}
      >
        <span className="who" data-ui="who">
          <Face address={item.fromAddr} name={item.fromName} size="lg" />
          <span className="who-top" data-ui="from">
            <b title={item.fromAddr}>{item.fromName}</b>
            <small>{item.fromAddr}</small>
            <When at={item.date} />
            <small className="sheet-n">{n}</small>
          </span>
        </span>
        <span className="sheet-text" data-ui="text">
          {item.text || "Open to read this mail."}
        </span>
      </Go>
    </article>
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
