export type Browser = {
  readonly id: string;
  readonly name: string;
  readonly family: "chromium" | "firefox";
  readonly bins: readonly string[];
  readonly dir: string;
};

export const browserCatalog: Readonly<Record<string, readonly Browser[]>> = {
  linux: [
    {
      id: "chromium",
      name: "Chromium",
      family: "chromium",
      bins: ["chromium", "chromium-browser"],
      dir: ".config/chromium",
    },
    {
      id: "chrome",
      name: "Chrome",
      family: "chromium",
      bins: ["google-chrome-stable", "google-chrome"],
      dir: ".config/google-chrome",
    },
    {
      id: "edge",
      name: "Edge",
      family: "chromium",
      bins: ["microsoft-edge-stable", "microsoft-edge"],
      dir: ".config/microsoft-edge",
    },
    {
      id: "brave",
      name: "Brave",
      family: "chromium",
      bins: ["brave", "brave-browser"],
      dir: ".config/BraveSoftware/Brave-Browser",
    },
    {
      id: "vivaldi",
      name: "Vivaldi",
      family: "chromium",
      bins: ["vivaldi-stable", "vivaldi"],
      dir: ".config/vivaldi",
    },
    {
      id: "firefox",
      name: "Firefox",
      family: "firefox",
      bins: ["firefox"],
      dir: ".mozilla/firefox",
    },
    {
      id: "librewolf",
      name: "LibreWolf",
      family: "firefox",
      bins: ["librewolf"],
      dir: ".librewolf",
    },
    { id: "zen", name: "Zen", family: "firefox", bins: ["zen-browser", "zen"], dir: ".zen" },
    { id: "floorp", name: "Floorp", family: "firefox", bins: ["floorp"], dir: ".floorp" },
  ],
  darwin: [
    {
      id: "chrome",
      name: "Chrome",
      family: "chromium",
      bins: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
      dir: `Library/Application Support/Google/Chrome`,
    },
    {
      id: "edge",
      name: "Edge",
      family: "chromium",
      bins: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
      dir: `Library/Application Support/Microsoft Edge`,
    },
    {
      id: "brave",
      name: "Brave",
      family: "chromium",
      bins: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
      dir: `Library/Application Support/BraveSoftware/Brave-Browser`,
    },
    {
      id: "chromium",
      name: "Chromium",
      family: "chromium",
      bins: ["/Applications/Chromium.app/Contents/MacOS/Chromium"],
      dir: `Library/Application Support/Chromium`,
    },
    {
      id: "vivaldi",
      name: "Vivaldi",
      family: "chromium",
      bins: ["/Applications/Vivaldi.app/Contents/MacOS/Vivaldi"],
      dir: `Library/Application Support/Vivaldi`,
    },
    {
      id: "firefox",
      name: "Firefox",
      family: "firefox",
      bins: ["/Applications/Firefox.app/Contents/MacOS/firefox"],
      dir: `Library/Application Support/Firefox`,
    },
  ],
  win32: [
    {
      id: "chrome",
      name: "Chrome",
      family: "chromium",
      bins: [
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
      ],
      dir: "AppData/Local/Google/Chrome/User Data",
    },
    {
      id: "edge",
      name: "Edge",
      family: "chromium",
      bins: [
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
      ],
      dir: "AppData/Local/Microsoft/Edge/User Data",
    },
    {
      id: "brave",
      name: "Brave",
      family: "chromium",
      bins: ["C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe"],
      dir: "AppData/Local/BraveSoftware/Brave-Browser/User Data",
    },
    {
      id: "vivaldi",
      name: "Vivaldi",
      family: "chromium",
      bins: ["~/AppData/Local/Vivaldi/Application/vivaldi.exe"],
      dir: "AppData/Local/Vivaldi/User Data",
    },
    {
      id: "firefox",
      name: "Firefox",
      family: "firefox",
      bins: ["C:/Program Files/Mozilla Firefox/firefox.exe"],
      dir: "AppData/Roaming/Mozilla/Firefox",
    },
  ],
};
