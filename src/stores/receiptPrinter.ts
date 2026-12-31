import { createEffect, createSignal, onCleanup } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { cardRowTarget, printCard } from "~/components/CardDialog";
import { showToast } from "~/components/ui/toast";
import type { CardRow } from "~/lib/card";
import type { Listen } from "~/lib/emitter";
import type { EventConfig } from "~/lib/eventConfig";
import { createReceiptQueue } from "~/lib/receiptQueue";
import type { EventRecord } from "~/schema/event-record-schema";
import type { RecChng } from "~/schema/rpc-sql-schema";

/**
 * ID of the event whose receipts are printed automatically, undefined when switched off. It is not persistent on purpose,
 * switching it on prints a test receipt, so the silent printing is verified after each page load.
 */
export const [autoPrintEvent, setAutoPrintEvent] = createSignal<number | undefined>(undefined);

/**
 * Receipts are printed in Master DB mode only, qxeventd saves the read card with its run and result at once there.
 * In the other modes the cards are processed by QuickEvent, which prints the receipts itself.
 */
export const canAutoPrint = (eventRecord: Pick<EventRecord, "db_mode"> | undefined): boolean => eventRecord?.db_mode === "Master";

/**
 * Prints receipts of the cards read in the current stage of the event, when it is switched on.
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
  const { eventConfig } = options;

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

  createReceiptQueue<CardRow>({
    enabled: () => autoPrintEvent() === options.eventId(),
    source: () => options.ready() && canAutoPrint(options.eventRecord()) ? { eventId: options.eventId(), stage: eventConfig.currentStage } : undefined,
    onRecchng: options.onRecchng,
    load: ({ eventId, stage }) => api.listRecentCards(eventId, stage),
    print: async ({ eventId, stage }, row) => {
      const [card, codes] = await Promise.all([
        api.getCard(eventId, row.id),
        // The card is printed unchecked when the course fails to load, as in the card dialog.
        row.run && api.listRunCourseCodes(eventId, row.run.id).catch(() => undefined),
      ]);
      // Deleted meanwhile.
      if (!card) return;
      await printCard(cardRowTarget(row, stage, eventConfig), card, codes);
    },
    onError: (message, card) => showToast({
      title: card ? `Receipt of card ${card.siid} not printed` : "Load cards to print error",
      description: message,
      variant: "destructive",
    }),
    onSkipped: count => showToast({
      title: "Receipts not printed",
      description: `${count} cards were read meanwhile, print their receipts in the Cards tab if needed.`,
      variant: "destructive",
    }),
  });
}
