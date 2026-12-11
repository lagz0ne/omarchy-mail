const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { join } = require("node:path");
const { existsSync, readFileSync, writeFileSync } = require("node:fs");

const smoke = process.env.MAIL_SMOKE;
let server;
let origin;

const quit = (code) => {
  server?.kill();
  app.exit(code);
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const alive = (origin) =>
  fetch(`${origin}/api/health`)
    .then((res) => res.ok)
    .catch(() => false);

const serverBin = () =>
  join(
    app.isPackaged ? process.resourcesPath : join(__dirname, "..", "dist"),
    process.platform === "win32" ? "server.exe" : "server",
  );

const resourceDir = () => (app.isPackaged ? process.resourcesPath : __dirname);

const bundledOAuth = () => {
  const file = join(resourceDir(), "oauth.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
};

const spawnServer = (port) => {
  server = spawn(serverBin(), ["serve"], {
    env: {
      ...bundledOAuth(),
      ...process.env,
      PORT: String(port),
      MAIL_HOME: join(app.getPath("userData"), "data"),
      MAIL_SHELL: "desktop",
    },
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
    detached: true,
  });
  server.unref();
  server.on("exit", (code) => console.log(`mail-desktop: server exited ${code}`));
};

const waitAlive = async (origin) => {
  for (let n = 0; n < 100; n++) {
    if (await alive(origin)) return origin;

    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server did not answer on ${origin}`);
};

const settings = (at) =>
  fetch(`${at}/api/app`)
    .then((res) => res.json())
    .catch(() => ({ background: true, shell: null, pid: null }));

const closeAll = async () => {
  const now = await settings(origin);
  if (!now.background && now.shell === "desktop" && now.pid) process.kill(now.pid);

  app.quit();
};

const startServer = async () => {
  const port = smoke ? await freePort() : Number(process.env.PORT ?? 6245);
  origin = `http://127.0.0.1:${port}`;
  if (await alive(origin)) return origin;

  spawnServer(port);
  return waitAlive(origin);
};

const probeOAuth = async (origin, provider) => {
  const res = await fetch(`${origin}/oauth/start/${provider}`, { redirect: "manual" });
  const to = res.headers.get("location");
  return `${provider}=${res.status}${to ? `->${new URL(to, origin).host}` : ""}`;
};

const screenshot = async (win) => {
  for (let n = 1; n <= 3; n++) {
    const image = await win.webContents.capturePage().catch((err) => {
      console.error(`mail-desktop: screenshot try ${n} failed: ${err.message}`);
    });
    if (image) return writeFileSync(smoke, image.toPNG());

    await new Promise((r) => setTimeout(r, 1000));
  }
};

const runSmoke = async (win, origin) => {
  await new Promise((r) => setTimeout(r, 4000));

  const text = await win.webContents.executeJavaScript("document.body.innerText");
  await screenshot(win);

  console.log(
    `mail-desktop: smoke title=${JSON.stringify(win.getTitle())} text=${text.length} chars`,
  );
  console.log(text.slice(0, 400));
  const probes = await Promise.all(
    ["google", "gmail", "microsoft"].map((p) => probeOAuth(origin, p)),
  );
  console.log(`mail-desktop: oauth ${probes.join(" ")}`);
  quit(text.trim().length > 0 ? 0 : 1);
};

const open = async () => {
  if (smoke) setTimeout(() => (console.error("mail-desktop: smoke timed out"), quit(1)), 90000);

  const started = Date.now();
  await startServer();
  console.log(`mail-desktop: server ready in ${Date.now() - started}ms at ${origin}`);

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    title: "Mail",
    icon: join(app.isPackaged ? process.resourcesPath : join(__dirname, "build"), "icon.png"),
    autoHideMenuBar: true,
    show: !smoke,
  });
  await win.loadURL(origin);
  if (smoke) await runSmoke(win, origin);
};

app.commandLine.appendSwitch("enable-features", "OverlayScrollbar,FluentOverlayScrollbar");

if (!app.requestSingleInstanceLock()) app.quit();

app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (!win) return;

  if (win.isMinimized()) win.restore();
  win.focus();
});

void app
  .whenReady()
  .then(open)
  .catch((err) => {
    console.error(`mail-desktop: ${err.message}`);
    quit(1);
  });

app.on("window-all-closed", () => void closeAll());
process.on("SIGTERM", () => app.quit());
process.on("SIGINT", () => app.quit());
