import * as Vigla from "@vigla/node";
const mode = process.argv[2];
if (process.env.RECORD) {
  Vigla.init(
    new Proxy(
      {},
      {
        get() {
          throw Error();
        },
      },
    ),
  );
  Vigla.init(JSON.parse(process.env.RECORD));
}
if (mode === "crash") throw Error("network failed");
if (mode === "reject") void Promise.reject(Error("timeout"));
if (mode === "handled") {
  process.on("uncaughtException", () => console.log("handled"));
  setTimeout(() => {}, 500);
  throw Error("network failed");
}
if (mode === "hostile") {
  Vigla.capture(
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw Error();
        },
      },
    ),
  );
  Vigla.capture(
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw Error();
        },
      },
    ),
  );
  Vigla.check("Total", () => false);
  Vigla.check("Async", () => Promise.reject(Error()));
  setTimeout(() => {}, 500);
}
if (mode === "beat") setInterval(() => {}, 1000);
if (mode === "off") {
  Vigla.capture(Error("failed"));
  setTimeout(() => {
    Vigla.capture(Error("timeout"));
  }, 300);
  setTimeout(() => {}, 600);
}
