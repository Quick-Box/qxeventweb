/** A printer that has not printed for this long takes a card at once. */
const REST_MS = 10_000;
/** How long the printer that has just printed leaves the next card to the others. */
const MAX_WAIT_MS = 1000;

/**
 * Time to wait before claiming a card, so the receipts are spread among the browsers printing them: the one that printed
 * last waits the longest. It is shorter than printing of a receipt, so a single printer is not slowed down.
 * @param sinceLastMs time since this browser printed the last receipt, undefined when it has not printed any
 */
export function claimWait(sinceLastMs: number | undefined): number {
  return sinceLastMs === undefined ? 0 : Math.max(0, Math.round(MAX_WAIT_MS * (1 - sinceLastMs / REST_MS)));
}

/** Card in the DB with the mark of its printer, see `printClaimed`. */
export type CardMark = {
  /** Sets the printer of the card, fails when it is not `expected` anymore. */
  set: (printer: number | undefined, expected: number | undefined) => Promise<void>;
  /** Undefined when the card does not exist. */
  read: () => Promise<{ printer?: number } | undefined>;
  /** This window knows that it claimed the card already, e.g. by the automatic printing. */
  isClaimedHere: () => boolean;
};

// The mark gets to the event DB in qxeventd with a delay in Replica DB mode, so it is waited for.
const READ_COUNT = 7;
const READ_INTERVAL_MS = 300;

/** Marks the card as printed by `printer`. @returns false when it is printed already or deleted */
export async function claimCard(mark: CardMark, printer: number): Promise<boolean> {
  try {
    await mark.set(printer, undefined);
    return true;
  } catch (error) {
    // The claim is refused, or its response is lost and the card is ours, unless we know about it.
    for (let i = 0; i < READ_COUNT; i++) {
      if (i > 0) await new Promise(resolve => setTimeout(resolve, READ_INTERVAL_MS));
      const card = await mark.read();
      if (!card) return false;
      if (card.printer !== undefined) return card.printer === printer && !mark.isClaimedHere();
    }
    throw error;
  }
}

/**
 * Prints the receipt of the card, unless it is printed already, also by another browser. The card is marked before the printing,
 * so it is not printed twice, and the mark is removed when the printing fails.
 * @returns false when it is not printed
 */
export async function printClaimed(mark: CardMark, printer: number, print: () => Promise<void>): Promise<boolean> {
  if (!await claimCard(mark, printer)) return false;
  try {
    await print();
  } catch (error) {
    await mark.set(undefined, printer).catch(e => console.error("Remove the mark of a card not printed failed:", e));
    throw error;
  }
  return true;
}
