export type Kind =
  | "error"
  | "unhandledrejection"
  | "resource"
  | "http"
  | "check"
  | "heartbeat"
  | "sdk_error"
  | "message";
export type Frame = {
  file: string;
  line: number;
  col: number;
  fn: string;
  in_app: boolean;
};
export type Crumb = {
  ts: number;
  cat: "nav" | "click" | "net" | "console" | "lifecycle" | "check";
  msg: string;
  data: Partial<
    Record<
      | "tag"
      | "id"
      | "role"
      | "name"
      | "method"
      | "path"
      | "status"
      | "duration",
      string
    >
  >;
};
export interface EventV1 {
  v: 1;
  event_id: string;
  ts: number;
  release: string;
  env: string;
  platform: "browser" | "node";
  sdk: { name: string; version: string };
  type: Kind;
  error: { name: string; message: string; frames: Frame[] };
  breadcrumbs: Crumb[];
  context: {
    session: string;
    age: number;
    path: string;
    route: string;
    language: string;
    viewport: string;
    device: string;
    os: string;
    browser: string;
    online: boolean;
  };
  interval?: number;
}
export function scrub(input: string, tokens = true, ascii = true) {
  const text = input
    .slice(0, 2048)
    .replace(/[?#][^\s]*/g, "")
    .replace(/((?:\/home\/|\/Users\/|\\Users\\))[^/\\]+/gi, "$1~")
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1")
    .replace(/bearer\s+\S+|eyJ[\w-]*\.[\w-]+\.[\w-]+/gi, "~")
    // Scan each path segment once. Unanchored searches for a missing @
    // or percent escape previously rescanned every suffix of a long token.
    .replace(/[^/\\\s]+/g, (part) => (/@|%[a-f\d]{2}/i.test(part) ? "~" : part))
    .replace(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}/gi, "~")
    .replace(
      /(?:\d{1,3}\.){3}\d{1,3}|(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}/gi,
      "~",
    )
    .replace(/\b[\da-f]{16,}/gi, "~");
  return (tokens ? text.replace(/[A-Za-z0-9_+/-]{24,}={0,2}/g, "~") : text)
    .replace(/\+?\d(?:[ ().-]{0,3}\d){6,}/g, "~")
    .replace(ascii ? /[^ -~]+/g : /[^\p{L}\p{M}\p{N} -~]+/gu, "~");
}
// A slash is part of the base64 alphabet, so the token rule above would treat
// "/srv/app/services/orders" as one long key. In a path each segment is judged
// alone: 24 key characters, or 16 that mix upper case, lower case and digits.
// Two capitalized words, as in "Maria-Papadopoulou", are taken for a name.
function path(value: string) {
  return scrub(value, false)
    .replace(/%[\da-f]{2}/gi, "~")
    .replace(/[^/\\]+/g, (part) =>
      /^[A-Z][a-z]+(?:[-_.+ ][A-Z][a-z]+)+$/.test(part) ? "~" : part,
    )
    .replace(/[\w+=-]{16,}/g, (part) =>
      part.length >= 24 ||
      (/\d/.test(part) && /[a-z]/.test(part) && /[A-Z]/.test(part))
        ? "~"
        : part,
    )
    .slice(0, 400);
}
// The name of a source file comes from the build, not from a person. Bundlers
// put a hash in it, and source maps are found by it, so it has to stay whole.
function sourceFile(value: string) {
  const name = value.replace(/[?#].*$/s, "").match(/[^/\\]*$/)![0];
  return /^(?=.*[a-z].*\.)[\w.~+-]{1,120}\.(?:[cm]?[jt]sx?|css|vue|svelte)$/i.test(
    name,
  ) && !/^(?:[A-Z]{2})?\d{9,}\.|^eyJ/.test(name)
    ? path(value)
        .replace(/[^/\\]*$/, name)
        .slice(-400)
    : path(value);
}
// Identifiers written in source code: Order.pay, new Order, Object.<anonymous>.
function identifier(value: string, n: number) {
  const s = value.slice(0, n);
  return /^(?:new |async )?[a-z_$#<][\w$.<>#]*(?: \[as [\w$.]+\])?$/i.test(s) &&
    !/\d{7}|[\da-f]{16}|^eyJ/i.test(s)
    ? s
    : "~";
}
// The label of an explicit check is written by the developer and is the only
// thing that tells two checks apart, so letters of any script and spaces stay.
function checkName(value: string) {
  // Check before truncating so a cut through an address or key cannot leak it.
  return value.length <= 2048 && scrub(value, true, false) === value
    ? value.slice(0, 64).replace(/[^\p{L}\p{M}\p{N} _.~()\[\],:/-]+/gu, "~")
    : "~";
}
// Keep diagnostic terms only. Arbitrary prose may itself be personal data.
const terms =
  /\b(?:cannot|read|reading|properties|property|of|null|undefined|is|not|a|an|function|object|error|failed|fetch|networkerror|network|timeout|timed|out|aborted|server|unreachable|script|link|style|image|img|resource|load|quota|exceeded|memory|heap|permission|denied|unexpected|token|json|parse|invalid|syntax|missing|module|file|find|database|connection|refused|port|in|use|certificate|expired|stack|maximum|call|size|check|rejected|promise|offline|blocked|cors|security|operation|supported|access|notallowederror|econnrefused|econnreset|enotfound|enospc|enoent|eacces|eaddrinuse|etimedout|module_not_found|cert_has_expired|found|defined|allowed|forbidden|unauthorized|lost|closed|save|array|length|range|required|exist|exists|already|too|much|many|recursion|allocation|5\d\d)\b/gi;
// Greek diagnostic words become their English equivalents on the device. The
// output is still a closed list of technical words: no Greek text is sent.
const greek: [RegExp, string][] = [
  [/(?:εληξ|ληξη|υπερβ)[α-ω]* (?:[α-ω]+ )?(?:χρον|αναμον)/, "timed out"],
  [/ (?:αποτυχ|απετυχ)/, "failed"],
  [/ (?:σφαλμα|λαθοσ|λαθη)/, "error"],
  [/ συνδε[σθ]/, "connection"],
  [/ (?:αποσυνδε|χαθηκ)/, "lost"],
  [/ βασ(?:η|ησ|εισ) (?:δεδομεν|τησ? |[α-ω]*$)/, "database"],
  [/ αρχει/, "file"],
  [/ (?:δεν|μη|μην) /, "not"],
  [/ βρεθηκ/, "found"],
  [/ λειπ/, "missing"],
  [/ ακυρ/, "invalid"],
  [/ (?:αδεια|δικαιωμα)/, "permission"],
  [/ (?:αρνη|απορριφθ|απαγορευ)/, "denied"],
  [/ προσβασ/, "access"],
  [/ μνημη/, "memory"],
  [/ δικτυ/, "network"],
  [/ (?:διακομιστ|εξυπηρετητ)/, "server"],
  [/ πιστοποιητικ/, "certificate"],
  [/ αποθηκευ/, "save"],
  [/ φορτω/, "load"],
];
export function words(value: string) {
  const text = value.slice(0, 2048);
  const found: string[] = scrub(text).match(terms) || [];
  if (/[\u0370-\u03ff]/.test(text)) {
    const plain =
      " " +
      text
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replace(/ς/g, "σ")
        .replace(/[^α-ω]+/g, " ")
        .trim();
    for (const [re, term] of greek) if (re.test(plain)) found.push(term);
  }
  return found.join(" ").slice(0, 500);
}
// The developer's own sentence, for an app whose owner switched messages on.
// The same patterns are removed as everywhere else, letters of any script
// stay, and quoted text stays only when it looks like a name from the code
// (a module, a field, a path), because quotes are where data usually sits.
function prose(value: string) {
  return scrub(
    value
      .slice(0, 2048)
      .replace(/[\u00ab\u00bb\u201c\u201d\u201e]/g, '"')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/(["'`])([^"'`]{0,200})\1/g, (_, q, inner) =>
        /^[\w.$/\\:-]{1,80}$/.test(inner) ? q + inner + q : q + "~" + q,
      ),
    true,
    false,
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}
function label(value: string, n = 64) {
  const s = scrub(value);
  return /^[a-z][\w.-]*(?: \d{1,3})?$/i.test(s) && !s.includes(".")
    ? s.slice(0, n)
    : "~";
}
export function clean(e: EventV1, messages = false): EventV1 {
  const c = e.context,
    err = e.error;
  const version = (s: string) =>
    scrub(s)
      .replace(/[^\w.~-]/g, "~")
      .slice(0, 64);
  return {
    ...e,
    release: version(e.release),
    env: label(e.env),
    sdk: { name: label(e.sdk.name), version: version(e.sdk.version) },
    context: {
      ...c,
      path: path(c.path),
      route: label(c.route),
      language: label(c.language),
      viewport: label(c.viewport),
      device: label(c.device),
      os: label(c.os),
      browser: label(c.browser),
    },
    error: {
      name:
        e.type === "check"
          ? checkName(err.name)
          : err.name.includes(".")
            ? "~"
            : identifier(err.name, 80),
      message: messages ? prose(err.message) : words(err.message),
      frames: err.frames.slice(0, 50).map((f) => ({
        ...f,
        file: sourceFile(f.file),
        fn: f.fn && identifier(f.fn, 100),
      })),
    },
    breadcrumbs: e.breadcrumbs.slice(-30).map((b) => {
      // A token or account number may be split over several metadata fields.
      const joined = [
        b.msg,
        b.data.tag,
        b.data.id,
        b.data.role,
        b.data.name,
      ].join("");
      if (/bearer|@|[0-9]{7}/i.test(joined))
        return { ts: b.ts, cat: b.cat, msg: "~", data: {} };

      const data: Crumb["data"] = {};
      for (const [k, v] of Object.entries(b.data)) {
        if (k === "path") data.path = path(v).slice(0, 200);
        else if (k === "status" || k === "duration")
          data[k] = /^\d{1,6}$/.test(v) ? v : "~";
        else if (["tag", "id", "role", "name", "method"].includes(k))
          data[k as keyof typeof data] = label(v);
      }
      return { ...b, msg: label(b.msg), data };
    }),
  };
}
export function bytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
export function fit(e: EventV1) {
  while (bytes(e) > 32768) {
    if (e.error.frames.length)
      e.error.frames = e.error.frames.slice(0, e.error.frames.length >> 1);
    else if (e.breadcrumbs.length)
      e.breadcrumbs = e.breadcrumbs.slice(Math.ceil(e.breadcrumbs.length / 2));
    else throw Error();
  }
  return e;
}
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
function shape(x: any, keys: string, optional = false) {
  return (
    x !== null &&
    typeof x === "object" &&
    !Array.isArray(x) &&
    Object.keys(x).every((k) => keys.split(" ").includes(k)) &&
    (optional || Object.keys(x).length === keys.split(" ").length)
  );
}
const str = (v: unknown, n = 64) => typeof v === "string" && v.length <= n;
const num = (v: number) => Number.isSafeInteger(v) && v >= 0;
export function valid(e: any): e is EventV1 {
  if (
    !shape(
      e,
      "v event_id ts release env platform sdk type error breadcrumbs context" +
        (e?.type === "heartbeat" ? " interval" : ""),
    )
  )
    return false;
  const c = e.context,
    r = e.error;
  return (
    e.v === 1 &&
    str(e.event_id) &&
    uuid.test(e.event_id) &&
    num(e.ts) &&
    str(e.release) &&
    str(e.env) &&
    ["browser", "node"].includes(e.platform) &&
    shape(e.sdk, "name version") &&
    str(e.sdk.name) &&
    str(e.sdk.version) &&
    [
      "error",
      "unhandledrejection",
      "resource",
      "http",
      "check",
      "heartbeat",
      "sdk_error",
      "message",
    ].includes(e.type) &&
    (e.type !== "heartbeat" ||
      (e.platform === "node" &&
        num(e.interval) &&
        e.interval > 0 &&
        e.interval <= 86400000)) &&
    shape(r, "name message frames") &&
    str(r.name, 80) &&
    str(r.message, 500) &&
    Array.isArray(r.frames) &&
    r.frames.length <= 50 &&
    r.frames.every(
      (f: any) =>
        shape(f, "file line col fn in_app") &&
        str(f.file, 400) &&
        num(f.line) &&
        num(f.col) &&
        str(f.fn, 100) &&
        typeof f.in_app === "boolean",
    ) &&
    Array.isArray(e.breadcrumbs) &&
    e.breadcrumbs.length <= 30 &&
    e.breadcrumbs.every(
      (b: any) =>
        shape(b, "ts cat msg data") &&
        num(b.ts) &&
        ["nav", "click", "net", "console", "lifecycle", "check"].includes(
          b.cat,
        ) &&
        str(b.msg, 200) &&
        shape(b.data, "tag id role name method path status duration", true) &&
        Object.values(b.data).every((x) => str(x, 200)),
    ) &&
    shape(
      c,
      "session age path route language viewport device os browser online",
    ) &&
    str(c.session) &&
    uuid.test(c.session) &&
    num(c.age) &&
    str(c.path, 400) &&
    [c.route, c.language, c.viewport, c.device, c.os, c.browser].every((x) =>
      str(x),
    ) &&
    typeof c.online === "boolean" &&
    bytes(e) <= 32768
  );
}
export function fingerprint(e: EventV1, app = "") {
  const msg = e.error.message.replace(
    /https?:\/\/\S+|["'`][^"'`]*["'`]|[\da-f-]{8,}|\b[\w-]*\d[\w-]*\b/gi,
    "~",
  );
  const s = JSON.stringify([
    app,
    e.type,
    e.error.name,
    msg,
    e.error.frames
      .filter((f) => f.in_app)
      .slice(0, 3)
      .map((f, i) => [
        // One endpoint is one problem, whichever record it was asked for.
        e.type === "http" ? f.file.replace(/[^/]*\d[^/]*/g, "~") : f.file,
        f.fn,
        // When nothing in the message was recognized, the place of the throw
        // is all that separates two failures in the same function. Splitting
        // an issue on a new release is better than hiding a second problem.
        ...(i || msg ? [] : [f.line, f.col]),
      ]),
  ]);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ s.charCodeAt(i);
  }
  return (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
}
