import { run } from "@tinkered/bun";

import open from "./open";
import serve from "./server";

await run(process.argv[2] === "serve" ? serve : open);
