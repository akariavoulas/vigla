import { Alerts } from "./alerts.js";
import { esc } from "./page.js";
import { watcher, type Store, type SwitchAccess } from "./store.js";
import { channels } from "../notify.js";

// Render both deadlines with the owner's time zone at each instant.
function validity(
  { until, days, cap }: SwitchAccess,
  timeZone: string,
  el: boolean,
) {
  const local = new Intl.DateTimeFormat(el ? "el" : "en-US", {
    timeZone,
    timeZoneName: timeZone === "UTC" ? undefined : "shortOffset",
    year: "numeric",
    month: "short",
    day: "numeric",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const format = (at: number) => local.format(at) + " " + timeZone;
  const interval =
    days +
    (el ? (days === 1 ? " ημέρα" : " ημέρες") : days === 1 ? " day" : " days");
  const renewal =
    until === cap
      ? el
        ? `Κανονικά ισχύει για ${interval} από την τελευταία επίσκεψη. Αυτή είναι η τελική προθεσμία και δεν παρατείνεται.`
        : `Normally valid for ${interval} from your last visit. This is the final deadline. Opening the link again cannot extend it.`
      : el
        ? `Ο σύνδεσμος ανανεώνεται κάθε φορά που τον ανοίγεις. Ισχύει για ${interval} από την τελευταία επίσκεψη, το αργότερο έως ${format(cap)}.`
        : `The link renews each time you open it. It stays valid for ${interval} from your last visit, up to ${format(cap)}.`;
  return {
    renewal,
    label: el ? "Ο σύνδεσμος ισχύει έως" : "Link valid until",
    date: format(until),
    revoke: el
      ? "Η εντολή vigla switch revoke ακυρώνει αμέσως όλους τους συνδέσμους του διακόπτη."
      : "Run vigla switch revoke to disable all switch links immediately.",
  };
}

export function switchPage(store: Store, nonce: string, access: SwitchAccess) {
  const el = process.env.VIGLA_LANG === "el";
  const t = (en: string, greek: string) => (el ? greek : en);
  const { label, date, revoke, renewal } = validity(
    access,
    store.ownerZone,
    el,
  );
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
    <p>${label} <time datetime="${new Date(access.until).toISOString()}">${esc(date)}</time>. ${esc(renewal)} ${revoke}</p>
    <p>${t(
      "For quick access, add this page to your phone’s Home Screen.",
      "Για γρήγορη πρόσβαση, πρόσθεσε τη σελίδα στην αρχική οθόνη του κινητού σου.",
    )}</p>
    </main></body></html>`;
}

export function switchCommand(
  store: Store,
  action: string,
  base: string,
  options: string[],
) {
  if (action === "revoke" && !options.length) {
    store.revokeSwitch();
    return;
  }
  if (action !== "link" && action !== "send")
    throw Error("Expected switch send/link/revoke");
  if (
    options.length &&
    (options.length !== 2 ||
      options[0] !== "--days" ||
      !/^[1-9]\d{0,2}$/.test(options[1]) ||
      Number(options[1]) > 365)
  )
    throw Error("Expected --days followed by a whole number from 1 to 365");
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
  const routes = action === "send" ? channels(process.env) : undefined;
  if (routes && !Object.keys(routes).length)
    throw Error("No channels configured");
  const link = new URL(
    store.switchLink(options.length ? Number(options[1]) : undefined),
    base,
  );
  if (!routes) return console.log(link.href);
  const el = process.env.VIGLA_LANG === "el";
  const access = store.authorizeSwitch(link);
  if (!access) throw Error("Switch link no longer valid");
  const { label, date, revoke, renewal } = validity(
    access,
    store.ownerZone,
    el,
  );
  return new Alerts(store, routes).sendSwitch({
    title: el ? "Vigla · Καταγραφή εφαρμογών" : "Vigla · App recording",
    message: `${label} ${date}. ${renewal} ${revoke}`,
    click: link.href,
  });
}
