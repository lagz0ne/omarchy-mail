import { useData, useRun } from "@tinkered/react";
import type { ReactNode } from "react";

import { type Swatch, themeApi, themeBoard } from "@/theme/contract";
import { dateSteps, type GroupChoice, type GroupItem, ui } from "@/ui";
import { Go } from "@/ui/go";
import { GroupIcon, PlusIcon, StackIcon, SwatchIcon, TrashIcon, TypeIcon } from "@/ui/icons";

import { type Account, mailApi, mailBoard } from "./contract";
import { signIn } from "./hope";
import { FolderSwitch, Notice, When } from "./inbox";
import { Look } from "./look";
import { Routing } from "./route";

export const tabs = ["accounts", "folders", "routing", "appearance", "privacy"] as const;

export type Tab = (typeof tabs)[number];

export const parts = ["theme", "font", "grouping", "conversations"] as const;

export type Part = (typeof parts)[number];

const tabNames: Record<Tab, string> = {
  accounts: "Accounts",
  folders: "Folders",
  routing: "Routing",
  appearance: "Appearance",
  privacy: "Privacy",
};

const partNames: Record<Part, string> = {
  theme: "Theme",
  font: "Font",
  grouping: "Grouping",
  conversations: "Conversations",
};

const partIcons: Record<Part, ReactNode> = {
  theme: <SwatchIcon />,
  font: <TypeIcon />,
  grouping: <GroupIcon />,
  conversations: <StackIcon />,
};

export function Settings({ tab, part }: { tab: Tab; part: Part }) {
  return (
    <section className="page settings-page" aria-label="Settings" data-ui="settings">
      <header className="page-head" data-ui="settings-head">
        <h1>Settings</h1>
        <nav className="tabs" role="tablist" aria-label="Settings" data-ui="tabs">
          {tabs.map((t) => (
            <Go
              key={t}
              to={["settings", t]}
              className="tab"
              data={{ "data-tab": t, "data-ui": "tab", "data-key": t }}
            >
              {tabNames[t]}
            </Go>
          ))}
        </nav>
      </header>
      <div className="tab-body" role="tabpanel" key={tab} data-ui="tab-body" data-key={tab}>
        <TabBody tab={tab} part={part} />
      </div>
      <Notice />
    </section>
  );
}

function TabBody({ tab, part }: { tab: Tab; part: Part }) {
  switch (tab) {
    case "accounts":
      return (
        <>
          <Accounts />
          <Background />
        </>
      );
    case "folders":
      return <FolderChoices />;
    case "routing":
      return <Routing />;
    case "appearance":
      return <Customize part={part} />;
    case "privacy":
      return <Trusted />;
  }
}

function Customize({ part }: { part: Part }) {
  return (
    <div className="customize" data-ui="appearance">
      <nav className="parts" aria-label="Appearance" data-ui="categories">
        {parts.map((p) => (
          <Go
            key={p}
            to={["settings", "appearance", p]}
            className="part"
            title={partNames[p]}
            data={{ "data-part": p, "data-ui": "category", "data-key": p }}
          >
            {partIcons[p]}
          </Go>
        ))}
      </nav>
      <section className="gallery" aria-label={partNames[part]} data-ui="gallery" data-key={part}>
        <PartOptions part={part} />
      </section>
      <Look />
    </div>
  );
}

function PartOptions({ part }: { part: Part }) {
  switch (part) {
    case "theme":
      return <Appearance />;
    case "font":
      return <Fonts />;
    case "grouping":
      return <GroupBy />;
    case "conversations":
      return <Stacking />;
  }
}

function Accounts() {
  const list = useData(mailBoard.accounts.where({}));
  const begin = useRun(signIn);

  return (
    <section className="settings" aria-label="Accounts" data-ui="accounts">
      <small className="label">{list.length} accounts</small>
      <ul className="accounts" data-ui="list">
        {list.map((a) => (
          <AccountRow key={a.id} account={a} />
        ))}
      </ul>
      <div className="actions" data-ui="actions">
        <button
          type="button"
          className="key"
          data-ui="add-gmail"
          onClick={() => begin.run({ input: { provider: "gmail" } })}
        >
          <PlusIcon />
          Gmail
        </button>
        <button
          type="button"
          className="key"
          data-ui="add-outlook"
          onClick={() => begin.run({ input: { provider: "microsoft" } })}
        >
          <PlusIcon />
          Outlook
        </button>
      </div>
    </section>
  );
}

const groupRows: Record<GroupItem, { name: string; note: string }> = {
  date: { name: "By date", note: "Today, Yesterday, then each day, week or month" },
  sender: { name: "By sender", note: "Each sender's mail together, latest first" },
  none: {
    name: "None",
    note: "Rows below this one are off. Drag it to the top for one plain list.",
  },
};

const stepNames = { day: "Day", week: "Week", month: "Month" } as const;

const groupHeads: Record<GroupChoice, readonly number[]> = {
  day: [0, 2, 4],
  week: [0, 3],
  month: [0],
  sender: [],
  off: [],
};

function Gallery({
  name,
  label,
  id,
  children,
}: {
  name: string;
  label: ReactNode;
  id: string;
  children: ReactNode;
}) {
  const tryLook = useRun(ui.tryLook);

  return (
    <section className="settings picker-wrap" aria-label={name} data-ui={id}>
      <small className="label">{label}</small>
      <ul
        className="picker strip column"
        role="listbox"
        aria-label={name}
        data-ui="list"
        onPointerLeave={() => tryLook.run({ input: {} })}
        onBlur={() => tryLook.run({ input: {} })}
      >
        {children}
      </ul>
    </section>
  );
}

function Tile({
  id,
  item,
  name,
  note,
  on,
  rank,
  disabled,
  face,
  onTry,
  onPick,
  children,
}: {
  id: string;
  item: string;
  name: string;
  note?: string;
  on: boolean;
  rank?: number;
  disabled?: boolean;
  face?: string;
  onTry: () => void;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <li data-ui={id} data-key={item}>
      <button
        type="button"
        role="option"
        aria-selected={on}
        data-ui="choose"
        className={on ? "pick-row on" : "pick-row"}
        data-rank={rank}
        title={note}
        disabled={disabled}
        onPointerEnter={onTry}
        onFocus={onTry}
        onClick={onPick}
      >
        {children}
        <b style={face ? { fontFamily: face } : undefined}>{name}</b>
      </button>
    </li>
  );
}

function GroupArt({ by }: { by: GroupChoice }) {
  const heads = groupHeads[by];
  const rows = [0, 1, 2, 3, 4, 5];

  return (
    <svg className="swatch art" viewBox="0 0 40 30" aria-hidden="true">
      {rows.map((r) =>
        heads.includes(r) ? (
          <rect
            key={r}
            x="4"
            y={3 + r * 4.4}
            width="12"
            height="2.2"
            rx="1.1"
            className="art-warm"
          />
        ) : (
          <g key={r}>
            {by === "sender" && r % 3 === 0 && (
              <circle cx="6" cy={4.1 + r * 4.4} r="1.8" className="art-warm" />
            )}
            <rect
              x={by === "sender" ? 10 : 4}
              y={3 + r * 4.4}
              width={by === "sender" ? 26 : 32}
              height="2.2"
              rx="1.1"
              className="art-line"
            />
          </g>
        ),
      )}
    </svg>
  );
}

function StackArt({ on }: { on: boolean }) {
  return (
    <svg className="swatch art" viewBox="0 0 40 30" aria-hidden="true">
      {on ? (
        <>
          <rect x="8" y="5" width="26" height="8" rx="2" className="art-line" />
          <rect x="6" y="8" width="26" height="8" rx="2" className="art-line" />
          <rect x="4" y="11" width="26" height="8" rx="2" className="art-card" />
          <circle cx="31" cy="15" r="3.4" className="art-warm" />
        </>
      ) : (
        [4, 12, 20].map((y) => (
          <rect key={y} x="4" y={y} width="32" height="6" rx="2" className="art-card" />
        ))
      )}
    </svg>
  );
}

function GroupBy() {
  const { order, step } = useData(ui.groupOrder);
  const held = useData(ui.groupDrag);
  const move = useRun(ui.moveGroup);
  const hold = useRun(ui.holdGroup);
  const none = order.indexOf("none");

  return (
    <section className="settings picker-wrap" aria-label="Grouping" data-ui="grouping">
      <small className="label">Drag to order. Rows above None group the list.</small>
      <ol className="picker strip column group-order" aria-label="Grouping order" data-ui="list">
        {order.map((item, at) => (
          <li
            key={item}
            data-ui="row"
            data-key={item}
            data-state={item === "none" ? "none" : at < none ? "on" : "off"}
            data-held={held === item ? "" : undefined}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", item);
              hold.run({ input: { item } });
            }}
            onDragOver={(event) => {
              event.preventDefault();

              const box = event.currentTarget.getBoundingClientRect();
              const upper = event.clientY < box.top + box.height / 2;
              const from = order.indexOf(held || item);
              const passed = from > at ? upper : from < at && !upper;

              if (passed) move.run({ input: { item: held || item, to: at } });
            }}
            onDrop={(event) => event.preventDefault()}
            onDragEnd={() => hold.run({ input: { item: "" } })}
          >
            <GroupRow item={item} at={at} on={at < none} step={step} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function GroupRow({
  item,
  at,
  on,
  step,
}: {
  item: GroupItem;
  at: number;
  on: boolean;
  step: (typeof dateSteps)[number];
}) {
  const flip = useRun(ui.flipGroup);
  const move = useRun(ui.moveGroup);
  const row = groupRows[item];
  const state = item === "none" ? "everything below is off" : on ? "on" : "off";

  return (
    <>
      <button
        type="button"
        className={on ? "pick-row on" : "pick-row"}
        aria-label={`${row.name}, ${state}. Alt and the arrow keys move it.`}
        title={row.note}
        data-ui="choose"
        onClick={() =>
          item === "none" ? move.run({ input: { item, to: 0 } }) : flip.run({ input: { item } })
        }
        onKeyDown={(event) => {
          const by = event.altKey ? { ArrowUp: -1, ArrowDown: 1 }[event.key] : undefined;
          if (by === undefined) return;

          event.preventDefault();
          move.run({ input: { item, to: at + by } });
        }}
      >
        <GroupArt by={item === "date" ? step : item === "sender" ? "sender" : "off"} />
        <b>{row.name}</b>
      </button>
      {item === "date" && <DateSteps step={step} />}
    </>
  );
}

function DateSteps({ step }: { step: (typeof dateSteps)[number] }) {
  const set = useRun(ui.setDateStep);

  return (
    <div className="steps" role="radiogroup" aria-label="Group dates by" data-ui="steps">
      {dateSteps.map((one) => (
        <button
          key={one}
          type="button"
          role="radio"
          aria-checked={one === step}
          className={one === step ? "on" : undefined}
          data-ui="step"
          data-key={one}
          draggable={false}
          onClick={() => set.run({ input: { step: one } })}
        >
          {stepNames[one]}
        </button>
      ))}
    </div>
  );
}

const stackings = [
  {
    on: true,
    key: "on",
    name: "One per conversation",
    note: "Replies fold under the newest, with a count",
  },
  { on: false, key: "off", name: "Every mail", note: "Each mail on its own row" },
] as const;

function Stacking() {
  const on = useData(ui.stacked);
  const set = useRun(ui.setStacked);
  const tryLook = useRun(ui.tryLook);

  return (
    <Gallery name="Conversations" label="Conversations" id="conversations">
      {stackings.map((o) => (
        <Tile
          key={o.key}
          id="choice"
          item={o.key}
          name={o.name}
          note={o.note}
          on={on === o.on}
          onTry={() => tryLook.run({ input: { stack: o.key } })}
          onPick={() => set.run({ input: { on: o.on } })}
        >
          <StackArt on={o.on} />
        </Tile>
      ))}
    </Gallery>
  );
}

function Fonts() {
  const list = useData(themeBoard.fonts.where({}));
  const choice = useData(themeBoard.fontChoice);
  const choose = useRun(themeApi["font.choose"]);
  const tryLook = useRun(ui.tryLook);
  const failed = choose.data?.kind === "unreachable";

  return (
    <Gallery
      name="Font"
      id="fonts"
      label={`Font${choose.isPending ? " · loading…" : ""}${failed ? " · Google Fonts unreachable" : ""}`}
    >
      {list.map((f) => (
        <Tile
          key={f.name}
          id="font"
          item={f.name}
          name={f.family}
          note={f.note}
          on={choice === f.name}
          disabled={choose.isPending}
          face={`"${f.family}", var(--font)`}
          onTry={() => tryLook.run({ input: { font: f.name } })}
          onPick={() => choose.run({ input: { name: f.name } })}
        >
          {f.name !== "system" && <link rel="stylesheet" href={`/api/font/preview/${f.name}`} />}
          <span className="aa" style={{ fontFamily: `"${f.family}", var(--font)` }}>
            Aa
          </span>
        </Tile>
      ))}
    </Gallery>
  );
}

function AccountRow({ account }: { account: Account }) {
  const remove = useRun(mailApi["account.remove"]);

  return (
    <li data-ui="account" data-key={account.id}>
      <span>
        <strong>{account.name}</strong> {account.email}
      </span>
      <small className="label">
        {account.provider === "microsoft" ? "Outlook" : "Gmail"} ·{" "}
        {account.error ? (
          `Error: ${account.error}`
        ) : account.syncedAt ? (
          <When at={account.syncedAt} />
        ) : (
          "Syncing"
        )}
      </small>
      <button
        type="button"
        className="icon-key"
        title={`Remove ${account.email}`}
        aria-label={`Remove ${account.email}`}
        data-ui="remove"
        disabled={remove.isPending}
        onClick={() => remove.run({ input: { id: account.id } })}
      >
        <TrashIcon />
      </button>
    </li>
  );
}

function Appearance() {
  const list = useData(themeBoard.themes.where({}));
  const choice = useData(themeBoard.themeChoice);
  const choose = useRun(themeApi["theme.choose"]);
  const tryLook = useRun(ui.tryLook);

  return (
    <Gallery name="Theme" label={`Theme · ${list.length} from Omarchy`} id="themes">
      <Tile
        id="theme"
        item="desktop"
        name="Follow desktop"
        note="The theme Omarchy is using now"
        on={choice === "desktop"}
        onTry={() => tryLook.run({ input: {} })}
        onPick={() => choose.run({ input: { name: "desktop" } })}
      >
        <span className="swatch desktop" />
      </Tile>
      {list.map((t) => (
        <Tile
          key={t.name}
          id="theme"
          item={t.name}
          name={t.title}
          note={`${t.title} · ${t.mode}`}
          on={choice === t.name}
          onTry={() => tryLook.run({ input: { theme: t.name } })}
          onPick={() => choose.run({ input: { name: t.name } })}
        >
          <ThemeSwatch swatch={t} />
        </Tile>
      ))}
    </Gallery>
  );
}

function ThemeSwatch({ swatch }: { swatch: Swatch }) {
  return (
    <svg className="swatch" viewBox="0 0 40 24" aria-hidden="true">
      <rect width="40" height="24" rx="5" fill={swatch.bg} />
      <rect x="6" y="7" width="16" height="3" rx="1.5" fill={swatch.fg} />
      <rect x="6" y="14" width="10" height="3" rx="1.5" fill={swatch.accent} />
      <circle cx="31" cy="12" r="3.5" fill={swatch.warm} />
    </svg>
  );
}

function FolderChoices() {
  const order = useData(ui.accountOrder);
  const list = useData(mailBoard.accounts.where({})).toSorted(
    (a, b) => (order.indexOf(a.id) >>> 0) - (order.indexOf(b.id) >>> 0),
  );
  const folders = useData(mailBoard.folders.where({}));

  return (
    <>
      <p className="quiet flat" data-ui="note">
        The sidebar shows each inbox and its spam. Turn on any other folder you want there; the
        number beside a folder is its unread mail.
      </p>
      {list.map((account) => (
        <section
          key={account.id}
          className="settings"
          aria-label={account.email}
          data-ui="account-folders"
          data-key={account.id}
        >
          <small className="label">{account.email}</small>
          <div className="folder-grid" data-ui="list">
            {folders
              .filter((f) => f.account === account.id)
              .map((folder) => (
                <FolderSwitch key={folder.id} folder={folder} />
              ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Background() {
  const prefs = useData(mailBoard.prefs.where({}));
  const set = useRun(mailApi["app.background"]);
  const on = prefs.find((p) => p.key === "background")?.value !== "off";

  return (
    <section className="settings" aria-label="Background" data-ui="background">
      <small className="label">When the window closes</small>
      <p className="quiet flat" data-ui="note">
        {on
          ? "Mail keeps syncing, notifies you of new mail, and the mail MCP stays up."
          : "Mail stops with the window: no sync, no notifications, no MCP until you open it."}
      </p>
      <div className="actions" data-ui="actions">
        <button
          type="button"
          className="key"
          role="switch"
          aria-checked={on}
          data-ui="toggle"
          disabled={set.isPending}
          onClick={() => set.run({ input: { on: !on } })}
        >
          {on ? "Keep syncing" : "Stop with the window"}
        </button>
      </div>
    </section>
  );
}

function Trusted() {
  const list = useData(mailBoard.trusted.where({}));
  const trust = useRun(mailApi["image.trust"]);

  return (
    <section className="settings" aria-label="Trusted senders" data-ui="trusted">
      <small className="label">Images load by themselves from · {list.length}</small>
      {list.length === 0 && (
        <p className="quiet flat" data-ui="empty">
          None yet. Open a mail with images and press the shield to trust its sender's domain.
        </p>
      )}
      <ul className="accounts" data-ui="list">
        {list.map((t) => (
          <li key={t.domain} data-ui="sender" data-key={t.domain}>
            <span>{t.domain}</span>
            <small className="label">
              since <When at={t.at} />
            </small>
            <button
              type="button"
              className="icon-key"
              title={`Stop trusting ${t.domain}`}
              aria-label={`Stop trusting ${t.domain}`}
              data-ui="remove"
              onClick={() => trust.run({ input: { domain: t.domain, trust: false } })}
            >
              <TrashIcon />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
