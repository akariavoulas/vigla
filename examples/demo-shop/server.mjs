import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export function shop(config = {}) {
  const files = new Map([
    ["/", ["text/html", "./dist/index.html"]],
    ["/style.css", ["text/css", "./dist/style.css"]],
    ["/checkout.js", ["text/javascript", "./dist/checkout.js"]],
    [
      "/recorder.js",
      ["text/javascript", "../../packages/browser/dist/recorder.js"],
    ],
  ]);
  return createServer((req, res) => {
    const [path] = req.url.split("?");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");

    if (path === "/payment" && req.method === "POST") {
      res.writeHead(req.url === "/payment?break=payment" ? 503 : 204);
      return res.end();
    }
    if (path === "/settings.js") {
      const options = {
        endpoint: config.endpoint,
        key: config.key,
        env: "production",
        release: "shop-1.4.2",
      };
      res.setHeader("Content-Type", "text/javascript");
      return res.end(
        `const settings=${JSON.stringify(options)};const breakCheckout=${config.fault === "checkout"};`,
      );
    }
    const file = files.get(path);
    if (!file) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader("Content-Type", file[0] + "; charset=utf-8");
    res.end(readFileSync(new URL(file[1], import.meta.url)));
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  shop({
    endpoint: process.env.VIGLA_URL || "http://127.0.0.1:3000",
    key: process.env.VIGLA_KEY,
    fault: process.env.DEMO_BREAK,
  }).listen(4174, "127.0.0.1");
