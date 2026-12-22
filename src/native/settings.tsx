/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";
import { type ReactNode } from "react";

import { mailApi, mailBoard, type Route } from "@/mail/contract";
import { signIn } from "@/mail/hope";
import { themeApi, themeBoard } from "@/theme/contract";
import { dateSteps, type GroupItem, ui } from "@/ui";

import { clip, column, row, useLook } from "./look";
import { AccountFace, Icon, IconKey, type IconName, Key, Label, whenOf } from "./parts";
import { place, showScreen } from "./place";
import { folderIcons, folderNames, useAccounts } from "./rail";

const tabs = [
  ["accounts", "Accounts"],
  ["folders", "Folders"],
  ["routing", "Routing"],
  ["appearance", "Appearance"],
  ["privacy", "Privacy"],
] as const;

const parts: readonly (readonly [string, string, IconName])[] = [
  ["theme", "Theme", "Swatch"],
  ["font", "Font", "Type"],
  ["grouping", "Grouping", "Group"],
  ["conversations", "Conversations", "Stack"],
];

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ ...column, flexShrink: 0, width: "100%", gap: 8 }}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function Note({ children }: { children: string }) {
  const look = useLook();
  return (
    <text style={{ color: look.text2, fontSize: 13, lineHeight: 20, maxWidth: 640 }}>
      {children}
    </text>
  );
}

function Entry({
  id,
  lead,
  title,
  note,
  children,
}: {
  id: string;
  lead?: ReactNode;
  title: string;
  note: string;
  children?: ReactNode;
}) {
  const look = useLook();
  return (
    <div
      testId={id}
      style={{
        ...row,
        flexShrink: 0,
        width: "100%",
        minHeight: 40,
        gap: 10,
        paddingLeft: 12,
        paddingRight: 8,
        borderRadius: look.r.lg,
        backgroundColor: look.veil1,
      }}
    >
      {lead}
      <text style={{ ...clip, flexGrow: 1, flexBasis: 0, color: look.fg, fontSize: 13 }}>
        {title}
      </text>
      <Label style={clip}>{note}</Label>
      {children}
    </div>
  );
}

function Accounts() {
  const list = useData(mailBoard.accounts.where({}));
  const begin = useRun(signIn);
  const arm = useRun(ui.arm);
  const armed = useData(ui.armed);
  const remove = useRun(mailApi["account.remove"]);
  const prefs = useData(mailBoard.prefs.where({}));
  const set = useRun(mailApi["app.background"]);
  const on = prefs.find((p) => p.key === "background")?.value !== "off";

  return (
    <>
      <Section label={`${list.length} accounts`}>
        {list.map((a) => {
          const kind = a.provider === "microsoft" ? "Outlook" : "Gmail";
          const state = a.error ? `Error: ${a.error}` : a.syncedAt ? whenOf(a.syncedAt) : "Syncing";
          const key = `remove:${a.id}`;
          return (
            <Entry
              key={a.id}
              id={`account-${a.id}`}
              lead={<AccountFace account={a} size={16} />}
              title={`${a.name} · ${a.email}`}
              note={`${kind} · ${state}`}
            >
              {armed === key ? (
                <Key
                  id={`remove-sure-${a.id}`}
                  on
                  off={remove.isPending}
                  onClick={() => {
                    arm.run({ input: { key: "" } });
                    remove.run({ input: { id: a.id } });
                  }}
                >
                  Remove this account?
                </Key>
              ) : (
                <IconKey
                  id={`remove-${a.id}`}
                  icon="Trash"
                  onClick={() => arm.run({ input: { key } })}
                />
              )}
            </Entry>
          );
        })}
        <div style={{ ...row, gap: 6 }}>
          <Key
            id="add-gmail"
            icon="Plus"
            onClick={() => begin.run({ input: { provider: "gmail" } })}
          >
            Gmail
          </Key>
          <Key
            id="add-outlook"
            icon="Plus"
            onClick={() => begin.run({ input: { provider: "microsoft" } })}
          >
            Outlook
          </Key>
        </div>
      </Section>
      <Section label="When the window closes">
        <Note>
          {on
            ? "Mail keeps syncing, notifies you of new mail, and the mail MCP stays up."
            : "Mail stops with the window: no sync, no notifications, no MCP until you open it."}
        </Note>
        <div style={row}>
          <Key
            id="background"
            on={on}
            off={set.isPending}
            onClick={() => set.run({ input: { on: !on } })}
          >
            {on ? "Keep syncing" : "Stop with the window"}
          </Key>
        </div>
      </Section>
    </>
  );
}

function Folders() {
  const accounts = useAccounts();
  const folders = useData(mailBoard.folders.where({}));
  const show = useRun(mailApi["folder.show"]);
  return (
    <>
      <Note>
        The sidebar shows each inbox and its spam. Turn on any other folder you want there; the
        number beside a folder is its unread mail.
      </Note>
      {accounts.map((a) => (
        <Section key={a.id} label={a.email}>
          <div style={{ ...row, flexWrap: "wrap", gap: 6 }}>
            {folders
              .filter((f) => f.account === a.id)
              .map((f) => (
                <Key
                  key={f.id}
                  id={`show-${f.id}`}
                  icon={folderIcons[f.kind]}
                  on={f.shown}
                  off={f.kind === "inbox" || show.isPending}
                  onClick={() =>
                    show.run({ input: { account: f.account, id: f.id, on: !f.shown } })
                  }
                >
                  {folderNames[f.kind] || f.name}
                </Key>
              ))}
          </div>
        </Section>
      ))}
    </>
  );
}

const ruleOf = (r: Route) => {
  const who = r.who || "anyone";
  if (r.kind === "code") return `Copy codes from ${who}`;
  if (r.kind === "signin") return `Open sign-in links from ${who}`;
  return r.host ? `Links to ${r.host}` : `Links from ${who}`;
};

function Routing() {
  const routes = useData(mailBoard.routes.where({}));
  const targets = useData(mailBoard.targets.where({}));
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const fallback = routes.find((r) => r.kind === "link" && r.who === "" && r.host === "");
  const rules = routes.filter((r) => r !== fallback);
  const nameOf = (id: string) => {
    const t = targets.find((one) => one.id === id);
    if (!t) return "Missing browser";
    return t.profile ? `${t.browser} · ${t.profile}` : t.browser;
  };

  return (
    <>
      <Section label="Links open in">
        <Note>
          A link with no rule opens here. Shift-click or right-click a link in a mail to pick a
          browser and profile, and to remember it for that site or that sender.
        </Note>
        <div style={{ ...row, flexWrap: "wrap", gap: 6 }}>
          {targets.map((t) => (
            <Key
              key={t.id}
              id={`target-${t.id}`}
              on={(fallback?.target ?? "system") === t.id}
              onClick={() => set.run({ input: { kind: "link", who: "", host: "", target: t.id } })}
            >
              {nameOf(t.id)}
            </Key>
          ))}
        </div>
      </Section>
      <Section label={`Rules · ${rules.length}`}>
        {rules.length === 0 ? (
          <Note>None yet. Pick a browser for a link in a mail and Mail remembers it.</Note>
        ) : null}
        {rules.map((r) => {
          const used = r.hits > 0 ? `used ${r.hits}×` : `since ${whenOf(r.at)}`;
          return (
            <Entry
              key={r.id}
              id={`rule-${r.id}`}
              title={ruleOf(r)}
              note={r.kind === "code" ? used : `${nameOf(r.target)} · ${used}`}
            >
              <IconKey
                id={`forget-${r.id}`}
                icon="Trash"
                onClick={() => drop.run({ input: { id: r.id } })}
              />
            </Entry>
          );
        })}
      </Section>
    </>
  );
}

function Choice({
  id,
  name,
  note,
  on,
  lead,
  onClick,
}: {
  id: string;
  name: string;
  note?: string;
  on: boolean;
  lead?: ReactNode;
  onClick: () => void;
}) {
  const look = useLook();
  return (
    <div
      testId={id}
      onClick={onClick}
      style={{
        ...row,
        flexShrink: 0,
        minHeight: 42,
        gap: 12,
        paddingLeft: 12,
        paddingRight: 12,
        borderRadius: look.r.lg,
        cursor: "pointer",
        userSelect: "none",
        backgroundColor: on ? look.veil2 : look.shut,
        hover: { backgroundColor: on ? look.veil2 : look.veil1 },
      }}
    >
      {lead}
      <text style={{ color: look.fg, fontSize: 13, lineHeight: 20, fontWeight: on ? 700 : 400 }}>
        {name}
      </text>
      <text style={{ ...clip, flexGrow: 1, flexBasis: 0, color: look.text3, fontSize: 12 }}>
        {note ?? ""}
      </text>
      {on ? (
        <div style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: look.warm }} />
      ) : null}
    </div>
  );
}

function Swatch({
  bg,
  fg,
  accent,
  warm,
}: {
  bg: string;
  fg: string;
  accent: string;
  warm: string;
}) {
  const look = useLook();
  const bar = (width: number, color: string) => (
    <div style={{ width, height: 3, borderRadius: 2, backgroundColor: color }} />
  );
  return (
    <div
      style={{
        ...row,
        width: 40,
        height: 24,
        flexShrink: 0,
        gap: 5,
        paddingLeft: 6,
        borderRadius: 5,
        backgroundColor: bg,
        boxShadow: look.ring(look.hair),
      }}
    >
      <div style={{ ...column, width: 18, gap: 4 }}>
        {bar(16, fg)}
        {bar(10, accent)}
      </div>
      <div style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: warm }} />
    </div>
  );
}

function Themes() {
  const look = useLook();
  const list = useData(themeBoard.themes.where({}));
  const choice = useData(themeBoard.themeChoice);
  const choose = useRun(themeApi["theme.choose"]);
  const pick = (name: string) => choose.run({ input: { name } });

  return (
    <Section label={`Theme · ${list.length} from Omarchy`}>
      <Choice
        id="theme-desktop"
        name="Follow desktop"
        note="The theme Omarchy is using now"
        on={choice === "desktop"}
        lead={<Swatch bg={look.bg} fg={look.fg} accent={look.accent} warm={look.warm} />}
        onClick={() => pick("desktop")}
      />
      {list.map((t) => (
        <Choice
          key={t.name}
          id={`theme-${t.name}`}
          name={t.title}
          note={t.mode}
          on={choice === t.name}
          lead={<Swatch bg={t.bg} fg={t.fg} accent={t.accent} warm={t.warm} />}
          onClick={() => pick(t.name)}
        />
      ))}
    </Section>
  );
}

function Fonts() {
  const list = useData(themeBoard.fonts.where({}));
  const choice = useData(themeBoard.fontChoice);
  const choose = useRun(themeApi["font.choose"]);
  return (
    <Section label={choose.isPending ? "Font · loading…" : "Font"}>
      {list.map((f) => (
        <Choice
          key={f.name}
          id={`font-${f.name}`}
          name={f.family}
          note={f.note}
          on={choice === f.name}
          onClick={() => choose.run({ input: { name: f.name } })}
        />
      ))}
    </Section>
  );
}

const groupNames: Record<GroupItem, readonly [string, string]> = {
  date: ["By date", "Today, Yesterday, then each day, week or month"],
  sender: ["By sender", "Each sender's mail together, latest first"],
  none: ["None", "Rows below this one are off"],
};

function Grouping() {
  const { order, step } = useData(ui.groupOrder);
  const move = useRun(ui.moveGroup);
  const flip = useRun(ui.flipGroup);
  const set = useRun(ui.setDateStep);
  const none = order.indexOf("none");

  return (
    <Section label="Rows above None group the list">
      {order.map((item, at) => (
        <div key={item} style={{ ...row, gap: 4 }}>
          <div style={{ flexGrow: 1, flexBasis: 0, minWidth: 0 }}>
            <Choice
              id={`group-${item}`}
              name={groupNames[item][0]}
              note={groupNames[item][1]}
              on={at < none}
              onClick={() =>
                item === "none"
                  ? move.run({ input: { item, to: 0 } })
                  : flip.run({ input: { item } })
              }
            />
          </div>
          {item === "date"
            ? dateSteps.map((one) => (
                <Key
                  key={one}
                  id={`step-${one}`}
                  on={one === step}
                  onClick={() => set.run({ input: { step: one } })}
                >
                  {{ day: "Day", week: "Week", month: "Month" }[one]}
                </Key>
              ))
            : null}
          <Key
            id={`up-${item}`}
            off={at === 0}
            onClick={() => move.run({ input: { item, to: at - 1 } })}
          >
            Up
          </Key>
        </div>
      ))}
    </Section>
  );
}

function Stacking() {
  const on = useData(ui.stacked);
  const set = useRun(ui.setStacked);
  return (
    <Section label="Conversations">
      <Choice
        id="stack-on"
        name="One per conversation"
        note="Replies fold under the newest, with a count"
        on={on}
        onClick={() => set.run({ input: { on: true } })}
      />
      <Choice
        id="stack-off"
        name="Every mail"
        note="Each mail on its own row"
        on={!on}
        onClick={() => set.run({ input: { on: false } })}
      />
    </Section>
  );
}

function Appearance({ part }: { part: string }) {
  const look = useLook();
  const go = useRun(showScreen);
  return (
    <>
      <div style={{ ...row, flexShrink: 0, gap: 6 }}>
        {parts.map(([key, name, icon]) => (
          <Key
            key={key}
            id={`part-${key}`}
            icon={icon}
            on={part === key}
            onClick={() => go.run({ input: { screen: "settings", tab: "appearance", part: key } })}
          >
            {name}
          </Key>
        ))}
      </div>
      <div style={{ height: 1, flexShrink: 0, backgroundColor: look.soft }} />
      {part === "font" ? <Fonts /> : null}
      {part === "grouping" ? <Grouping /> : null}
      {part === "conversations" ? <Stacking /> : null}
      {part === "theme" ? <Themes /> : null}
    </>
  );
}

function Privacy() {
  const list = useData(mailBoard.trusted.where({}));
  const trust = useRun(mailApi["image.trust"]);
  return (
    <Section label={`Images load by themselves from · ${list.length}`}>
      {list.length === 0 ? (
        <Note>None yet. Open a mail with images to trust its sender's domain.</Note>
      ) : null}
      {list.map((t) => (
        <Entry
          key={t.domain}
          id={`trusted-${t.domain}`}
          lead={<Icon name="Shield" />}
          title={t.domain}
          note={`since ${whenOf(t.at)}`}
        >
          <IconKey
            id={`untrust-${t.domain}`}
            icon="Trash"
            onClick={() => trust.run({ input: { domain: t.domain, trust: false } })}
          />
        </Entry>
      ))}
    </Section>
  );
}

export function SettingsPage() {
  const look = useLook();
  const go = useRun(showScreen);
  const { tab, part } = useData(place);
  return (
    <div
      testId="settings-page"
      style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0, height: "100%", gap: 8 }}
    >
      <div style={{ ...row, flexShrink: 0, gap: 20, paddingTop: 20, paddingLeft: 4 }}>
        <text style={{ color: look.fg, fontSize: 22, lineHeight: 28, fontWeight: 700 }}>
          Settings
        </text>
        <div style={{ ...row, gap: 4 }}>
          {tabs.map(([key, name]) => (
            <Key
              key={key}
              id={`tab-${key}`}
              on={tab === key}
              onClick={() => go.run({ input: { screen: "settings", tab: key } })}
            >
              {name}
            </Key>
          ))}
        </div>
      </div>
      <div
        key={`${tab}/${part}`}
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          alignItems: "center",
          paddingTop: 20,
          paddingBottom: 20,
          borderRadius: look.r.xl,
          backgroundColor: look.surface,
          boxShadow: look.card,
          overflowX: "hidden",
          overflowY: "scroll",
          scrollbarColor: look.veil2,
          scrollbarWidth: 5,
        }}
      >
        <div
          style={{
            ...column,
            flexShrink: 0,
            width: "100%",
            maxWidth: 820,
            gap: 20,
            paddingLeft: 20,
            paddingRight: 20,
          }}
        >
          {tab === "accounts" ? <Accounts /> : null}
          {tab === "folders" ? <Folders /> : null}
          {tab === "routing" ? <Routing /> : null}
          {tab === "appearance" ? <Appearance part={part} /> : null}
          {tab === "privacy" ? <Privacy /> : null}
        </div>
      </div>
    </div>
  );
}
