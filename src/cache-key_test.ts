/// <reference lib="deno.ns" />

import assert from "node:assert/strict";
import { join } from "node:path";
import { resolveDefaultCacheKey } from "./cache-key.ts";

Deno.test("hashes nested workspace lockfiles and skips linked directories", async () => {
  const workspace = await Deno.makeTempDir();
  const linkedDirectory = await Deno.makeTempDir();
  try {
    assert.equal(await resolveDefaultCacheKey(workspace), "");
    await Deno.writeTextFile(join(workspace, "deno.lock"), '{"version":"5"}\n');
    const rootKey = await resolveDefaultCacheKey(workspace);
    assert.equal(
      rootKey,
      "13851db5ff865bcca16e996dc0c5fd55f209ffdd2fe98501cfefc233e806a85f",
    );

    const nested = join(workspace, ".config", "package");
    await Deno.mkdir(nested, { recursive: true });
    await Deno.writeTextFile(join(nested, "deno.lock"), "nested lock");
    const nestedKey = await resolveDefaultCacheKey(workspace);
    assert.notEqual(nestedKey, rootKey);

    await Deno.writeTextFile(
      join(linkedDirectory, "deno.lock"),
      "external lock",
    );
    await Deno.symlink(linkedDirectory, join(workspace, "linked"), {
      type: "dir",
    });
    assert.equal(await resolveDefaultCacheKey(workspace), nestedKey);

    await Deno.writeTextFile(join(nested, "deno.lock"), "changed nested lock");
    assert.notEqual(await resolveDefaultCacheKey(workspace), nestedKey);
    await Deno.symlink(
      join(linkedDirectory, "deno.lock"),
      join(workspace, ".config", "deno.lock"),
      { type: "file" },
    );
    const linkedFileKey = await resolveDefaultCacheKey(workspace);
    await Deno.writeTextFile(
      join(linkedDirectory, "deno.lock"),
      "changed linked lock",
    );
    assert.notEqual(await resolveDefaultCacheKey(workspace), linkedFileKey);
  } finally {
    await Deno.remove(workspace, { recursive: true });
    await Deno.remove(linkedDirectory, { recursive: true });
  }
});

Deno.test("resolves the key in under 10 seconds with a large linked dependency tree", async () => {
  const workspace = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(join(workspace, "deno.lock"), '{"version":"5"}\n');
    const rootKey = await resolveDefaultCacheKey(workspace);
    const modules = join(workspace, "node_modules");
    const store = join(
      modules,
      ".pnpm",
      "fixture@1.0.0",
      "node_modules",
      "fixture",
    );

    // 5,120 files reached through 256 aliases, in addition to the store itself.
    for (let index = 0; index < 128; index++) {
      const branch = join(store, String(index));
      await Deno.mkdir(branch, { recursive: true });
      await Promise.all(
        Array.from(
          { length: 40 },
          (_, file) => Deno.writeTextFile(join(branch, `file-${file}`), ""),
        ),
      );
    }
    for (let index = 0; index < 256; index++) {
      await Deno.symlink(store, join(modules, `alias-${index}`), {
        type: "dir",
      });
    }

    const start = performance.now();
    assert.equal(await resolveDefaultCacheKey(workspace), rootKey);
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 10_000, `Cache key took ${elapsed.toFixed(1)} ms`);
  } finally {
    await Deno.remove(workspace, { recursive: true });
  }
});
