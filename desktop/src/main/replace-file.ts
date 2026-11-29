/**
 * Replaces a file whole: written beside it, then renamed over it, so a crash never leaves half a file. Writes to one file wait for each
 * other, in the order they were asked for. Two at once both wrote the same `.tmp` beside it, and the first rename took the other's file:
 * the second failed with ENOENT, and the one that finished last could leave an older copy on disk. A run finishing while the person
 * pressed Submit did exactly that.
 *
 * `data` is read when the write's turn comes, so each write saves what's current then, and the last one leaves the newest.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const queues = new Map<string, Promise<void>>();

export function replaceFile(file: string, data: () => string | Uint8Array, options?: { mode?: number }): Promise<void> {
  const before = queues.get(file) ?? Promise.resolve();
  const write = before
    .catch(() => undefined)
    .then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(`${file}.tmp`, data(), options?.mode === undefined ? undefined : { mode: options.mode });
      await fs.rename(`${file}.tmp`, file);
    });
  queues.set(file, write);
  const done = () => {
    if (queues.get(file) === write) queues.delete(file);
  };
  void write.then(done, done);
  return write;
}
