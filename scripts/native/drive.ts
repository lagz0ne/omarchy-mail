import { tmpdir } from "node:os";

import { type App, connectStdio } from "@gpuix/react/automation";
import { z } from "zod/mini";

const packet = z.object({ kind: z.string(), body: z.unknown() });

const cellBody = z.object({ name: z.string(), value: z.unknown() });

const spanBody = z.object({
  id: z.number(),
  parent: z.optional(z.number()),
  name: z.string(),
  type: z.string(),
  at: z.number(),
  ms: z.number(),
  status: z.optional(z.string()),
  exit: z.optional(z.string()),
  error: z.optional(z.unknown()),
});

type Span = z.infer<typeof spanBody>;

/** Draw times since the last ask, in milliseconds; none when nothing was drawn. */
const framesBody = z.object({
  frames: z.number(),
  p90Ms: z.nullish(z.number()),
  maxMs: z.nullish(z.number()),
});

type Frames = z.infer<typeof framesBody>;

const stage = new URL("./stage/run", import.meta.url).pathname;

const home = Bun.fileURLToPath(new URL("../..", import.meta.url));

export const openHub = (port = 0) => {
  const token = crypto.randomUUID();
  const cells: Record<string, unknown> = {};
  const spans: Span[] = [];
  const lines: string[] = [];
  const hears = new Set<(chunk: string) => void>();
  const link: { write: ((text: string) => void) | null } = { write: null };
  const met = Promise.withResolvers<void>();
  const counts: ((frames: Frames) => void)[] = [];
  const keep = (text: string) => {
    lines.push(text);
    if (lines.length > 2000) lines.shift();
  };

  const takes: Record<string, (body: unknown) => void> = {
    cell: (body) => {
      const { name, value } = cellBody.parse(body);
      cells[name] = value;
    },
    span: (body) => {
      spans.push(spanBody.parse(body));
      if (spans.length > 5000) spans.shift();
    },
    ui: (body) => {
      for (const hear of hears) hear(z.string().parse(body));
    },
    log: (body) => keep(JSON.stringify(body)),
    frames: (body) => counts.shift()?.(framesBody.parse(body)),
    hello: () => met.resolve(),
  };

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch: (request, server) => {
      const url = new URL(request.url);
      const known = url.searchParams.get("token") === token && !request.headers.has("origin");
      if (known && url.pathname === "/app" && server.upgrade(request)) return undefined;
      return new Response("no", { status: 403 });
    },
    websocket: {
      open: (socket) => {
        link.write = (text) => void socket.send(text);
      },
      message: (_, raw) => {
        const { kind, body } = packet.parse(JSON.parse(String(raw)));
        takes[kind]?.(body);
      },
      close: () => {
        link.write = null;
      },
    },
  });

  return {
    address: `ws://127.0.0.1:${server.port}/app?token=${token}`,
    cells,
    spans,
    lines,
    keep,
    met: met.promise,
    frames: () =>
      new Promise<Frames>((done) => {
        counts.push(done);
        link.write?.("frames");
      }),
    connect: () =>
      connectStdio({
        write: (text) => link.write?.(text),
        feed: (hear) => void hears.add(hear),
      }),
    stop: () => server.stop(true),
  };
};

export type Driven = Awaited<ReturnType<typeof start>>;

export const start = async (path: string, env: Record<string, string> = {}) => {
  const hub = openHub();
  const built = process.env.MAIL_NATIVE_BIN;
  const plain = [...(built ? [built] : [process.execPath, "cmds/native.ts"]), path];
  const staged = [stage, "sh", "-c", 'echo "stage $WAYLAND_DISPLAY"; exec "$@"', "sh", ...plain];
  const child = Bun.spawn(process.platform === "linux" ? staged : plain, {
    cwd: built ? tmpdir() : home,
    env: {
      ...process.env,
      MAIL_URL: "http://127.0.0.1:6399",
      MAIL_SCALE: "1",
      MAIL_UPDATES: "off",
      ...env,
      MAIL_INSPECT: hub.address,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const seat = { display: "" };
  const read = async (from: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    for await (const bytes of from) {
      const text = decoder.decode(bytes, { stream: true });
      for (const line of text.split("\n").filter(Boolean)) {
        seat.display ||= /^stage (\S+)$/.exec(line)?.[1] ?? "";
        hub.keep(line);
      }
    }
  };
  void read(child.stdout);
  void read(child.stderr);

  const stop = async () => {
    child.kill();
    await child.exited;
    await hub.stop();
  };
  const late = Bun.sleep(Number(process.env.MAIL_DRIVE_MS ?? 12_000)).then(() => {
    throw new Error(`The app never dialed in:\n${hub.lines.slice(-12).join("\n")}`);
  });
  await Promise.race([hub.met, late]).catch(async (error: unknown) => {
    await stop();
    throw error;
  });
  late.catch(() => undefined);

  const app: App = await hub.connect();
  return {
    app,
    ...hub,
    stop,
    shot: (file: string) =>
      Bun.$`grim ${file}`.env({ ...process.env, WAYLAND_DISPLAY: seat.display }).quiet(),
  };
};
