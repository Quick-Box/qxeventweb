import { deflateSync } from "node:zlib";
import { fromChainPack, makeIMap, toChainPack } from "libshv-js";
import { describe, expect, it } from "vitest";
import { inflate, parseSnapshotStat, readChunks, snapshotFileTitle } from "./pullDb";

const toArrayBuffer = (data: Uint8Array): ArrayBuffer => new Uint8Array(data).buffer;

describe("parseSnapshotStat", () => {
  it("parses the received stat", () => {
    const stat = fromChainPack(toChainPack(makeIMap({ 0: 0, 1: 2500, 2: 4096, 5: 1000, 6: 2000, 7: 1500, 8: 1_797_000_000 })));
    expect(parseSnapshotStat(stat)).toEqual({ size: 2500, maxRead: 2000, ageMsec: 1500, generation: 1_797_000_000 });
  });

  it("refuses a stat without usable maxRead", () => {
    expect(() => parseSnapshotStat(makeIMap({ 0: 0, 1: 2500, 7: 0, 8: 1 }))).toThrow();
    expect(() => parseSnapshotStat(makeIMap({ 1: 2500, 6: 0, 7: 0, 8: 1 }))).toThrow();
  });
});

describe("readChunks", () => {
  it("reads until the end of the file, short chunks included", async () => {
    const file = toArrayBuffer(new Uint8Array(2500).map((_, i) => i));
    const progress: number[] = [];
    const chunks = await readChunks(
      { size: 2500, maxRead: 2000 },
      async (offset, size) => file.slice(offset, offset + Math.min(size, 1000)),
      done => progress.push(done),
    );
    expect(progress).toEqual([0.4, 0.8, 1]);
    expect(chunks.map(c => c.byteLength)).toEqual([1000, 1000, 500]);
    expect(await new Blob(chunks).arrayBuffer()).toEqual(file);
  });
});

describe("inflate", () => {
  const compressed = toArrayBuffer(deflateSync("event database"));

  it("decompresses zlib data split to chunks", async () => {
    const data = await inflate([compressed.slice(0, 5), compressed.slice(5)]);
    expect(new TextDecoder().decode(data)).toBe("event database");
  });

  it("refuses incomplete data", async () => {
    await expect(inflate([compressed.slice(0, -4)])).rejects.toThrow("corrupted");
  });
});

describe("snapshotFileTitle", () => {
  it("adds the local time of the snapshot", () => {
    expect(snapshotFileTitle("Cup", new Date(2026, 9, 31, 10, 5, 7))).toBe("Cup 2026-10-31 10-05-07");
  });
});
