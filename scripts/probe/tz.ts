const show = "new Date().toString() + ' | ' + Intl.DateTimeFormat().resolvedOptions().timeZone";
const run = async (what: string, cmd: string[], env: Record<string, string>) =>
  console.log(what, "=>", (await Bun.$`${cmd}`.env({ ...process.env, ...env }).nothrow().text()).trim());
const zones = ["Etc/GMT-6", "Asia/Dhaka", "UTC"];
await run("no TZ", [process.execPath, "-e", `console.log(${show})`], {});
for (const TZ of zones) await run(`env ${TZ}`, [process.execPath, "-e", `console.log(${show})`], { TZ });
for (const TZ of zones)
  await run(`set in code ${TZ}`, [process.execPath, "-e", `process.env.TZ = "${TZ}"; console.log(${show})`], {});
await Bun.write("tz-app.ts", `console.log(${show})`);
await Bun.$`${process.execPath} build --compile tz-app.ts --outfile tz-app`.quiet();
await run("compiled, env Etc/GMT-6", [process.platform === "win32" ? "./tz-app.exe" : "./tz-app"], { TZ: "Etc/GMT-6" });
