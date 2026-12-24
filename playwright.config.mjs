import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";
const system = "/usr/bin/chromium";
const executablePath =
  !existsSync(chromium.executablePath()) && existsSync(system)
    ? system
    : undefined;
export default {
  testDir: "e2e",
  workers: 1,
  reporter: "list",
  projects: ["chromium", "firefox", "webkit"].map((browserName) => ({
    name: browserName,
    use: {
      browserName,
      launchOptions: browserName === "chromium" ? { executablePath } : {},
    },
  })),
};
