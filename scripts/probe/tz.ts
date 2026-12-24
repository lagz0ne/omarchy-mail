const show = "new Date().toString() + ' | ' + Intl.DateTimeFormat().resolvedOptions().timeZone";
await Bun.write(
  "tz-app.ts",
  `const at = process.env.TZ; const before = ${show}; if (at) process.env.TZ = at; console.log(before, "=> then", ${show});`,
);
await Bun.$`${process.execPath} build --compile tz-app.ts --outfile tz-app`.quiet();
const app = process.platform === "win32" ? "./tz-app.exe" : "./tz-app";
for (const TZ of ["Etc/GMT-6", "Etc/GMT+9", "Etc/GMT-0"])
  console.log(TZ, "=>", (await Bun.$`${app}`.env({ ...process.env, TZ }).text()).trim());
