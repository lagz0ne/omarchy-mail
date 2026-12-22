/** @jsxImportSource @gpuix/react */
import { useData, useRun } from "@tinkered/react";
import type { ReactNode } from "react";

import { mailApi, mailBoard, type Opened } from "@/mail/contract";
import { closeRecipe, picking, recipeDraft, stopPicking } from "@/mail/teach";

import { clip, column, looks, row } from "./look";
import { Field, Icon, type IconName, Key, Label, Select, TextLink } from "./parts";
import { editRecipe, recipeFields, saveRecipe } from "./teach";
import { words } from "./words";

function Strip({ id, children }: { id: string; children: ReactNode }) {
  const look = useData(looks);
  return (
    <div
      testId={id}
      style={{
        ...row,
        flexShrink: 0,
        flexWrap: "wrap",
        columnGap: 16,
        rowGap: 6,
        paddingTop: 6,
        paddingBottom: 8,
        paddingLeft: 16,
        paddingRight: 16,
        borderBottomWidth: 1,
        borderColor: look.soft,
      }}
    >
      {children}
    </div>
  );
}

function Chip({
  id,
  icon,
  done,
  children,
  onClick,
}: {
  id: string;
  icon: IconName;
  done?: string;
  children: string;
  onClick: () => void;
}) {
  const look = useData(looks);
  return (
    <div
      testId={id}
      role="button"
      aria-label={children}
      onClick={onClick}
      style={{
        ...row,
        height: 24,
        gap: 6,
        paddingLeft: 8,
        paddingRight: 8,
        borderRadius: look.r.sm,
        backgroundColor: look.raised,
        boxShadow: look.hairline,
        cursor: "pointer",
        userSelect: "none",
        hover: { backgroundColor: look.raisedMore },
      }}
    >
      <text style={{ color: look.fg, fontSize: 12, lineHeight: 18, fontWeight: 600 }}>
        {children}
      </text>
      <Icon name={icon} color={look.fg} />
      {done ? <Label color={look.warm}>{done}</Label> : null}
    </div>
  );
}

type Finds = Opened["finds"];

function CodeFind({ finds }: { finds: Finds }) {
  const routes = useData(mailBoard.routes.where({}));
  const copy = useRun(mailApi["code.copy"]);
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const { code, who, codeBy } = finds;
  const rule = routes.find((r) => r.kind === "code" && r.who === who);
  if (!code) return null;

  return (
    <div style={{ ...row, gap: 8 }}>
      <Label>{codeBy || "Guess"}</Label>
      <Chip
        id="copy-code"
        icon="Copy"
        done={copy.isSuccess ? "Copied" : ""}
        onClick={() => copy.run({ input: { code } })}
      >
        {code}
      </Chip>
      <TextLink
        id="code-auto"
        on={rule !== undefined}
        onClick={() =>
          rule
            ? drop.run({ input: { id: rule.id } })
            : set.run({ input: { kind: "code", who, host: "", target: "" } })
        }
      >
        {rule ? `Copies codes from ${who} by itself` : `Always copy codes from ${who}`}
      </TextLink>
    </div>
  );
}

function SigninFind({ id, finds }: { id: string; finds: Finds }) {
  const routes = useData(mailBoard.routes.where({}));
  const targets = useData(mailBoard.targets.where({}));
  const open = useRun(mailApi["link.open"]);
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const { link, linkBy, who } = finds;
  if (!link) return null;

  const { url, host } = link;
  const rule = routes.find((r) => r.kind === "signin" && r.who === who && r.host === host);
  return (
    <div style={{ ...row, gap: 8 }}>
      <Label>{linkBy || "Guess"}</Label>
      <Chip
        id="sign-in"
        icon="Out"
        onClick={() => open.run({ input: { url, id, remember: "none" } })}
      >
        {host}
      </Chip>
      <Label>Open by itself in</Label>
      <Select
        id="signin-auto"
        value={rule?.target ?? ""}
        width={150}
        options={[
          ["", "Off"],
          ...targets.map(
            (t) => [t.id, t.profile ? `${t.browser} · ${t.profile}` : t.browser] as const,
          ),
        ]}
        onPick={(target) => {
          if (target) set.run({ input: { kind: "signin", who, host, target } });
          else if (rule) drop.run({ input: { id: rule.id } });
        }}
      />
    </div>
  );
}

export function Finds({ message }: { message: Opened }) {
  const look = useData(looks);
  const on = useData(picking) === message.id;
  const stop = useRun(stopPicking);
  const { finds, id } = message;
  if (on) {
    return (
      <Strip id="picking">
        <Icon name="Wand" color={look.warm} />
        <text style={{ color: look.text2, fontSize: 12, lineHeight: 18 }}>
          Click the sign-in link or the code in this mail. Mail drafts a recipe from it.
        </text>
        <TextLink id="pick-stop" onClick={() => stop.run()}>
          Stop
        </TextLink>
      </Strip>
    );
  }
  if (!finds.code && !finds.link) return null;

  return (
    <Strip id="finds">
      <CodeFind finds={finds} />
      <SigninFind id={id} finds={finds} />
    </Strip>
  );
}

const kinds = [
  ["code", "A one-time code"],
  ["link", "A sign-in link"],
  ["none", "Nothing: silence this sender"],
] as const;

const always = [
  ["from", "From", "domain or address"],
  ["subject", "Subject has", "any subject"],
] as const;

const extra: Record<
  string,
  readonly (readonly ["after" | "pattern" | "host" | "text", string, string])[]
> = {
  code: [
    ["after", "After", "the label before it"],
    ["pattern", "Shape", "\\d{6}"],
  ],
  link: [
    ["host", "To sites", "any site"],
    ["text", "Button has", "any text"],
  ],
  none: [],
};

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ ...row, gap: 8 }}>
      <Label style={{ width: 72, flexShrink: 0, fontWeight: 400 }}>{label}</Label>
      {children}
    </div>
  );
}

function RecipeForm() {
  const look = useData(looks);
  const fields = useData(recipeFields({}));
  const edit = useRun(editRecipe);
  const save = useRun(saveRecipe);
  const close = useRun(closeRecipe);
  if (!fields) return null;

  const lines = [
    ["name", "Name", ""],
    ["id", "Id", ""],
    ...always,
    ...(extra[fields.kind] ?? []),
  ] as const;
  return (
    <div
      style={{
        ...column,
        flexShrink: 0,
        gap: 6,
        padding: 16,
        borderBottomWidth: 1,
        borderColor: look.soft,
      }}
    >
      <div style={{ ...row, gap: 6, paddingBottom: 4 }}>
        <Icon name="Wand" color={look.fg} />
        <text style={{ color: look.fg, fontSize: 13, lineHeight: 19.5, fontWeight: 700 }}>
          Recipe
        </text>
        <Label style={clip}>{`for mail from ${fields.from}`}</Label>
      </div>
      <Line label="Finds">
        <Select
          id="recipe-kind"
          value={fields.kind}
          options={kinds}
          width={240}
          onPick={(value) => edit.run({ input: { name: "kind", value } })}
        />
      </Line>
      {lines.map(([name, label, hint]) => (
        <Line key={name} label={label}>
          <Field
            id={`recipe-${name}`}
            value={fields[name]}
            hint={hint}
            onChange={(value) => edit.run({ input: { name, value } })}
            onSubmit={() => save.run()}
          />
        </Line>
      ))}
      <div style={{ ...row, gap: 6, paddingTop: 4 }}>
        <Key id="recipe-save" off={save.isPending} onClick={() => save.run()}>
          Save recipe
        </Key>
        <Key id="recipe-cancel" as="quiet" onClick={() => close.run()}>
          Cancel
        </Key>
      </div>
    </div>
  );
}

const whats = { code: "a code", link: "a link", none: "a match" } as const;

function Tried() {
  const look = useData(looks);
  const say = useData(words({}));
  const { tried, recipe } = useData(recipeDraft);
  if (!recipe) return null;

  return (
    <div style={{ ...column, flexGrow: 1, minHeight: 0, gap: 6, padding: 16, overflowY: "scroll" }}>
      <Label>
        {tried
          ? `Finds ${whats[recipe.kind]} in ${tried.matched} of the ${tried.total} newest kept mails it applies to`
          : "Trying it on your mail…"}
      </Label>
      {tried?.rows.map((r) => (
        <div
          key={r.id}
          style={{
            ...column,
            flexShrink: 0,
            paddingTop: 6,
            paddingBottom: 6,
            borderBottomWidth: 1,
            borderColor: look.soft,
          }}
        >
          <div style={{ ...row, gap: 8 }}>
            <text
              style={{
                ...clip,
                flexGrow: 1,
                flexBasis: 0,
                color: look.text2,
                fontSize: 12,
                lineHeight: 18,
              }}
            >
              {r.subject || "(no subject)"}
            </text>
            <Label style={{ fontWeight: 400 }}>{say.when(r.date)}</Label>
          </div>
          <text
            style={{
              ...clip,
              color: r.value ? look.fg : look.text3,
              fontSize: 12,
              lineHeight: 18,
              fontWeight: r.value ? 700 : 400,
            }}
          >
            {r.value || "no match"}
          </text>
        </div>
      ))}
    </div>
  );
}

export function RecipeEditor() {
  const look = useData(looks);
  const open = useData(recipeDraft, (d) => d.recipe !== null);
  if (!open) return null;
  return (
    <anchored fill="window" occlude={false} style={{ backgroundColor: "transparent" }}>
      <div
        testId="recipe-editor"
        style={{
          ...column,
          position: "absolute",
          top: 64,
          right: 24,
          bottom: 24,
          width: 440,
          overflow: "hidden",
          borderRadius: look.r.xl,
          backgroundColor: look.raised,
          boxShadow: look.float,
        }}
      >
        <RecipeForm />
        <Tried />
      </div>
    </anchored>
  );
}
