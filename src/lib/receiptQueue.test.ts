import { describe, expect, it, vi } from "vitest";
import { createRoot, createSignal } from "solid-js";
import { createEmitter } from "./emitter";
import { cardsToPrint, createReceiptQueue, MAX_MISSED_CARDS, type ReceiptSource } from "./receiptQueue";
import { SqlOperation, type RecChng } from "~/schema/rpc-sql-schema";

const ids = (...list: number[]) => list.map(id => ({ id }));

describe("cardsToPrint", () => {
  it("prints nothing of the cards read before", () => {
    expect(cardsToPrint(ids(3, 2, 1), undefined)).toEqual({ print: [], skipped: 0, last: 3 });
    expect(cardsToPrint([], undefined)).toEqual({ print: [], skipped: 0, last: 0 });
  });
  it("prints the newer cards from the oldest one", () => {
    expect(cardsToPrint(ids(5, 4, 3), 3).print).toEqual(ids(4, 5));
  });
  it("leaves out the cards printed by another browser", () => {
    const isPrinted = ({ id }: { id: number }) => id !== 4;
    expect(cardsToPrint(ids(5, 4, 3), 2, isPrinted).print).toEqual(ids(4));
    expect(cardsToPrint(ids(6, 5), 4, isPrinted)).toEqual({ print: [], skipped: 0, last: 6 });
  });
  it("starts again when the IDs went back", () => {
    expect(cardsToPrint(ids(2, 1), 50)).toEqual({ print: [], skipped: 0, last: 2 });
  });
  it("skips too many missed cards", () => {
    const cards = Array.from({ length: MAX_MISSED_CARDS + 1 }, (_, i) => ({ id: i + 1 }));
    expect(cardsToPrint(cards, 0)).toEqual({ print: [], skipped: MAX_MISSED_CARDS + 1, last: MAX_MISSED_CARDS + 1 });
  });
});

describe("createReceiptQueue", () => {
  const flush = () => new Promise(r => setTimeout(r, 10));

  function setup(db: { id: number }[]) {
    const recchng = createEmitter<RecChng>();
    const [enabled, setEnabled] = createSignal(true);
    const [source, setSource] = createSignal<ReceiptSource | undefined>({ eventId: 1, stage: 1 });
    const printed: number[] = [];
    const print = vi.fn(async (_: ReceiptSource, card: { id: number }) => { printed.push(card.id); });
    const onError = vi.fn();
    createRoot(() => {
      createReceiptQueue({
        enabled, source, onRecchng: recchng.listen, load: async () => [...db], print, onError, onSkipped: vi.fn(),
      });
    });
    const read = (id: number, stageId = 1) => {
      db.push({ id });
      recchng.emit({ table: "cards", id, op: SqlOperation.Insert, record: { stageId } } as RecChng);
    };
    const remove = (id: number) => {
      db.splice(db.findIndex(card => card.id === id), 1);
      recchng.emit({ table: "cards", id, op: SqlOperation.Delete } as RecChng);
    };
    return { recchng, setEnabled, setSource, printed, print, onError, read, remove };
  }

  it("prints each new card once", async () => {
    const q = setup(ids(1, 2));
    await flush();
    q.read(3);
    q.read(4);
    await flush();
    q.read(5);
    await flush();
    expect(q.printed).toEqual([3, 4, 5]);
  });

  it("prints a card read before the first load ends", async () => {
    const q = setup(ids(1, 2));
    q.read(3);
    await flush();
    expect(q.printed).toEqual([3]);
  });

  it("prints the cards read during a disconnection", async () => {
    const q = setup(ids(1));
    await flush();
    q.setSource(undefined);
    q.read(2);
    await flush();
    expect(q.printed).toEqual([]);
    q.setSource({ eventId: 1, stage: 1 });
    await flush();
    expect(q.printed).toEqual([2]);
  });

  it("does not print the cards read while switched off", async () => {
    const q = setup(ids(1));
    await flush();
    q.setEnabled(false);
    q.read(2);
    await flush();
    q.setEnabled(true);
    await flush();
    q.read(3);
    await flush();
    expect(q.printed).toEqual([3]);
  });

  it("goes on after a card that failed, retries one interrupted by a disconnection", async () => {
    const q = setup([]);
    await flush();
    q.print.mockRejectedValueOnce(new Error("bad punches"));
    q.read(1);
    q.read(2);
    await flush();
    expect(q.printed).toEqual([2]);
    expect(q.onError).toHaveBeenCalledWith("bad punches", { id: 1 });
    q.print.mockImplementationOnce(async () => { q.setSource(undefined); throw new Error("disconnected"); });
    q.read(3);
    await flush();
    q.setSource({ eventId: 1, stage: 1 });
    await flush();
    expect(q.printed).toEqual([2, 3]);
    expect(q.onError).toHaveBeenCalledTimes(1);
  });

  it("prints a card with the ID of a deleted one", async () => {
    const q = setup(ids(1));
    await flush();
    q.read(2);
    await flush();
    q.remove(2);
    q.read(2);
    await flush();
    expect(q.printed).toEqual([2, 2]);
  });
});
