/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";

import { mailApi, mailBoard, type Route } from "@/mail/contract";

import {
  addRule,
  copyRecipes,
  editPasted,
  editRule,
  importRecipes,
  pasted,
  ruleDraft,
} from "./forms";
import { clip, column, looks, row } from "./look";
import { Field, IconKey, Key, Label, Select } from "./parts";
import { Entry, List, Note, Section } from "./section";
import { words } from "./words";

const kinds = [
  ["link", "Links open in"],
  ["signin", "Sign-in links open by themselves in"],
  ["code", "Codes are copied by themselves"],
] as const;

function Browsers({ chosen }: { chosen: string }) {
  const look = useData(looks);
  const targets = useData(mailBoard.targets.where({}));
  const set = useRun(mailApi["route.set"]);

  return (
    <Section label="Links open in">
      <Note>
        A link with no rule opens here. Shift-click or right-click a link in a mail to pick a
        browser and profile, and to remember it for that site or that sender.
      </Note>
      <div style={{ ...row, flexWrap: "wrap", columnGap: 6, rowGap: 2 }}>
        {targets.map((t) => {
          const on = chosen === t.id;
          const ring = { ...look.flat, spreadRadius: 1.5, color: look.warmLine };
          return (
            <div
              key={t.id}
              testId={`target-${t.id}`}
              role="button"
              aria-label={t.browser}
              onClick={() => set.run({ input: { kind: "link", who: "", host: "", target: t.id } })}
              style={{
                ...column,
                width: 215,
                height: 40,
                gap: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingLeft: 12,
                paddingRight: 12,
                borderRadius: look.r.md,
                backgroundColor: on ? look.up : look.raised,
                boxShadow: on ? ring : undefined,
                cursor: "pointer",
                userSelect: "none",
                hover: { backgroundColor: look.veil1 },
              }}
            >
              <text
                style={{
                  ...clip,
                  maxWidth: 190,
                  color: on ? look.fg : look.text2,
                  fontSize: 12,
                  lineHeight: 16,
                  fontWeight: 500,
                }}
              >
                {t.profile ? `${t.browser} · ${t.profile}` : t.browser}
              </text>
              {t.email ? (
                <text
                  style={{
                    ...clip,
                    maxWidth: 190,
                    color: look.text3,
                    fontSize: 10,
                    lineHeight: 14,
                  }}
                >
                  {t.email}
                </text>
              ) : null}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function AddRule() {
  const look = useData(looks);
  const draft = useData(ruleDraft);
  const edit = useRun(editRule);
  const add = useRun(addRule);
  const targets = useData(mailBoard.targets.where({}));

  return (
    <div style={{ ...column, gap: 6 }}>
      <div style={{ ...row, gap: 6 }}>
        <Select
          id="rule-kind"
          value={draft.kind}
          options={kinds}
          width={223}
          onPick={(kind) => edit.run({ input: { kind } })}
        />
        <Field
          id="rule-who"
          value={draft.who}
          hint="from: domain or address"
          onChange={(who) => edit.run({ input: { who } })}
          onSubmit={() => add.run()}
        />
        <Field
          id="rule-host"
          value={draft.host}
          hint="to site: example.com"
          onChange={(host) => edit.run({ input: { host } })}
          onSubmit={() => add.run()}
        />
        <Select
          id="rule-target"
          value={draft.target}
          options={targets.map((t) => [
            t.id,
            t.profile ? `${t.browser} · ${t.profile}` : t.browser,
          ])}
          width={130}
          onPick={(target) => edit.run({ input: { target } })}
        />
        <Key id="rule-add" off={add.isPending} onClick={() => add.run()}>
          Add
        </Key>
      </div>
      {draft.fault ? <Label color={look.warm}>{draft.fault}</Label> : null}
    </div>
  );
}

function Rules({ rules }: { rules: readonly Route[] }) {
  const say = useData(words({}));
  const targets = useData(mailBoard.targets.where({}));
  const drop = useRun(mailApi["route.drop"]);
  const names = Object.fromEntries(
    targets.map((t) => [t.id, t.profile ? `${t.browser} · ${t.profile}` : t.browser]),
  );

  return (
    <Section label={`Rules · ${rules.length}`}>
      <AddRule />
      {rules.length === 0 ? (
        <Note>
          None yet. Add one here, or let them be learned as you go: pick a browser for a link, or
          switch on a code or sign-in link in a mail. Codes and sign-in links are only acted on for
          mail that arrived in the last 15 minutes and passed its sender's DMARC or DKIM check.
        </Note>
      ) : null}
      {rules.length > 0 ? (
        <List>
          {rules.map((r) => {
            const used =
              r.hits > 0 ? `used ${r.hits}× · last ${say.when(r.used)}` : `since ${say.when(r.at)}`;
            return (
              <Entry
                key={r.id}
                id={`rule-${r.id}`}
                title={say.rule(r)}
                note={
                  r.kind === "code" ? used : `${names[r.target] ?? "Missing browser"} · ${used}`
                }
              >
                <IconKey
                  id={`forget-${r.id}`}
                  icon="Trash"
                  filled
                  onClick={() => drop.run({ input: { id: r.id } })}
                />
              </Entry>
            );
          })}
        </List>
      ) : null}
    </Section>
  );
}

function ImportRecipes() {
  const { text, note } = useData(pasted);
  const edit = useRun(editPasted);
  const load = useRun(importRecipes);

  return (
    <div style={{ ...row, gap: 6 }}>
      <Field
        id="recipe-text"
        value={text}
        hint="Paste recipes (JSON) to import"
        onChange={(next) => edit.run({ input: { text: next } })}
        onSubmit={() => load.run()}
      />
      <Key id="recipe-import" off={load.isPending} onClick={() => load.run()}>
        Import
      </Key>
      {note ? <Label>{note}</Label> : null}
    </div>
  );
}

function Recipes() {
  const all = useData(mailBoard.recipes.where({}));
  const drop = useRun(mailApi["recipe.drop"]);
  const copy = useRun(copyRecipes);
  const mine = all.filter((r) => r.source === "mine").length;

  return (
    <Section label={`Recipes · ${mine} yours · ${all.length - mine} built in`}>
      <Note>
        A recipe tells Mail where a sender puts its code or sign-in link, or to find nothing in its
        mail. Recipes only find: Mail copies a code or opens a link by itself only for a sender you
        switched on. Make one from a mail with the wand in its toolbar. Mail guesses for senders
        without one. Built-in recipes live in src/mail/recipes.json; send yours there as a pull
        request.
      </Note>
      <ImportRecipes />
      <List>
        {all.map((r) => (
          <Entry
            key={r.id}
            id={`recipe-${r.id}`}
            title={r.name}
            note={`${r.kind} · ${r.from.join(", ")}${r.source === "builtin" ? " · built in" : ""}`}
          >
            {r.source === "mine" ? (
              <IconKey
                id={`drop-${r.id}`}
                icon="Trash"
                filled
                onClick={() => drop.run({ input: { id: r.id } })}
              />
            ) : null}
          </Entry>
        ))}
      </List>
      {mine > 0 ? (
        <div style={row}>
          <Key id="recipe-export" as="quiet" onClick={() => copy.run()}>
            {copy.isSuccess ? "Copied" : "Copy your recipes as JSON"}
          </Key>
        </div>
      ) : null}
    </Section>
  );
}

export function Routing() {
  const routes = useData(mailBoard.routes.where({}));
  const fallback = routes.find((r) => r.kind === "link" && r.who === "" && r.host === "");

  return (
    <>
      <Browsers chosen={fallback?.target ?? "system"} />
      <Rules rules={routes.filter((r) => r !== fallback)} />
      <Recipes />
    </>
  );
}
