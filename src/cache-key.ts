import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { cwd } from "node:process";

export async function resolveDefaultCacheKey(
  workspace = cwd(),
): Promise<string> {
  const pending = [workspace];
  const lockFiles: string[] = [];
  while (pending.length > 0) {
    const directory = pending.pop()!;
    // Dirents avoid a stat call for every unrelated file, and we only descend
    // into actual directories so linked package trees are not walked repeatedly.
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        pending.push(join(directory, entry.name));
      } else if (entry.name === "deno.lock") {
        const path = join(directory, entry.name);
        if (
          entry.isFile() || (entry.isSymbolicLink() && await linksToFile(path))
        ) {
          lockFiles.push(path);
        }
      }
    }
  }

  if (lockFiles.length === 0) return "";

  // Use the same hash-of-file-hashes format as Actions hashFiles.
  const aggregateHash = createHash("sha256");
  for (const path of lockFiles.sort()) {
    const fileHash = createHash("sha256");
    for await (const chunk of createReadStream(path)) {
      fileHash.update(chunk);
    }
    aggregateHash.update(fileHash.digest());
  }
  return aggregateHash.digest("hex");
}

async function linksToFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (
      error instanceof Error && "code" in error &&
      (error.code === "ENOENT" || error.code === "ELOOP")
    ) {
      return false;
    }
    throw error;
  }
}
