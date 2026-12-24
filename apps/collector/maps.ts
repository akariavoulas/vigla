import { SourceMap } from "node:module";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { scrub, type EventV1 } from "../../packages/core/index.js";
export function upload(
  db: DatabaseSync,
  release: string,
  dir: string,
  id?: string,
) {
  const apps = db.prepare("SELECT id FROM apps WHERE origins!=?").all("");
  if (!id && apps.length === 1) id = String(apps[0].id);
  if (
    !id ||
    !apps.some((a) => a.id === id) ||
    !release ||
    release !== scrub(release) ||
    release.length > 64
  )
    throw Error();
  const files = readdirSync(dir, {
    withFileTypes: true,
    recursive: true,
  }).filter((f) => f.isFile() && f.name.endsWith(".map"));
  if (!files.length || new Set(files.map((f) => f.name)).size !== files.length)
    throw Error();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const f of files) {
      const file = join(f.parentPath, f.name);
      if (statSync(file).size > 8 * 1024 * 1024) throw Error();
      const raw = JSON.parse(readFileSync(file, "utf8"));
      if (
        raw.version !== 3 ||
        !Array.isArray(raw.sources) ||
        typeof raw.mappings !== "string"
      )
        throw Error();
      // Do not store the original sources or the developer's checkout paths.
      const data = {
        sourceRoot: "",
        sourcesContent: [],
        version: 3,
        file: f.name.slice(0, -4),
        sources: raw.sources.map((v: string) =>
          scrub(basename(v.replaceAll("\\", "/"))),
        ),
        names: (raw.names || []).map((v: string) => scrub(v)),
        mappings: raw.mappings,
      };
      new SourceMap(data).findEntry(0, 0);
      db.prepare("INSERT OR REPLACE INTO maps VALUES(?,?,?,?)").run(
        id,
        release,
        data.file,
        JSON.stringify(data),
      );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function mapFrames(db: DatabaseSync, app: string, e: EventV1) {
  // The frame of a failed request or file is an address, not a place in code.
  if (e.platform !== "browser" || ["http", "resource"].includes(e.type))
    return false;
  let mapped = false;
  const cache = new Map<string, SourceMap>();
  for (const f of e.error.frames.slice(0, 10)) {
    if (!f.in_app) continue;
    try {
      const file = basename(f.file);
      let map = cache.get(file);
      if (!map) {
        const row = db
          .prepare("SELECT data FROM maps WHERE app=? AND release=? AND file=?")
          .get(app, e.release, file);
        if (!row || cache.size >= 3) continue;
        map = new SourceMap(JSON.parse(String(row.data)));
        cache.set(file, map);
      }
      const origin = map.findOrigin(f.line, f.col);
      if ("fileName" in origin && origin.fileName) {
        f.file = origin.fileName.slice(0, 400);
        f.line = origin.lineNumber;
        f.col = origin.columnNumber;
        f.fn = origin.name?.slice(0, 100) || f.fn;
        mapped = true;
      }
    } catch {
      /* Unusable maps must not prevent ingest. */
    }
  }
  return mapped;
}
