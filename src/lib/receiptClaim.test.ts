import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimWait, printClaimed, type CardMark } from "./receiptClaim";

/** Card in a DB shared by the printers. */
function card(printer?: number) {
  const db = { printer };
  const mark: CardMark = {
    set: async (value, expected) => {
      if (db.printer !== expected) throw new Error("changed in the meantime");
      db.printer = value;
    },
    read: async () => ({ ...db }),
    isClaimedHere: () => false,
  };
  return { db, mark };
}

describe("claimWait", () => {
  it("lets the printer resting longer go first", () => {
    expect(claimWait(undefined)).toBe(0);
    expect(claimWait(0)).toBeGreaterThan(claimWait(2000));
    expect(claimWait(2000)).toBeGreaterThan(claimWait(5000));
    expect(claimWait(60_000)).toBe(0);
  });
});

describe("printClaimed", () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 }); });
  afterEach(() => { vi.useRealTimers(); });

  it("prints the card by one of the printers only", async () => {
    const { db, mark } = card();
    const print = vi.fn(async () => {});
    expect(await Promise.all([printClaimed(mark, 1, print), printClaimed(mark, 2, print)])).toEqual([true, false]);
    expect(print).toHaveBeenCalledTimes(1);
    expect(db.printer).toBe(1);
  });

  it("prints a card claimed by a call whose response was lost", async () => {
    const { db, mark } = card();
    const print = vi.fn(async () => {});
    const lost: CardMark = { ...mark, set: async (...args) => { await mark.set(...args); throw new Error("timeout"); } };
    expect(await printClaimed(lost, 1, print)).toBe(true);
    expect([print.mock.calls.length, db.printer]).toEqual([1, 1]);
  });

  it("waits for the mark of another printer to get to the replica", async () => {
    const { mark } = card(2);
    const print = vi.fn(async () => {});
    const read = vi.fn(mark.read).mockResolvedValueOnce({}).mockResolvedValueOnce({});
    expect(await printClaimed({ ...mark, read }, 1, print)).toBe(false);
    expect(read).toHaveBeenCalledTimes(3);
    expect(print).not.toHaveBeenCalled();
  });

  it("does not print again a card printed by this window", async () => {
    const { mark } = card(1);
    const print = vi.fn(async () => {});
    expect(await printClaimed({ ...mark, isClaimedHere: () => true }, 1, print)).toBe(false);
    expect(print).not.toHaveBeenCalled();
  });

  it("does not print when the claim fails", async () => {
    const { mark } = card();
    const print = vi.fn(async () => {});
    await expect(printClaimed({ ...mark, set: async () => { throw new Error("denied"); } }, 1, print)).rejects.toThrow("denied");
    expect(await printClaimed({ set: async () => { throw new Error("no record"); }, read: async () => undefined, isClaimedHere: () => false }, 1, print)).toBe(false);
    expect(print).not.toHaveBeenCalled();
  });

  it("removes the mark when the printing fails", async () => {
    const { db, mark } = card();
    await expect(printClaimed(mark, 1, async () => { throw new Error("no printer"); })).rejects.toThrow("no printer");
    expect(db.printer).toBeUndefined();
  });
});
