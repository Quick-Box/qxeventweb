import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { RECENT_CARDS_LIMIT, type CardRow } from "~/lib/card";
import type { EventConfig } from "~/lib/eventConfig";
import { errorMessage } from "~/lib/reactive";
import { useReceiptPrint } from "~/stores/receiptPrinter";

/** Prints the receipts of the stage's cards not printed yet, like Print new in QuickEvent. */
export default function PrintNewDialog(props: {
  open: boolean;
  onClose: () => void;
  eventId: number;
  stage: number | undefined;
  eventConfig: () => EventConfig;
}) {
  const api = useQxEventApi();
  const { printReceipt } = useReceiptPrint();
  const [cards, setCards] = createSignal<CardRow[] | undefined>(undefined);
  const [done, setDone] = createSignal<number | undefined>(undefined);
  const [error, setError] = createSignal("");
  // Bumped by closing, it stops the printing.
  let request = 0;
  onCleanup(() => { ++request; });

  createEffect(on(() => props.open, open => {
    const req = ++request;
    if (!open || props.stage === undefined) return;
    setCards(undefined);
    setDone(undefined);
    setError("");
    api.listRecentCards(props.eventId, props.stage, { unprinted: true })
      .then(rows => { if (req === request) setCards(rows.reverse()); })
      .catch(e => { if (req === request) setError(errorMessage(e)); });
  }));

  const print = async () => {
    const req = request;
    const { eventId, stage } = props;
    if (stage === undefined) return;
    setDone(0);
    try {
      for (const card of cards() ?? []) {
        await printReceipt({ eventId, stage }, card, props.eventConfig());
        if (req !== request) return;
        setDone(n => (n ?? 0) + 1);
      }
      props.onClose();
    } catch (e) {
      if (req === request) setError(errorMessage(e));
    }
  };

  const count = () => cards()?.length ?? 0;

  return (
    <Dialog open={props.open} onOpenChange={(open) => { if (!open) props.onClose(); }}>
      <DialogContent class="max-w-md">
        <DialogHeader>
          <DialogTitle>Print new receipts</DialogTitle>
        </DialogHeader>
        <Show when={!error()} fallback={<p class="text-sm text-error">Print receipts error: {error()}</p>}>
          <p class="text-sm">
            {cards() === undefined ? "Loading..."
              : done() !== undefined ? `Printing ${done()} / ${count()}...`
              : count() === 0 ? "All the cards of the stage are printed."
              : `Cards not printed yet: ${count()}${count() === RECENT_CARDS_LIMIT ? ", only the last ones are listed" : ""}.`}
          </p>
        </Show>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={props.onClose}>{done() === undefined ? "Close" : "Stop"}</Button>
          <Button type="button" onClick={print} disabled={count() === 0 || done() !== undefined || !!error()}>Print</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
