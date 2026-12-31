import { createEffect, createSignal, onCleanup } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { cardRowTarget, printCard } from "~/components/CardDialog";
import { showToast } from "~/components/ui/toast";
import type { CardRow } from "~/lib/card";
import type { Listen } from "~/lib/emitter";
import type { EventConfig } from "~/lib/eventConfig";
import { claimCard, claimWait, printClaimed, type CardMark } from "~/lib/receiptClaim";
import { createReceiptQueue, type ReceiptSource } from "~/lib/receiptQueue";
import type { EventRecord } from "~/schema/event-record-schema";
import type { RecChng } from "~/schema/rpc-sql-schema";

/**
 * ID of the event whose receipts are printed automatically, undefined when switched off. It is not persistent on purpose,
 * switching it on prints a test receipt, so the silent printing is verified after each page load.
 */
export const [autoPrintEvent, setAutoPrintEvent] = createSignal<number | undefined>(undefined);

/** The printed cards are marked in the event DB, it can be changed in these modes only, in QuickEvent in the Replica one. */
export const canAutoPrint = (eventRecord: Pick<EventRecord, "db_mode"> | undefined): boolean => eventRecord?.db_mode === "Master" || isReplica(eventRecord);

/** QuickEvent processes the cards and it can print the receipts too. */
export const isReplica = (eventRecord: Pick<EventRecord, "db_mode"> | undefined): boolean => eventRecord?.db_mode === "Replica";

// QuickEvent saves the card first and it assigns the run as the last change, when the result is complete.
const RUN_WAIT_MS = 2000;
const RUN_CHECK_INTERVAL_MS = 200;

/** Marks the cards printed by this window in `cards.printerConnectionId`, as the DB connection ID does in QuickEvent. */
const PRINTER_ID = 1 + Math.floor(Math.random() * 0x7ffffffe);

/** Cards marked by this window, `event/card`. */
const claimedHere = new Set<string>();
const cardKey = (eventId: number, cardId: number) => `${eventId}/${cardId}`;

/** Printing of receipts by more browsers, each card is printed by one of them. See `canAutoPrint`. Has to be called in a component. */
export function useReceiptPrint() {
  const api = useQxEventApi();

  const cardMark = ({ eventId, stage }: ReceiptSource, cardId: number): CardMark => ({
    set: async (printer, expected) => {
      await api.setCardPrinter(eventId, cardId, printer, expected);
      if (printer !== undefined) claimedHere.add(cardKey(eventId, cardId));
    },
    read: async () => (await api.listRecentCards(eventId, stage, { ids: [cardId] }))[0],
    isClaimedHere: () => claimedHere.has(cardKey(eventId, cardId)),
  });

  return {
    /** Prints the receipt, unless it is printed already, also by another browser. @returns false when it is not printed */
    printReceipt: async (source: ReceiptSource, row: CardRow, eventConfig: EventConfig, waitMs = 0): Promise<boolean> => {
      // Everything is loaded before the card is claimed, so a disconnection cannot leave it marked and not printed.
      const [card, codes] = await Promise.all([
        api.getCard(source.eventId, row.id),
        // The card is printed unchecked when the course fails to load, as in the card dialog.
        row.run && api.listRunCourseCodes(source.eventId, row.run.id).catch(() => undefined),
        new Promise(resolve => setTimeout(resolve, waitMs)),
      ]);
      // Deleted meanwhile.
      if (!card) return false;
      return printClaimed(cardMark(source, row.id), PRINTER_ID, () => {
        // The mark may be set by a claim whose response was lost.
        claimedHere.add(cardKey(source.eventId, row.id));
        return printCard(cardRowTarget(row, source.stage, eventConfig), card, codes);
      });
    },

    /** Marks a card printed by hand, it may be printed already. */
    markPrinted: async (source: ReceiptSource, cardId: number): Promise<void> => {
      await claimCard(cardMark(source, cardId), PRINTER_ID);
    },
  };
}

/**
 * Prints receipts of the cards read in the current stage of the event, when it is switched on.
 * They can be printed by more browsers, the cards are divided among them.
 * Has to be called in a component.
 */
export function createReceiptPrinter(options: {
  eventId: () => number;
  /** The event is loaded and connected. */
  ready: () => boolean;
  eventConfig: EventConfig;
  eventRecord: () => EventRecord | undefined;
  onRecchng: Listen<RecChng>;
}) {
  const api = useQxEventApi();
  const { printReceipt } = useReceiptPrint();
  const { eventConfig } = options;
  let lastPrint: number | undefined;

  // Switched off when the event is left.
  createEffect(() => {
    options.eventId();
    onCleanup(() => setAutoPrintEvent(undefined));
  });

  // Switched off when the DB mode changes, the record is undefined only while the event is being loaded.
  createEffect(() => {
    const record = options.eventRecord();
    if (record && !canAutoPrint(record)) setAutoPrintEvent(undefined);
  });

  /** The card with its run, or without it when none is assigned in time. */
  const waitForRun = async ({ eventId, stage }: ReceiptSource, row: CardRow): Promise<CardRow> => {
    const end = Date.now() + RUN_WAIT_MS;
    while (!row.run && Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve, RUN_CHECK_INTERVAL_MS));
      row = (await api.listRecentCards(eventId, stage, { ids: [row.id] }))[0] ?? row;
    }
    return row;
  };

  createReceiptQueue<CardRow>({
    enabled: () => autoPrintEvent() === options.eventId(),
    source: () => options.ready() && canAutoPrint(options.eventRecord()) ? { eventId: options.eventId(), stage: eventConfig.currentStage } : undefined,
    onRecchng: options.onRecchng,
    load: ({ eventId, stage }) => api.listRecentCards(eventId, stage),
    // A card marked by this window is not printed yet, when the response to the claim was lost.
    isPrinted: row => row.printer !== undefined && row.printer !== PRINTER_ID,
    print: async (source, row) => {
      if (isReplica(options.eventRecord())) row = await waitForRun(source, row);
      const wait = claimWait(lastPrint === undefined ? undefined : Date.now() - lastPrint);
      if (await printReceipt(source, row, eventConfig, wait)) lastPrint = Date.now();
    },
    onError: (message, card) => showToast({
      title: card ? `Receipt of card ${card.siid} not printed` : "Load cards to print error",
      description: message,
      variant: "destructive",
    }),
    onSkipped: count => showToast({
      title: "Receipts not printed",
      description: `${count} cards were read meanwhile, print them by Print new receipts in the Cards tab if needed.`,
      variant: "destructive",
    }),
  });
}
