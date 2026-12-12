import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";

const root = new URL("../web/dist/", import.meta.url);
const maxBytes = Number(process.env.UHD_MAX_STATIC_DEPLOYMENT_BYTES || 600 * 1024 * 1024);
const forbiddenExtensions = new Set([".hdf", ".tif", ".npy", ".npz"]);

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else files.push(path);
  }
  return files;
}

const files = await walk(root.pathname);
let totalBytes = 0;
const forbidden = [];
for (const file of files) {
  const size = (await stat(file)).size;
  totalBytes += size;
  const dot = file.lastIndexOf(".");
  if (dot >= 0 && forbiddenExtensions.has(file.slice(dot).toLowerCase())) {
    forbidden.push(relative(root.pathname, file));
  }
}

if (forbidden.length) {
  throw new Error(`Static deployment contains scientific source files: ${forbidden.join(", ")}`);
}
if (totalBytes > maxBytes) {
  throw new Error(`Static deployment is ${(totalBytes / 1024 / 1024).toFixed(1)} MiB; limit is ${(maxBytes / 1024 / 1024).toFixed(1)} MiB.`);
}
console.log(`Static deployment size ${(totalBytes / 1024 / 1024).toFixed(1)} MiB; limit ${(maxBytes / 1024 / 1024).toFixed(1)} MiB.`);
