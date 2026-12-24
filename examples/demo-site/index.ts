declare const Vigla: typeof import("../../packages/browser/index.js");
declare const settings: Parameters<typeof Vigla.init>[0];
const get = (id: string) => document.getElementById(id)!;
let count = 0;
get("count").onclick = () => {
  get("number").textContent = String(++count);
};
get("form").onsubmit = (e) => {
  e.preventDefault();
  get("saved").hidden = false;
};
get("throw").onclick = function breakPage() {
  throw new TypeError("Cannot read properties of null");
};
get("reject").onclick = () => {
  void Promise.reject(new Error("timeout"));
};
get("request").onclick = () => {
  void fetch("/bad?private=yes").catch(() => {});
};
get("resource").onclick = () => {
  const script = document.createElement("script");
  script.src = "/missing.js";
  script.onerror = () => script.remove();
  document.head.append(script);
};
get("check").onclick = () => Vigla.check("Total", () => false);
Vigla.init(settings);
