import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function demo(config) {
  return createServer((req, res) => {
    const path = req.url.split("?")[0];
    if (path === "/bad" || path === "/missing.js") {
      res.writeHead(path === "/bad" ? 503 : 404);
      res.end();
      return;
    }
    if (
      path === "/recorder.js" ||
      path === "/demo.js" ||
      path === "/settings.js"
    ) {
      res.setHeader("content-type", "text/javascript");
      res.end(
        path === "/settings.js"
          ? "const settings=" + JSON.stringify(config.options)
          : readFileSync(
              path === "/demo.js"
                ? "examples/demo-site/dist/index.js"
                : "packages/browser/dist/" +
                    (config.test ? "test" : "recorder") +
                    ".js",
            ),
      );
      return;
    }
    if (config.csp)
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; connect-src 'self'; style-src 'unsafe-inline'",
      );
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("referrer-policy", "no-referrer");
    res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Vigla · Test site</title><link rel="icon" href="/missing.ico">
 <style>body{margin:8vh auto;padding:1rem;max-width:42rem;font:1.1rem/1.5 system-ui;color:#172944;background:#f4f7fb}section{border-top:2px solid #bdcbe2;padding:1rem 0}button,input{font:inherit;padding:.6rem .9rem;border-radius:.5rem;border:1px solid #446381;margin:4px;max-width:85%}button{color:white;background:#234670;cursor:pointer}form{margin-top:1rem}output{font-weight:bold}button:hover{background:#154f45}</style>
 <main><h1>Vigla test site</h1><section><h2>Break it now</h2>
 <button id="throw">Throw an error</button><button id="reject">Reject a promise</button><button id="request">Fail a request</button><button id="resource">Load a missing script</button><button id="check">Fail a check</button></section>
 <section><h2>Test the host</h2><button id="count">Count</button> <output id="number">0</output>
 <form id="form"><label>Test text <input id="entry" required></label><button>Save</button><output hidden id="saved">Saved</output></form></section></main>
 <script src="/settings.js"></script><script src="/recorder.js"></script><script src="/demo.js"></script></html>`);
  });
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  demo({
    options: {
      endpoint: process.env.VIGLA_URL || "http://127.0.0.1:3000",
      key: process.env.VIGLA_KEY,
      env: "development",
      release: "demo",
    },
  }).listen(4173, "127.0.0.1");
