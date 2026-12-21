import { integer, minValue, number, object, parse, pipe } from "valibot";

/** Keys of the `stat` result, see https://silicon-heaven.github.io/shv-doc/rpcmethods/file.html */
const STAT_SIZE = 1;
const STAT_MAX_READ = 6;
/** Added by qxeventd `pullDb` */
const STAT_SNAPSHOT_AGE_MSEC = 7;
const STAT_SNAPSHOT_GENERATION = 8;

const SnapshotStatSchema = object({
  [STAT_SIZE]: pipe(number(), integer(), minValue(0)),
  [STAT_MAX_READ]: pipe(number(), integer(), minValue(1)),
  [STAT_SNAPSHOT_AGE_MSEC]: pipe(number(), minValue(0)),
  [STAT_SNAPSHOT_GENERATION]: pipe(number(), integer()),
});

export type FileStat = {
  size: number;
  /** The most bytes the file node returns from a single `read`. */
  maxRead: number;
};

export type SnapshotStat = FileStat & {
  ageMsec: number;
  /** Changes when the snapshot is replaced by a newer one. */
  generation: number;
};

/** Parses the `stat` result of the `pullDb` file node. */
export function parseSnapshotStat(value: unknown): SnapshotStat {
  const stat = parse(SnapshotStatSchema, value);
  return {
    size: stat[STAT_SIZE],
    maxRead: stat[STAT_MAX_READ],
    ageMsec: stat[STAT_SNAPSHOT_AGE_MSEC],
    generation: stat[STAT_SNAPSHOT_GENERATION],
  };
}

/**
 * Reads a remote file from its beginning until `read` returns an empty chunk, that is the end of the file.
 * @param onProgress called after each chunk with the downloaded part of the file, 0 to 1
 */
export async function readChunks(
  { size, maxRead }: FileStat,
  read: (offset: number, size: number) => Promise<ArrayBuffer>,
  onProgress?: (done: number) => void,
): Promise<ArrayBuffer[]> {
  const chunks: ArrayBuffer[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await read(offset, maxRead);
    if (chunk.byteLength === 0) return chunks;
    chunks.push(chunk);
    offset += chunk.byteLength;
    onProgress?.(size > 0 ? Math.min(offset / size, 1) : 1);
  }
}

/** Decompresses zlib data, throws when they are incomplete or their checksum does not match. */
export async function inflate(chunks: ArrayBuffer[]): Promise<ArrayBuffer> {
  try {
    return await new Response(new Blob(chunks).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  } catch (error) {
    throw new Error("The downloaded data are corrupted, try it again", { cause: error });
  }
}

/** Name of the downloaded file without the extension, with the local time of the snapshot, e.g. `Cup 2026-10-31 10-05-07`. */
export function snapshotFileTitle(eventName: string, created: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  const date = [created.getFullYear(), pad(created.getMonth() + 1), pad(created.getDate())].join("-");
  const time = [created.getHours(), created.getMinutes(), created.getSeconds()].map(pad).join("-");
  return `${eventName} ${date} ${time}`;
}
