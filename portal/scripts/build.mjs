import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("dist/client", { recursive: true });
await mkdir("dist/server", { recursive: true });

await build({
  entryPoints: ["src/app.jsx"],
  bundle: true,
  format: "iife",
  outfile: "dist/client/app.js",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
await writeFile(
  "dist/client/index.html",
  '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="theme-color" content="#142a30"><title>Legit Rental Hub</title><meta name="description" content="Manage rental users, device sessions, and monitor activity in your private workspace."><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js" defer></script></body></html>',
);
console.log("Built React frontend. Node backend is ready in server/local.mjs.");
