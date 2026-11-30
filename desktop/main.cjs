const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { join } = require("node:path");
const { writeFileSync } = require("node:fs");

const smoke = process.env.MAIL_SMOKE;
let server;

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

const startServer = async () => {
  const port = smoke ? await freePort() : Number(process.env.PORT ?? 6245);
  const origin = `http://127.0.0.1:${port}`;
  if (await alive(origin)) return origin;

  server = spawn(serverBin(), ["serve"], {
    env: {
      ...process.env,
      PORT: String(port),
      MAIL_HOME: join(app.getPath("userData"), "data"),
      NODE_ENV: "production",
      OTEL_SERVICE_NAME: process.env.OTEL_SERVICE_NAME ?? "omarchy-mail",
      VICTORIA_TRACES_URL:
        process.env.VICTORIA_TRACES_URL ?? "http://127.0.0.1:10428/insert/opentelemetry/v1/traces",
      VICTORIA_LOGS_URL:
        process.env.VICTORIA_LOGS_URL ??
        "http://127.0.0.1:9428/insert/jsonline?_msg_field=msg&_time_field=time&_stream_fields=service,side",
    },
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
  });
  server.on("exit", (code) => console.log(`mail-desktop: server exited ${code}`));

  for (let n = 0; n < 100; n++) {
    if (await alive(origin)) return origin;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server did not answer on ${origin}`);
};

const runSmoke = async (win) => {
  await new Promise((r) => setTimeout(r, 4000));
  const text = await win.webContents.executeJavaScript("document.body.innerText");
  const image = await win.webContents.capturePage();
  writeFileSync(smoke, image.toPNG());
  console.log(`mail-desktop: smoke title=${JSON.stringify(win.getTitle())} text=${text.length} chars`);
  console.log(text.slice(0, 400));
  quit(text.trim().length > 0 ? 0 : 1);
};

if (!app.requestSingleInstanceLock()) app.quit();

app.on("second-instance", () => {
  const [win] = BrowserWindow.getAllWindows();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  if (smoke) setTimeout(() => (console.error("mail-desktop: smoke timed out"), quit(1)), 90000);
  const started = Date.now();
  const origin = await startServer().catch((err) => {
    console.error(`mail-desktop: ${err.message}`);
    quit(1);
  });
  if (!origin) return;
  console.log(`mail-desktop: server ready in ${Date.now() - started}ms at ${origin}`);

  const win = new BrowserWindow({ width: 1280, height: 820, title: "Mail", autoHideMenuBar: true, show: !smoke });
  await win.loadURL(origin);
  if (smoke) await runSmoke(win);
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => server?.kill());
