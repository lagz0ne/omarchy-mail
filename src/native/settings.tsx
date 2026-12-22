/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";

import { mailApi, mailBoard } from "@/mail/contract";
import { signIn } from "@/mail/hope";
import { ui } from "@/ui";

import { Appearance } from "./appearance";
import { column, looks, row } from "./look";
import { Icon, IconKey, Key, Page } from "./parts";
import { place, showScreen } from "./place";
import { Routing } from "./routing";
import { accounts, boxes, type BoxRow } from "./rows";
import { Entry, List, Note, Section } from "./section";
import { checkUpdate, restartMail, update } from "./update.server";
import { words } from "./words";

const tabs = [
  ["accounts", "Accounts"],
  ["folders", "Folders"],
  ["routing", "Routing"],
  ["appearance", "Appearance"],
  ["privacy", "Privacy"],
] as const;

function Accounts() {
  const say = useData(words({}));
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
        <List>
          {list.map((a) => {
            const kind = a.provider === "microsoft" ? "Outlook" : "Gmail";
            const state = a.error
              ? `Error: ${a.error}`
              : a.syncedAt
                ? say.when(a.syncedAt)
                : "Syncing";
            const key = `remove:${a.id}`;
            return (
              <Entry
                key={a.id}
                id={`account-${a.id}`}
                strong={a.name}
                title={a.email}
                note={`${kind} · ${state}`}
              >
                {armed === key ? (
                  <Key
                    id={`remove-sure-${a.id}`}
                    as="on"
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
                    filled
                    onClick={() => arm.run({ input: { key } })}
                  />
                )}
              </Entry>
            );
          })}
        </List>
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
      <Version />
      <Section label="When the window closes">
        <Note>
          {on
            ? "Mail keeps syncing, notifies you of new mail, and the mail MCP stays up."
            : "Mail stops with the window: no sync, no notifications, no MCP until you open it."}
        </Note>
        <div style={row}>
          <Key id="background" off={set.isPending} onClick={() => set.run({ input: { on: !on } })}>
            {on ? "Keep syncing" : "Stop with the window"}
          </Key>
        </div>
      </Section>
    </>
  );
}

const versionNotes = {
  idle: "Mail looks for a newer version by itself.",
  checking: "Looking for a newer version.",
  getting: "Getting the new version.",
  ready: "The new version is in place. It starts with the next restart.",
  current: "This is the newest version.",
  failed: "The last check did not finish. Mail tries again later.",
} as const;

function Version() {
  const next = useData(update);
  const check = useRun(checkUpdate);
  const restart = useRun(restartMail);
  const ready = next.state === "ready";

  return (
    <Section label={`Mail ${next.mine}`}>
      <Note>{next.on ? versionNotes[next.state] : "This copy does not update itself."}</Note>
      {next.why ? <Note>{next.why}</Note> : null}
      {next.on ? (
        <div style={row}>
          <Key
            id="update"
            off={check.isPending}
            onClick={() => (ready ? restart.run() : check.run())}
          >
            {ready ? `Restart for ${next.version}` : "Check now"}
          </Key>
        </div>
      ) : null}
    </Section>
  );
}

function FolderSwitch({ folder }: { folder: BoxRow }) {
  const look = useData(looks);
  const show = useRun(mailApi["folder.show"]);
  const { account, id, shown } = folder;
  const fixed = folder.kind === "inbox";
  const drawn = shown
    ? { ink: look.fg, icon: look.warm, weight: 500, line: look.soft }
    : { ink: look.text3, icon: look.text3, weight: 400, line: look.shut };

  return (
    <div
      testId={`show-${id}`}
      role="button"
      aria-label={folder.title}
      onClick={() =>
        fixed || show.isPending ? undefined : show.run({ input: { account, id, on: !shown } })
      }
      style={{
        ...row,
        width: 215.5,
        height: 32,
        gap: 8,
        paddingLeft: 9,
        paddingRight: 9,
        borderRadius: look.r.lg,
        borderWidth: 1,
        borderColor: drawn.line,
        backgroundColor: look.raised,
        opacity: fixed ? 0.6 : 1,
        cursor: fixed ? "default" : "pointer",
        userSelect: "none",
        hover: fixed ? undefined : { backgroundColor: look.veil1 },
      }}
    >
      <Icon name={folder.icon} color={drawn.icon} />
      <text
        style={{
          flexGrow: 1,
          flexBasis: 0,
          color: drawn.ink,
          fontSize: 13,
          lineHeight: 19.5,
          fontWeight: drawn.weight,
        }}
      >
        {folder.title}
      </text>
      <Icon name={shown ? "Eye" : "EyeOff"} size={12} color={drawn.icon} />
    </div>
  );
}

function Folders() {
  const own = useData(accounts({}));
  const folders = useData(boxes({}));

  return (
    <>
      <Note>
        The sidebar shows each inbox and its spam. Turn on any other folder you want there; the
        number beside a folder is its unread mail.
      </Note>
      {own.map((a) => (
        <Section key={a.id} label={a.email}>
          <div style={{ ...row, flexWrap: "wrap", columnGap: 6, rowGap: 2 }}>
            {folders
              .filter((f) => f.account === a.id)
              .map((f) => (
                <FolderSwitch key={f.id} folder={f} />
              ))}
          </div>
        </Section>
      ))}
    </>
  );
}

function Privacy() {
  const say = useData(words({}));
  const list = useData(mailBoard.trusted.where({}));
  const trust = useRun(mailApi["image.trust"]);

  return (
    <Section label={`Images load by themselves from · ${list.length}`}>
      {list.length === 0 ? (
        <Note>
          None yet. Open a mail with images and press the shield to trust its sender's domain.
        </Note>
      ) : null}
      <List>
        {list.map((t) => (
          <Entry
            key={t.domain}
            id={`trusted-${t.domain}`}
            title={t.domain}
            note={`since ${say.when(t.at)}`}
          >
            <IconKey
              id={`untrust-${t.domain}`}
              icon="Trash"
              filled
              onClick={() => trust.run({ input: { domain: t.domain, trust: false } })}
            />
          </Entry>
        ))}
      </List>
    </Section>
  );
}

function Tabs({ tab }: { tab: string }) {
  const look = useData(looks);
  const go = useRun(showScreen);

  return (
    <div
      style={{
        ...row,
        height: 32,
        gap: 2,
        padding: 3,
        borderRadius: look.r.lg,
        backgroundColor: look.veil1,
      }}
    >
      {tabs.map(([key, name]) => {
        const { box, text } = look.segment[tab === key ? "on" : "off"];
        return (
          <div
            key={key}
            testId={`tab-${key}`}
            role="button"
            aria-label={name}
            onClick={() => go.run({ input: { screen: "settings", tab: key } })}
            style={{
              ...row,
              height: 26,
              paddingLeft: 12,
              paddingRight: 12,
              borderRadius: look.r.md,
              cursor: "pointer",
              userSelect: "none",
              ...box,
            }}
          >
            <text style={text}>{name}</text>
          </div>
        );
      })}
    </div>
  );
}

function TabBody({ tab }: { tab: string }) {
  if (tab === "folders") return <Folders />;
  if (tab === "routing") return <Routing />;
  if (tab === "privacy") return <Privacy />;
  return <Accounts />;
}

export function SettingsPage() {
  const look = useData(looks);
  const { tab } = useData(place);
  const still = tab === "appearance";

  return (
    <Page
      id="settings-page"
      head={
        <div style={{ ...row, flexShrink: 0, height: 56, gap: 16, paddingLeft: 24 }}>
          <text style={{ color: look.fg, fontSize: 15, lineHeight: 16.5, fontWeight: 700 }}>
            Settings
          </text>
          <Tabs tab={tab} />
        </div>
      }
    >
      <div
        key={tab}
        style={{
          ...column,
          flexGrow: 1,
          minHeight: 0,
          paddingTop: 16,
          paddingBottom: still ? 34 : 0,
          paddingLeft: 24,
          paddingRight: 24,
          overflowX: "hidden",
          overflowY: still ? "hidden" : "scroll",
          scrollbarColor: look.veil2,
          scrollbarWidth: 5,
        }}
      >
        {still ? (
          <Appearance />
        ) : (
          <div
            style={{
              ...column,
              flexShrink: 0,
              width: "100%",
              maxWidth: 880,
              gap: tab === "accounts" ? 16 : 20,
              paddingBottom: 24,
            }}
          >
            <TabBody tab={tab} />
          </div>
        )}
      </div>
    </Page>
  );
}
