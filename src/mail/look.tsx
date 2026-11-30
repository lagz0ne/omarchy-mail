import { useData } from "@tinkered/react";

import { themeBoard } from "@/theme/contract";
import { groupings, ui } from "@/ui";
import { dates } from "@/ui/dates";

const hour = 3_600_000;

const sample = [
  {
    from: "Linh Trần",
    subject: "Re: Lịch họp tuần sau — chốt giờ nhé",
    t: "meet",
    ago: 1,
    unread: true,
  },
  {
    from: "Linh Trần",
    subject: "Lịch họp tuần sau — chốt giờ nhé",
    t: "meet",
    ago: 2,
    unread: false,
  },
  {
    from: "Studio Paper",
    subject: "Quarterly plan, final draft",
    t: "plan",
    ago: 3,
    unread: false,
  },
  { from: "GitHub", subject: "Run failed: main is red", t: "run", ago: 26, unread: true },
  { from: "Bank", subject: "Your November statement is ready", t: "bank", ago: 216, unread: false },
] as const;

export function Look() {
  const tried = useData(ui.look);
  const themes = useData(themeBoard.themes.where({}));
  const fonts = useData(themeBoard.fonts.where({}));
  const theme = themes.find((t) => t.name === tried.theme);
  const font = fonts.find((f) => f.name === tried.font);
  const css = [
    theme ? `.look{${theme.vars}}` : "",
    font ? `.look{--font:"${font.family}","Nimbus Sans",Helvetica,Arial,sans-serif}` : "",
  ].join("");

  return (
    <figure className="look" aria-label="Preview" data-ui="preview">
      {css && <style>{css}</style>}
      <div className="look-app" aria-hidden="true" key={`font:${tried.font}`} data-ui="app">
        <div className="look-rail" data-ui="rail">
          <b className="look-brand">Mail</b>
          <span className="look-box on">All inboxes</span>
          <span className="look-box">Inbox</span>
          <span className="look-box">Sent</span>
          <span className="look-box">Archive</span>
        </div>
        <LookList tried={tried} />
        <div className="look-reader" data-ui="reader">
          <b className="look-subject">Quarterly plan, final draft</b>
          <div className="look-who" data-ui="who">
            <i />
            <span>
              <b>Studio Paper</b> <small>hello@studio.paper</small>
            </span>
          </div>
          <div className="look-body" data-ui="body">
            <p>Hi both — attached is the final draft. Tiếng Việt hiển thị rõ ràng, dấu đầy đủ.</p>
            <p>The numbers moved a little since Monday: 1,284 orders, up 12%.</p>
          </div>
        </div>
      </div>
      <figcaption>{css || tried.group || tried.stack ? "Previewing" : "Now"}</figcaption>
    </figure>
  );
}

function LookList({ tried }: { tried: { readonly group: string; readonly stack: string } }) {
  const chosen = useData(ui.grouping);
  const stackChosen = useData(ui.stacked);
  const formats = useData(dates);
  const by = groupings.find((g) => g === tried.group) ?? chosen;
  const now = Date.now();
  const stackOn = tried.stack ? tried.stack === "on" : stackChosen;
  const threads = Map.groupBy(sample, (m) => m.t);
  const flat = stackOn ? [...threads.values()].flatMap((t) => t.slice(0, 1)) : sample;
  const shown = by === "sender" ? [...Map.groupBy(flat, (m) => m.from).values()].flat() : flat;
  const counts = shown.map((m) => {
    const n = stackOn ? (threads.get(m.t)?.length ?? 1) : 1;
    return n > 1 ? String(n) : "";
  });
  const heads = shown.map((m) =>
    by === "sender" ? m.from : formats.group(now - m.ago * hour, by),
  );

  return (
    <div className="look-list" data-ui="list">
      <small>All inboxes · 2 unread</small>
      <b className="look-title">Inbox</b>
      <ol className="look-card" data-ui="rows">
        {shown.map((m, i) => {
          const head = heads[i] ?? "";
          const prev = heads[i - 1] ?? "";
          return [
            head && head !== prev ? (
              <li key={`g${head}`} className="look-group" data-ui="group" data-key={head}>
                {head}
              </li>
            ) : null,
            <li
              key={m.subject}
              data-ui="row"
              data-key={m.subject}
              className={`look-row${i === 1 ? " on" : ""}${m.unread ? " unread" : ""}`}
            >
              <span>
                {m.from}
                {counts[i] && <i className="count">{counts[i]}</i>}
              </span>
              <span>{m.subject}</span>
            </li>,
          ];
        })}
      </ol>
    </div>
  );
}
