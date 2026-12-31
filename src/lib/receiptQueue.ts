import { createEffect, createMemo, on, untrack } from "solid-js";
import type { Listen } from "~/lib/emitter";
import { normalizedRecChngRecord, num } from "~/lib/recChng";
import { errorMessage } from "~/lib/reactive";
import { SqlOperation, type RecChng } from "~/schema/rpc-sql-schema";

/** More cards than this read while the page was offline are not printed, nobody waits for their receipts anymore. */
export const MAX_MISSED_CARDS = 20;

/** Event and stage whose read cards are printed. */
export type ReceiptSource = { eventId: number; stage: number };

/**
 * Picks the cards to print, the oldest first, from the last cards of the stage.
 * @param last ID of the last handled card, undefined when there is none yet; the cards read so far are not printed then
 * @param isPrinted tells the cards printed by another browser
 * @returns the cards, the number of those left out because there are too many, and the new `last` when there is nothing to print
 */
export function cardsToPrint<C extends { id: number }>(cards: C[], last: number | undefined, isPrinted: (card: C) => boolean = () => false): { print: C[]; skipped: number; last: number } {
  const newest = cards.reduce((max, card) => Math.max(max, card.id), 0);
  // The newest card is older than the last handled one when cards were deleted or the event DB was replaced.
  if (last === undefined || newest <= last) return { print: [], skipped: 0, last: newest };
  const missed = cards.filter(card => card.id > last && !isPrinted(card)).sort((a, b) => a.id - b.id);
  if (missed.length === 0) return { print: [], skipped: 0, last: newest };
  return missed.length > MAX_MISSED_CARDS
    ? { print: [], skipped: missed.length, last: newest }
    : { print: missed, skipped: 0, last };
}

/**
 * Prints the receipts of the newly read cards one by one. The last handled card is remembered,
 * so the cards read during a disconnection are printed after it.
 * Has to be called in a reactive owner.
 */
export function createReceiptQueue<C extends { id: number }>(options: {
  /** Printing is switched on; the last handled cards are forgotten when it is not. */
  enabled: () => boolean;
  /** Undefined while the cards cannot be loaded or printed. */
  source: () => ReceiptSource | undefined;
  onRecchng: Listen<RecChng>;
  /** Last cards read out in the stage. */
  load: (source: ReceiptSource) => Promise<C[]>;
  /** The card is printed by another browser already. */
  isPrinted?: (card: C) => boolean;
  /** Also decides whether the card is not left to another browser. */
  print: (source: ReceiptSource, card: C) => Promise<void>;
  /** The card is undefined when the cards failed to load. */
  onError: (message: string, card?: C) => void;
  onSkipped: (count: number) => void;
}) {
  const enabled = createMemo(options.enabled);
  const source = createMemo(options.source, undefined, {
    equals: (a, b) => a?.eventId === b?.eventId && a?.stage === b?.stage,
  });

  /** ID of the last handled card by the event and stage. */
  const lastCards = new Map<string, number>();
  const key = (src: ReceiptSource) => `${src.eventId}/${src.stage}`;
  const setLast = (src: ReceiptSource, id: number) => { lastCards.set(key(src), id); };

  const isCurrent = (src: ReceiptSource) => untrack(enabled) && untrack(source) === src;

  const printNew = async () => {
    const src = untrack(source);
    if (!src || !untrack(enabled)) return;
    let cards: C[];
    try {
      cards = await options.load(src);
    } catch (e) {
      // It is tried again after the reconnect or with the next card.
      if (isCurrent(src)) options.onError(errorMessage(e));
      return;
    }
    if (!isCurrent(src)) return;
    const { print, skipped, last } = cardsToPrint(cards, lastCards.get(key(src)), options.isPrinted);
    setLast(src, last);
    if (skipped > 0) options.onSkipped(skipped);
    for (const card of print) {
      if (!isCurrent(src)) return;
      try {
        await options.print(src, card);
      } catch (e) {
        // Disconnected meanwhile, the card is printed after the reconnect.
        if (!isCurrent(src)) return;
        // A card that cannot be printed must not block the next ones.
        options.onError(errorMessage(e), card);
      }
      // Also when disconnected meanwhile, the card is printed already.
      if (untrack(enabled)) setLast(src, card.id);
    }
  };

  let running = false;
  let again = false;
  const run = async () => {
    again = true;
    if (running) return;
    running = true;
    try {
      while (again) {
        again = false;
        await printNew();
      }
    } finally {
      running = false;
    }
  };

  createEffect(() => { if (!enabled()) lastCards.clear(); });
  createEffect(on([enabled, source], ([isEnabled, src]) => { if (isEnabled && src) void run(); }));

  options.onRecchng(recchng => {
    const src = untrack(source);
    const { id, op } = recchng;
    if (!src || !untrack(enabled) || recchng.table.toLowerCase() !== "cards" || typeof id !== "number") return;
    const last = lastCards.get(key(src));
    if (op === SqlOperation.Delete) {
      // SQLite gives the ID of the deleted last card to the next one.
      if (id === last) setLast(src, id - 1);
    } else if (op === SqlOperation.Insert && num(normalizedRecChngRecord(recchng)?.stageid) === src.stage) {
      // The first load is not finished yet, it must not take this card for an old one.
      if (last === undefined) setLast(src, id - 1);
      void run();
    }
  });
}
