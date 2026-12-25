import { inflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fromChainPack, makeIMap, toChainPack } from "libshv-js";
import { describe, expect, it } from "vitest";
import { checkQbeData, deflate, parseMaxWrite, sha1, writeChunks } from "./pushDb";

const toArrayBuffer = (data: Uint8Array): ArrayBuffer => new Uint8Array(data).buffer;
const encode = (text: string) => toArrayBuffer(new TextEncoder().encode(text));

describe("parseMaxWrite", () => {
  it("parses the received stat", () => {
    expect(parseMaxWrite(fromChainPack(toChainPack(makeIMap({ 0: 0, 1: 0, 2: 4096, 5: 1000, 6: 2000 }))))).toBe(1000);
  });

  it("refuses a stat without usable maxWrite", () => {
    expect(() => parseMaxWrite(makeIMap({ 1: 0 }))).toThrow();
    expect(() => parseMaxWrite(makeIMap({ 1: 0, 5: 0 }))).toThrow();
  });
});

describe("checkQbeData", () => {
  it("accepts a SQLite database only", () => {
    expect(() => checkQbeData(encode("SQLite format 3\0data"))).not.toThrow();
    expect(() => checkQbeData(encode("<html></html>"))).toThrow("not a QuickEvent");
    expect(() => checkQbeData(new ArrayBuffer(0))).toThrow("not a QuickEvent");
  });
});

describe("deflate and sha1", () => {
  it("make what qxeventd expects", async () => {
    const data = encode("event database");
    expect(inflateSync(new Uint8Array(await deflate(data))).toString()).toBe("event database");
    expect(Buffer.from(await sha1(data)).toString("hex")).toBe(createHash("sha1").update("event database").digest("hex"));
  });
});

describe("writeChunks", () => {
  it("writes all the data in order", async () => {
    const data = toArrayBuffer(new Uint8Array(2500).map((_, i) => i));
    const chunks: ArrayBuffer[] = [];
    const offsets: number[] = [];
    const progress: number[] = [];
    await writeChunks(data, 1000, async (offset, chunk) => { offsets.push(offset); chunks.push(chunk); }, done => progress.push(done));
    expect(offsets).toEqual([0, 1000, 2000]);
    expect(progress).toEqual([0.4, 0.8, 1]);
    expect(await new Blob(chunks).arrayBuffer()).toEqual(data);
  });

  it("stops at the first error", async () => {
    let calls = 0;
    await expect(writeChunks(new ArrayBuffer(10), 1, async () => { calls++; throw new Error("failed"); })).rejects.toThrow("failed");
    expect(calls).toBe(1);
  });
});
