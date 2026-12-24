// No event data or inherited application flags in argv.
setTimeout(() => process.exit(1), 2500);
try {
  const r = await fetch(process.env.URL_TARGET!, {
    method: "POST",
    body: process.env.PACKET,
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  });
  process.exit(r.ok ? 0 : 1);
} catch {
  process.exit(1);
}
export {};
