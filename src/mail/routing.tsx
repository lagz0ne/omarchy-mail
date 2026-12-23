import { useData, useRun } from "@tinkered/react";

import { TrashIcon } from "@/ui/icons";

import { mailApi, mailBoard, type Route, type Target } from "./contract";
import { When } from "./inbox";
import { TargetLabel } from "./route";
import { ruleForm } from "./rules";

function RuleWhat({ route }: { route: Route }) {
  const who = route.who || "any sender";

  if (route.kind === "code") return <span>Copy codes from {who}</span>;
  if (route.kind === "signin") {
    return (
      <span>
        Open sign-in links to {route.host} from {who}
      </span>
    );
  }
  if (route.host && route.who) {
    return (
      <span>
        Links to {route.host} from {route.who}
      </span>
    );
  }
  if (route.host) return <span>Links to {route.host}</span>;
  return <span>Links in mail from {route.who}</span>;
}

function AddRule({ targets }: { targets: readonly Target[] }) {
  const set = useRun(mailApi["route.set"]);

  return (
    <form
      className="add-rule"
      aria-label="Add a rule"
      data-ui="add-rule"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = Object.fromEntries(new FormData(form));
        const rule = ruleForm.safeParse(fields);

        for (const input of form.querySelectorAll("input")) input.setCustomValidity("");
        if (!rule.success) {
          const issue = rule.error.issues[0];
          const field = form.querySelector(`input[name="${String(issue?.path[0] ?? "who")}"]`);
          if (field instanceof HTMLInputElement) {
            field.setCustomValidity(issue?.message ?? "");
            field.reportValidity();
          }
          return;
        }

        void set.runAsync({ input: rule.data }).then(() => form.reset());
      }}
    >
      <select name="kind" aria-label="What" data-ui="kind" defaultValue="link">
        <option value="link">Links open in</option>
        <option value="signin">Sign-in links open by themselves in</option>
        <option value="code">Codes are copied by themselves</option>
      </select>
      <input
        name="who"
        placeholder="from: domain or address"
        aria-label="From"
        autoComplete="off"
        data-ui="who"
      />
      <input
        name="host"
        placeholder="to site: example.com"
        aria-label="To site"
        autoComplete="off"
        data-ui="host"
      />
      <select name="target" aria-label="Browser" data-ui="target" defaultValue="system">
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.profile ? `${t.browser} · ${t.profile}` : t.browser}
          </option>
        ))}
      </select>
      <button type="submit" className="key" data-ui="add" disabled={set.isPending}>
        Add
      </button>
    </form>
  );
}

export function Routing() {
  const routes = useData(mailBoard.routes.where({}));
  const targets = useData(mailBoard.targets.where({}));
  const set = useRun(mailApi["route.set"]);
  const drop = useRun(mailApi["route.drop"]);
  const fallback = routes.find((r) => r.kind === "link" && r.who === "" && r.host === "");
  const rules = routes.filter((r) => r !== fallback);

  return (
    <>
      <section className="settings" aria-label="Links open in" data-ui="default-browser">
        <small className="label">Links open in</small>
        <p className="quiet flat" data-ui="note">
          A link with no rule opens here. Shift-click or right-click a link in a mail to pick a
          browser and profile, and to remember it for that site or that sender.
        </p>
        <div className="folder-grid" data-ui="list">
          {targets.map((t) => (
            <button
              key={t.id}
              type="button"
              className="key target"
              role="radio"
              aria-checked={(fallback?.target ?? "system") === t.id}
              title={t.email || undefined}
              data-ui="target"
              data-key={t.id}
              onClick={() => set.run({ input: { kind: "link", who: "", host: "", target: t.id } })}
            >
              <TargetLabel target={t} />
              {t.email && <small>{t.email}</small>}
            </button>
          ))}
        </div>
      </section>
      <section className="settings" aria-label="Rules" data-ui="rules">
        <small className="label">Rules · {rules.length}</small>
        <AddRule targets={targets} />
        {rules.length === 0 && (
          <p className="quiet flat" data-ui="empty">
            None yet. Add one here, or let them be learned as you go: pick a browser for a link, or
            switch on a code or sign-in link in a mail. Codes and sign-in links are only acted on
            for mail that arrived in the last 15 minutes and passed its sender's DMARC or DKIM
            check.
          </p>
        )}
        <ul className="accounts" data-ui="list">
          {rules.map((r) => (
            <li key={r.id} data-ui="rule" data-key={r.id}>
              <RuleWhat route={r} />
              <small className="label">
                {r.kind !== "code" && (
                  <>
                    <TargetLabel target={targets.find((t) => t.id === r.target)} />
                    {" · "}
                  </>
                )}
                {r.hits > 0 ? (
                  <>
                    used {r.hits}× · last <When at={r.used} />
                  </>
                ) : (
                  <>
                    since <When at={r.at} />
                  </>
                )}
              </small>
              <button
                type="button"
                className="icon-key"
                title="Forget this rule"
                aria-label="Forget this rule"
                data-ui="remove"
                onClick={() => drop.run({ input: { id: r.id } })}
              >
                <TrashIcon />
              </button>
            </li>
          ))}
        </ul>
      </section>
      <Recipes />
    </>
  );
}

function ImportRecipes() {
  const load = useRun(mailApi["recipe.import"]);

  return (
    <form
      className="add-rule"
      aria-label="Import recipes"
      data-ui="import"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const text = new FormData(form).get("text");
        if (typeof text !== "string" || text.trim() === "") return;

        void load.runAsync({ input: { text } }).then(() => form.reset());
      }}
    >
      <input name="text" placeholder="Paste recipes (JSON) to import" aria-label="Recipes JSON" />
      <button type="submit" className="key" data-ui="import-go" disabled={load.isPending}>
        Import
      </button>
      {load.data && (
        <small className="label">
          {load.data.saved} saved{load.data.skipped ? ` · ${load.data.skipped} not valid` : ""}
        </small>
      )}
    </form>
  );
}

export function Recipes() {
  const all = useData(mailBoard.recipes.where({}));
  const drop = useRun(mailApi["recipe.drop"]);
  const mine = all.filter((r) => r.source === "mine");
  const shipped = all.filter((r) => r.source === "builtin");

  return (
    <section className="settings" aria-label="Recipes" data-ui="recipes">
      <small className="label">
        Recipes · {mine.length} yours · {shipped.length} built in
      </small>
      <p className="quiet flat" data-ui="note">
        A recipe tells Mail where a sender puts its code or sign-in link, or to find nothing in its
        mail. Recipes only find: Mail copies a code or opens a link by itself only for a sender you
        switched on. Make one from a mail with the wand in its toolbar. Mail guesses for senders
        without one. Built-in recipes live in src/mail/recipes.json; send yours there as a pull
        request.
      </p>
      <ImportRecipes />
      <ul className="accounts" data-ui="list">
        {all.map((r) => (
          <li key={r.id} data-ui="recipe" data-key={r.id}>
            <span>{r.name}</span>
            <small className="label">
              {r.kind} · {r.from.join(", ")}
              {r.source === "builtin" ? " · built in" : ""}
            </small>
            {r.source === "mine" && (
              <button
                type="button"
                className="icon-key"
                title={`Remove ${r.name}`}
                aria-label={`Remove ${r.name}`}
                data-ui="remove"
                onClick={() => drop.run({ input: { id: r.id } })}
              >
                <TrashIcon />
              </button>
            )}
          </li>
        ))}
      </ul>
      {mine.length > 0 && (
        <button
          type="button"
          className="key quiet-key"
          data-ui="export"
          onClick={() =>
            void navigator.clipboard.writeText(
              JSON.stringify(
                { recipes: mine.map(({ source: _s, at: _a, ...recipe }) => recipe) },
                null,
                2,
              ),
            )
          }
        >
          Copy your recipes as JSON
        </button>
      )}
    </section>
  );
}
