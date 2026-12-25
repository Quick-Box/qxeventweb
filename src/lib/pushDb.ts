import { integer, minValue, number, object, parse, pipe } from "valibot";

/** Key of the `stat` result, see https://silicon-heaven.github.io/shv-doc/rpcmethods/file.html */
const STAT_MAX_WRITE = 5;

const PushStatSchema = object({
  [STAT_MAX_WRITE]: pipe(number(), integer(), minValue(1)),
});

/** Parses the `stat` result of the `pushDb` file node, @returns the most bytes it accepts in a single `write`. */
export function parseMaxWrite(value: unknown): number {
  return parse(PushStatSchema, value)[STAT_MAX_WRITE];
}

/** Every SQLite 3 database file begins with it. */
const SQLITE_HEADER = "SQLite format 3\0";

/** Throws when the data are not a SQLite database, whether it is an event one is checked by qxeventd. */
export function checkQbeData(data: ArrayBuffer): void {
  const header = new TextDecoder("latin1").decode(data.slice(0, SQLITE_HEADER.length));
  if (header !== SQLITE_HEADER) throw new Error("The file is not a QuickEvent *.qbe file");
}

/** Compresses data to the zlib format. */
export async function deflate(data: ArrayBuffer): Promise<ArrayBuffer> {
  return new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
}

export async function sha1(data: ArrayBuffer): Promise<ArrayBuffer> {
  // Browsers provide it on HTTPS and localhost only
  if (!globalThis.crypto?.subtle) throw new Error("A secure connection (HTTPS) is required");
  return crypto.subtle.digest("SHA-1", data);
}

/**
 * Writes data to a remote file from its beginning.
 * @param onProgress called after each chunk with the uploaded part of the data, 0 to 1
 */
export async function writeChunks(
  data: ArrayBuffer,
  maxWrite: number,
  write: (offset: number, chunk: ArrayBuffer) => Promise<unknown>,
  onProgress?: (done: number) => void,
): Promise<void> {
  for (let offset = 0; offset < data.byteLength; offset += maxWrite) {
    await write(offset, data.slice(offset, offset + maxWrite));
    onProgress?.(Math.min((offset + maxWrite) / data.byteLength, 1));
  }
}
