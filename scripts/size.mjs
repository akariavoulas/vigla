import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
const size = gzipSync(readFileSync("packages/browser/dist/recorder.js")).length;
console.log(size, "bytes gzip");
if (size > 8192) process.exitCode = 1;
