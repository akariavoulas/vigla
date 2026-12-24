import type { Store, Issue } from "./store.js";
import { explain } from "./explain.js";
export function summary(s: Store, i: Issue, reason = "") {
  const settings = s.db
    .prepare("SELECT lang,messages FROM apps WHERE id=?")
    .get(i.app);
  const el = settings?.lang === "el";
  const t = (en: string, gr: string) => (el ? gr : en);
  const event = s.latest(i.id);
  const facts = s.db
    .prepare(
      `SELECT count(distinct json_extract(body,'$.context.session')) sessions,
 group_concat(distinct json_extract(body,'$.context.browser')) browsers,
 group_concat(distinct json_extract(body,'$.context.os')) systems,
 group_concat(distinct json_extract(body,'$.context.path')) pages,
 group_concat(distinct json_extract(body,'$.release')) releases FROM events WHERE issue=?`,
    )
    .get(i.id)!;
  const since =
    new Date(i.first).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const { what, cause, action, confidence } = explain(event, el);
  const label = el
    ? { certain: "Βέβαιο", likely: "Πιθανό", unknown: "Άγνωστο" }[confidence]
    : confidence;
  const file = event?.error.frames.find((f) => f.in_app)?.file;
  const mapped =
    event &&
    s.db
      .prepare("SELECT mapped FROM events WHERE app=? AND id=?")
      .get(i.app, event.event_id)?.mapped;
  const unknown = t("Location unreadable", "Άγνωστη θέση");
  // The end of a path says more than its beginning.
  const short = (x: string, n = 40) =>
    x.length > n ? "…" + x.slice(1 - n) : x;
  // What a person needs first: which check, which request, which file or page.
  const place =
    event?.type === "check"
      ? event.error.name === "~"
        ? event.context.path
        : event.error.name
      : event && ["http", "resource"].includes(event.type)
        ? file || event.context.path
        : event?.platform === "browser"
          ? mapped && file
            ? file
            : short(event.context.path) + " · " + unknown
          : file || unknown;
  let title = what;
  let detail = label + " · " + cause;
  let move = action;
  if (reason === "again") title = t("It broke again", "Χάλασε ξανά");
  if (reason === "threshold")
    title = what + " · " + i.total + t(" times", " φορές");
  if (reason === "test") title = t("Test alert", "Δοκιμή ειδοποίησης");
  if (reason.startsWith("summary"))
    title =
      t("More problems waiting ", "Άλλα προβλήματα σε αναμονή ") +
      reason.slice(7);
  const pulse = s.db
    .prepare(
      "SELECT quiet FROM beats WHERE app=? AND EXISTS(SELECT 1 FROM issues WHERE id=? AND fp='pulse')",
    )
    .get(i.app, i.id);
  if (pulse) {
    const down = reason === "quiet" || (reason !== "back" && pulse.quiet);
    title = down
      ? t("The app went quiet", "Η εφαρμογή σίγησε")
      : t("The app is back", "Η εφαρμογή επέστρεψε");
    if (i.app === "watchdog")
      title = down
        ? t("The watchdog went quiet", "Σίγησε η επιτήρηση")
        : t("The watchdog is back", "Η επιτήρηση επέστρεψε");
    detail = down
      ? t("No recent signal. Cause unknown", "Δεν έφτασε σήμα. Άγνωστη αιτία")
      : t("A new signal arrived", "Έφτασε νέο σήμα");
    move = down
      ? t("Check the service", "Έλεγξε την υπηρεσία")
      : t("Confirm normal operation", "Επιβεβαίωσε την ομαλή λειτουργία");
  }
  const location = short(place, 70) || unknown;
  const count =
    facts.sessions +
    " " +
    (facts.sessions === 1
      ? t("session since ", "συνεδρία από ")
      : t("sessions since ", "συνεδρίες από ")) +
    since;
  // The developer's own sentence, only for an app with messages switched on.
  const said =
    settings?.messages && event && !["check", "heartbeat"].includes(event.type)
      ? event.error.message.slice(0, 160)
      : "";
  const message =
    (pulse ? "" : what + " · " + location + "\n" + count + "\n") +
    (pulse || !said ? "" : "\u00ab" + said + "\u00bb\n") +
    detail +
    "\n" +
    t("Your move: ", "Μένει σε σένα: ") +
    move;
  return { el, t, event, facts, title: i.app + " · " + title, message, since };
}
const esc = (x: unknown) =>
  String(x ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export function page(s: Store, i: Issue, query: string, nonce: string) {
  const { el, t, event, facts, title, message, since } = summary(s, i);
  const action = (path: string, label: string) =>
    `<form method="post" action="/i/${esc(i.id)}/${path}${esc(query)}"><button>${label}</button></form>`;
  const rows = [
    [t("First seen", "Πρώτη εμφάνιση"), since + " · " + i.release],
    [t("Occurrences", "Εμφανίσεις"), i.total],
    [t("Releases", "Εκδόσεις"), facts.releases],
    [t("Browsers", "Περιηγητές"), facts.browsers],
    [t("Systems", "Συστήματα"), facts.systems],
    [t("Pages", "Σελίδες"), facts.pages],
  ];
  const state =
    i.state === "muted"
      ? t("Ignored", "Σε σίγαση")
      : i.state === "resolved"
        ? t("Resolved", "Διορθώθηκε")
        : i.state === "reopened"
          ? t("Reopened", "Επανεμφανίστηκε")
          : t("Open", "Ανοιχτό");
  return `<!doctype html><html lang="${el ? "el" : "en"}"><head><title>${esc(title)}</title>
 <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <style nonce="${esc(nonce)}">body{font:1.05rem/1.6 system-ui;color:#162946;background:#f3f6fa;margin:0}main{max-width:42rem;margin:auto;padding:1.4rem;overflow-wrap:anywhere}h1{line-height:1.2;font-size:1.85rem}h2{font-size:1.25rem}p,pre{white-space:pre-wrap}p,details{padding:1rem;background:white;border-left:.3rem solid #216957}dt{font-weight:bold}dd{margin:0 0 .6rem}summary,button{cursor:pointer;min-height:44px}button{background:#154f45;color:white;padding:.7rem 1rem;border-radius:.5rem;border:none;font:inherit;font-weight:bold}form{display:inline-block;margin:1rem .5rem 0 0}form+form button{background:#243d5c}:focus-visible{outline:3px solid #944300;outline-offset:4px}</style>
 </head><body><main><strong>${state}</strong><h1>${esc(title)}</h1><p>${esc(message)}</p>
 <h2>${t("Before the failure", "Πριν από το σφάλμα")}</h2><ol>${event?.breadcrumbs.map((b) => `<li>${esc(new Date(b.ts).toUTCString())} · ${esc(b.cat)} · ${esc(b.msg)} ${esc(Object.values(b.data).join(" "))}</li>`).join("") || "<li>—</li>"}</ol>
 <h2>${t("Facts", "Στοιχεία")}</h2><dl>${rows.map(([k, v]) => "<dt>" + k + "</dt><dd>" + esc(v || "—") + "</dd>").join("")}</dl>
 <details><summary>${t("Technical details", "Τεχνικές λεπτομέρειες")}</summary><pre>${esc(JSON.stringify(event?.error, null, 2))}</pre></details>
 ${action("resolve", t("I fixed it", "Το διόρθωσα"))}${action("mute", t("Ignore this", "Αγνόησέ το"))}</main></body></html>`;
}
