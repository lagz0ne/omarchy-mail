import { run } from "@tinkered/bun";

import open from "./open";
import serve from "./server";

/** `tinker dev` starts this file with `--hot`, and no words: it wants the server. */
const isDev = process.execArgv.includes("--hot");

await run(isDev || process.argv[2] === "serve" ? serve : open);
