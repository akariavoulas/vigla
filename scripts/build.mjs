import { build } from "esbuild";
import { cpSync } from "node:fs";
for (const dir of [
  "packages/core",
  "packages/browser",
  "packages/node",
  "apps/collector",
  "apps/watchdog",
  "examples/demo-site",
]) {
  const platform =
    dir === "packages/browser" || dir.startsWith("examples/")
      ? "browser"
      : "node";
  cpSync("dist/" + dir, dir + "/dist", { recursive: true });
  await build({
    entryPoints: [dir + "/index.ts"],
    platform,
    format: "esm",
    bundle: true,
    outdir: dir + "/dist",
  });
}
