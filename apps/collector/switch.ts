import { Alerts } from "./alerts.js";
import { esc } from "./page.js";
import { watcher, type Store } from "./store.js";
import { channels } from "../notify.js";

export function switchPage(store: Store, nonce: string) {
  const el = process.env.VIGLA_LANG === "el";
  const t = (en: string, greek: string) => (el ? greek : en);
  const title = t("App recording", "Καταγραφή εφαρμογών");
  const apps = store.db
    .prepare("SELECT id,enabled FROM apps ORDER BY id")
    .all();
  const items = apps
    .map(({ id, enabled }) => {
      const state = enabled ? t("On", "Ενεργή") : t("Off", "Ανενεργή");
      const action = enabled
        ? t("Turn off", "Απενεργοποίηση")
        : t("Turn on", "Ενεργοποίηση");
      const name = esc(id);
      return `<li><div><h2><bdi>${name}</bdi></h2><strong>${state}</strong></div>
      <form method="post">
        <input type="hidden" name="app" value="${name}">
        <button name="state" value="${enabled ? "off" : "on"}" aria-label="${action} ${name}">${action}</button>
      </form>
      ${id === watcher ? `<p>${t("Turning this off interrupts monitoring of the collector.", "Η απενεργοποίηση διακόπτει την επιτήρηση του συλλέκτη.")}</p>` : ""}
    </li>`;
    })
    .join("");
  return `<!doctype html><html lang="${el ? "el" : "en"}"><head>
    <meta charset="utf-8"><title>${title} · Vigla</title>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="robots" content="noindex,nofollow">
    <style nonce="${esc(nonce)}">
      body{margin:0;font:1rem/1.5 system-ui;color:#162946;background:#f3f6fa}
      main{max-width:38rem;margin:auto;padding:1.25rem;overflow-wrap:anywhere}
      h1{font-size:1.8rem;line-height:1.2}h2{font-size:1.1rem;margin:0}
      ul{list-style:none;padding:0}
      li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.75rem;
         background:white;border-left:.3rem solid #216957;padding:1rem;margin:1rem 0}
      li div{min-width:0;flex:1 1 8rem}li p{width:100%;margin:0}
      button{cursor:pointer;min-height:44px;min-width:44px;font:inherit;font-weight:bold;
             color:white;background:#154f45;border:0;border-radius:.5rem;padding:.7rem 1rem}
      button[value=off]{background:#243d5c}
      :focus-visible{outline:3px solid #944300;outline-offset:4px}
    </style>
    </head><body><main><h1>${title}</h1>
    <p>${t(
      "Recording stops at the next successful request. Turning it back on applies to new sessions.",
      "Η καταγραφή σταματά στο επόμενο επιτυχές αίτημα. Η επανενεργοποίηση ισχύει για νέες συνεδρίες.",
    )}</p>
    ${items ? `<ul role="list">${items}</ul>` : `<p>${t("No apps yet.", "Δεν υπάρχουν ακόμη εφαρμογές.")}</p>`}
    </main></body></html>`;
}

export function switchCommand(store: Store, action: string, base: string) {
  if (action === "revoke") {
    store.revokeSwitch();
    return;
  }
  const url = new URL(base);
  if (
    url.origin !== base ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw Error("Expected an HTTPS origin");
  const click = base + store.switchLink();
  if (action === "link") return console.log(click);
  if (action !== "send") throw Error("Expected switch send/link/revoke");
  const el = process.env.VIGLA_LANG === "el";
  return new Alerts(store, channels(process.env)).sendSwitch({
    title: el ? "Vigla · Καταγραφή εφαρμογών" : "Vigla · App recording",
    message: el
      ? "Άνοιξε τον ιδιωτικό σύνδεσμο για ενεργοποίηση ή απενεργοποίηση. Ισχύει για 24 ώρες."
      : "Open this private link to turn recording on or off. It expires in 24 hours.",
    click,
  });
}
