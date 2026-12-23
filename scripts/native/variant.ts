// Switches off one part of the app's screen, to time the rest (this branch only).
const parts: Record<string, readonly [file: string, from: string, to: string][]> = {
  "as it is": [],
  "no shadows": [
    [
      "look.ts",
      "return { offsetX: 0, offsetY, blurRadius, spreadRadius, color };",
      "return { offsetX: 0, offsetY: 0, blurRadius: 0, spreadRadius: spreadRadius * 0 + offsetY * 0 + blurRadius * 0, color };",
    ],
  ],
  "no faces": [["parts.tsx", "{src ? <img", "{src && size < 0 ? <img"]],
  "no icons": [
    [
      "parts.tsx",
      "  return (\n    <svg",
      "  if (size > 0) return <div style={{ width: size, height: size, flexShrink: 0 }} />;\n  return (\n    <svg",
    ],
  ],
  "no reader": [
    [
      "reader.tsx",
      "if (message) return <Message message={message} />;",
      'if (message) return <Quiet title={message.subject} text="" />;',
    ],
  ],
  "no reader tools": [["reader.tsx", "        <Tools message={message} />\n", ""]],
  "no sender line": [
    [
      "reader.tsx",
      "<Who item={self} mark={mark} alias={message.alias} n={n} />",
      "{self.id ? null : <Who item={self} mark={mark} alias={message.alias} n={n} />}",
    ],
  ],
  "no list": [
    [
      "app.tsx",
      "{wide ? null : <Box box={box} />}",
      '{wide || screen !== "mail" ? <Box box={box} /> : null}',
    ],
  ],
  "no rail": [
    ["app.tsx", "{wide ? null : <Rail />}", '{wide || screen !== "mail" ? <Rail /> : null}'],
  ],
  "no cut text": [["look.ts", 'textOverflow: "ellipsis"', 'textOverflow: "clip"']],
};

const name = process.argv[2] ?? "";

const turning = [
  "sync.ts",
  "at !== 0 || syncing.get().busy",
  "at !== 0 || !signal.aborted || syncing.get().busy",
] as const;

const changes = parts[name];

if (!changes) throw new Error(`No variant ${name}`);

for (const [file, from, to] of [...changes, turning]) {
  const at = new URL(`../../src/native/${file}`, import.meta.url);
  const text = (await Bun.file(at).text()).replaceAll("\r\n", "\n");
  if (!text.includes(from)) throw new Error(`Not in ${file}: ${from}`);
  await Bun.write(at, text.replace(from, to));
}
