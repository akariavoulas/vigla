import { build } from "esbuild";
import { cpSync } from "node:fs";
for (const dir of [
  "packages/core",
  "packages/browser",
  "packages/node",
  "apps/collector",
  "apps/watchdog",
  "examples/demo-site",
  "examples/demo-shop",
]) {
  const platform =
    dir === "packages/browser" || dir.startsWith("examples/")
      ? "browser"
      : "node";
  cpSync("dist/" + dir, dir + "/dist", { recursive: true });
  await build({
    entryPoints: [
      dir + (dir === "examples/demo-shop" ? "/checkout.ts" : "/index.ts"),
    ],
    platform,
    format: "esm",
    define: { TEST: "false" },
    bundle: true,
    outdir: dir + "/dist",
  });
}
for (const file of ["index.html", "style.css"])
  cpSync("examples/demo-shop/" + file, "examples/demo-shop/dist/" + file);
for (const TEST of [false, true])
  await build({
    entryPoints: ["packages/browser/index.ts"],
    bundle: true,
    format: "iife",
    globalName: "Vigla",
    minify: true,
    target: "es2020",
    define: { TEST: String(TEST) },
    outfile: "packages/browser/dist/" + (TEST ? "test" : "recorder") + ".js",
  });
// Bundle local type dependencies alongside each standalone recorder.
import { readFileSync, writeFileSync } from "node:fs";
for (const dir of ["packages/browser", "packages/node"]) {
  const d = dir + "/dist/";
  for (const file of ["index.d.ts", "session.d.ts"])
    cpSync("dist/packages/core/" + file, d + "core/" + file);
  for (const file of ["index.d.ts"])
    writeFileSync(
      d + file,
      readFileSync(d + file, "utf8").replaceAll("../core/", "./core/"),
    );
}
await build({
  entryPoints: ["examples/demo-site/index.ts"],
  bundle: true,
  minify: true,
  keepNames: true,
  sourcemap: "external",
  sourcesContent: false,
  outfile: "examples/demo-site/dist/demo.js",
});
