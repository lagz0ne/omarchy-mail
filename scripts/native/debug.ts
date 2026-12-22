import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { TreeNode } from "@gpuix/react/automation";

import { type Driven, start } from "./drive";

const note = join(process.env.XDG_RUNTIME_DIR ?? "/tmp", "mail-debug.json");

const help = `bun scripts/native/debug.ts serve [path]   run the app on a hidden display and keep it
  state [cell]        what the app holds: place, shown, draft, armed, commits...
  spans [n]           the last operations, with time and outcome
  lines [n]           the last log and error lines
  tree                every element with a test id, and where it is
  text                the text painted now
  click <id|text>     press an element
  hover <id|text>
  key <keys>          like j, enter, ctrl-k
  fill <id> <text>
  shot <file.png>
  stop`;

const find = async (driven: Driven, name: string) => {
  const byId = driven.app.getByTestId(name);
  return (await byId.count()) > 0 ? byId : driven.app.getByText(name);
};

const listed = async (driven: Driven) => {
  const { tree } = await driven.app.call("getTree", {});
  const out: string[] = [];
  const walk = (list: readonly TreeNode[], depth: number) => {
    for (const node of list) {
      const { x, y, width, height } = node.bounds ?? { x: 0, y: 0, width: 0, height: 0 };
      const at = [x, y, width, height].map(Math.round).join(" ");
      if (node.testId) out.push(`${"  ".repeat(depth)}${node.testId}  ${at}`);
      walk(node.children ?? [], node.testId ? depth + 1 : depth);
    }
  };
  walk(tree ? [tree] : [], 0);

  return out.join("\n");
};

const verbs: Record<string, (driven: Driven, words: string[]) => Promise<unknown>> = {
  state: async ({ cells }, [name]) => (name ? cells[name] : cells),
  spans: async ({ spans }, [n]) =>
    spans
      .slice(-Number(n ?? 30))
      .map((s) =>
        `${s.ms}ms ${s.status} ${s.name} ${s.exit ?? ""} ${s.error ? JSON.stringify(s.error) : ""}`.trim(),
      )
      .join("\n"),
  lines: async ({ lines }, [n]) => lines.slice(-Number(n ?? 30)).join("\n"),
  tree: listed,
  text: async ({ app }) => (await app.call("getPaintedText", {})).text,
  click: async (driven, words) => (await find(driven, words.join(" "))).click(),
  hover: async (driven, words) => (await find(driven, words.join(" "))).hover(),
  key: async ({ app }, words) => app.call("keystrokes", { keys: words.join(" ") }),
  fill: async (driven, [id = "", ...words]) => driven.app.getByTestId(id).fill(words.join(" ")),
  shot: async (driven, [file = ""]) => driven.shot(file).then(() => file),
};

const serve = async (path: string) => {
  const driven = await start(path);
  const key = crypto.randomUUID();
  const done = Promise.withResolvers<void>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      if (request.headers.get("x-key") !== key || request.headers.has("origin")) {
        return new Response("no", { status: 403 });
      }
      const words = (await request.text()).split("\u0000");
      const [verb = "", ...rest] = words;
      if (verb === "stop") {
        done.resolve();
        return new Response("stopped");
      }

      const answer = await verbs[verb]?.(driven, rest).catch((error: unknown) => String(error));
      return new Response(typeof answer === "string" ? answer : JSON.stringify(answer, null, 1));
    },
  });
  writeFileSync(note, JSON.stringify({ port: server.port, key }), { mode: 0o600 });
  chmodSync(note, 0o600);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => done.resolve());
  console.log("ready");

  await done.promise;
  rmSync(note, { force: true });
  await driven.stop();
  process.exit(0);
};

const [verb = "", ...rest] = process.argv.slice(2);

if (verb === "serve") {
  await serve(rest[0] ?? "/box/all");
} else if (verb === "stop" || verbs[verb]) {
  const { port, key } = JSON.parse(readFileSync(note, "utf8"));
  const answer = await fetch(`http://127.0.0.1:${port}`, {
    method: "POST",
    headers: { "x-key": key },
    body: [verb, ...rest].join("\u0000"),
  });
  console.log(await answer.text());
} else {
  console.log(help);
}
