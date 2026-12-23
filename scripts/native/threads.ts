// Sums the CPU samples of a Windows trace by thread start and by code (this branch only).
const sums = new Map<string, number>();

const threads = new Map<string, number>();

const decoder = new TextDecoder();

let rest = "";

for await (const bytes of Bun.stdin.stream()) {
  const lines = (rest + decoder.decode(bytes, { stream: true })).split("\n");
  rest = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.includes("SampledProfile,") || !line.includes("bun.exe")) continue;
    const parts = line.split(",").map((part) => part.trim());
    const from = parts[6]?.split("!")[0] ?? "";
    const code = parts[7]?.split("!")[0] ?? "";
    const own = code.startsWith("0x") || code === "Unknown" ? "generated code" : code;
    const pid = parts[2] ?? "";
    const key = `${pid} | thread of ${from} | in ${own}`;
    sums.set(key, (sums.get(key) ?? 0) + 1);
    const thread = `${pid} | thread ${parts[3]} of ${from}`;
    threads.set(thread, (threads.get(thread) ?? 0) + 1);
  }
}

for (const [name, counts] of Object.entries({ sums, threads })) {
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12);
  for (const [key, n] of top) console.log(`${name} ${n} ms: ${key}`);
}
