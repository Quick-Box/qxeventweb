import { createEffect, createSignal, For, on, Show } from "solid-js";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { useQxEventApi } from "~/api/qxeventApi";
import { showToast } from "~/components/ui/toast";
import { ResultStatusBadge } from "~/components/ResultStatusBadge";
import { cardReadout, type CardRow, type ReadCard } from "~/lib/card";
import { cardPrintHtml } from "~/lib/cardPrint";
import type { EventConfig, StageConfig } from "~/lib/eventConfig";
import { printHtml } from "~/lib/printHtml";
import { errorMessage } from "~/lib/reactive";
import { fullName } from "~/lib/runnerEntry";
import type { StationCodes } from "~/lib/stationCodes";

/** The card to show, or the run to show the last card of. */
export type CardTarget = {
  /** The last card of the run is shown when undefined. */
  cardId?: number;
  /** Undefined for a card without a run, it is not checked against a course then. */
  runId: number | undefined;
  /** Shown in the title, e.g. the competitor's name. */
  title: string;
  className: string | undefined;
  /** Start in seconds since midnight, used when the card has no start punch. */
  runStart: number | undefined;
  /** Station codes of the run's stage, the card is checked with them. */
  stationCodes: StationCodes | undefined;
};

/** Seconds since midnight of the run's start, undefined without the start or the stage start. */
export function startDayTime(starttimems: number | undefined, stageStart: Date | undefined): number | undefined {
  if (starttimems === undefined || !stageStart) return undefined;
  const date = new Date(stageStart.getTime() + starttimems);
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

/** Card dialog target of a run in a table of a class in the stage, the stage is in the title with more stages. */
export function runCardTarget(
  run: { id: number | undefined; lastname?: string; firstname?: string; starttimems?: number },
  where: { className: string | undefined; stage: number | undefined; stageCount: number; stageConfig: StageConfig | undefined },
): CardTarget {
  return {
    runId: run.id,
    title: [fullName(run.lastname, run.firstname), where.stageCount > 1 && where.stage !== undefined ? `Stage ${where.stage}` : ""]
      .filter(t => t).join(", "),
    className: where.className,
    runStart: startDayTime(run.starttimems, where.stageConfig?.stageStart),
    stationCodes: where.stageConfig?.stationCodes,
  };
}

/** Card dialog target of a card read out in the stage. */
export function cardRowTarget(row: CardRow, stage: number | undefined, eventConfig: EventConfig): CardTarget {
  return {
    ...runCardTarget(row.run ?? { id: undefined }, {
      className: row.className || undefined, stage, stageCount: eventConfig.stageCount, stageConfig: eventConfig.stages[(stage ?? 0) - 1],
    }),
    cardId: row.id,
  };
}

const cardTitle = (target: CardTarget | undefined) => `Card${target?.title ? ` – ${target.title}` : ""}`;

/** Prints the receipt of the card, checked against the course when `courseCodes` are set. */
export function printCard(target: CardTarget, card: ReadCard, courseCodes: number[] | undefined): Promise<void> {
  const title = cardTitle(target);
  const html = cardPrintHtml({
    title,
    className: target.className,
    siid: card.siid,
    readout: cardReadout(card, target.runStart, courseCodes, target.stationCodes),
    footer: `Printed ${new Date().toLocaleString()}`,
  });
  return printHtml(html, title);
}

/** Readout of the SI card, open while `target` is set; the card is loaded on opening. */
export default function CardDialog(props: { eventId: number; target: CardTarget | undefined; onClose: () => void; onPrinted?: (cardId: number) => void; /** The card can be assigned to a runner when set. */ onAssign?: (cardId: number) => void }) {
  const api = useQxEventApi();
  const [card, setCard] = createSignal<ReadCard | undefined>(undefined);
  /** Codes of the run's course, the card is checked against them; undefined when they failed to load. */
  const [courseCodes, setCourseCodes] = createSignal<number[] | undefined>(undefined);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>(undefined);
  let request = 0;

  // The last target stays shown while the dialog is closing.
  const [shown, setShown] = createSignal<CardTarget | undefined>(undefined);

  createEffect(on(() => props.target, target => {
    if (!target) return;
    const { cardId, runId } = target;
    setShown(target);
    const req = ++request;
    setCard(undefined);
    setCourseCodes(undefined);
    setError(undefined);
    setLoading(true);
    // The card is shown unchecked when the course fails to load.
    const codes = runId === undefined ? undefined : api.listRunCourseCodes(props.eventId, runId).catch(() => undefined);
    const card = cardId !== undefined ? api.getCard(props.eventId, cardId)
      : runId !== undefined ? api.getRunCard(props.eventId, runId)
      : undefined;
    Promise.all([card, codes])
      .then(([result, codes]) => { if (req === request) { setCard(result); setCourseCodes(codes); } })
      .catch(e => { if (req === request) setError(errorMessage(e)); })
      .finally(() => { if (req === request) setLoading(false); });
  }));

  const title = () => cardTitle(shown());

  const print = async (card: ReadCard) => {
    const target = shown();
    if (!target) return;
    try {
      await printCard(target, card, courseCodes());
      props.onPrinted?.(card.id);
    } catch (error) {
      showToast({ title: "Print card error", description: errorMessage(error), variant: "destructive" });
    }
  };

  return (
    <Dialog open={props.target !== undefined} onOpenChange={(open) => { if (!open) props.onClose(); }}>
      <DialogContent class="max-w-md">
        <DialogHeader>
          <DialogTitle>{title()}</DialogTitle>
        </DialogHeader>
        <Show
          when={card()}
          fallback={
            <p class="text-sm text-muted-foreground">
              {loading() ? "Loading..." : error() ? `Load card error: ${error()}` : shown()?.cardId !== undefined ? "Card not found." : "No card read out for this run."}
            </p>
          }
        >
          {(card) => {
            const readout = () => cardReadout(card(), shown()?.runStart, courseCodes(), shown()?.stationCodes);
            return (
              <div class="space-y-2">
                <dl class="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
                  <Show when={shown()?.className}>
                    {(className) => <div class="flex gap-2"><dt class="text-muted-foreground">Class</dt><dd>{className()}</dd></div>}
                  </Show>
                  <div class="flex gap-2"><dt class="text-muted-foreground">SI</dt><dd>{card().siid}</dd></div>
                  <div class="flex gap-2"><dt class="text-muted-foreground">Check</dt><dd>{readout().check ?? "—"}</dd></div>
                  <div class="flex gap-2"><dt class="text-muted-foreground">Start</dt><dd>{readout().start ?? "—"}</dd></div>
                  <Show when={readout().courseOk !== undefined}>
                    <div class="flex gap-2">
                      <dt class="text-muted-foreground">Status</dt>
                      <dd title={readout().courseOk ? undefined : "Missing punch"}>
                        <ResultStatusBadge status={readout().courseOk ? "OK" : "MP"} />
                      </dd>
                    </div>
                  </Show>
                </dl>
                <div class="max-h-[60vh] overflow-y-auto pr-3 [scrollbar-gutter:stable]">
                  <table class="w-full text-sm tabular-nums">
                    <thead class="text-muted-foreground">
                      <tr>
                        <th class="text-left font-medium">#</th>
                        <th class="text-right font-medium">Code</th>
                        <th class="text-right font-medium">Time</th>
                        <th class="text-right font-medium">Elapsed</th>
                        <th class="text-right font-medium">Split</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={readout().lines}>
                        {(line) => (
                          <tr
                            class={line.finish ? "font-bold" : line.outOfOrder ? "text-muted-foreground" : line.missing ? "text-error font-bold" : line.extra ? "text-warn italic" : undefined}
                            title={line.outOfOrder ? "Course control out of order, it need not be punched" : line.missing ? "Course control not punched" : line.extra ? "Punch not on the course" : undefined}
                          >
                            <td>{line.label}</td>
                            <td class="text-right">{line.code ?? ""}</td>
                            <td class="text-right">{line.outOfOrder ? "not working" : line.missing ? "missing" : line.time ?? "—"}</td>
                            <td class="text-right">{line.elapsed ?? ""}</td>
                            <td class="text-right">{line.split ?? ""}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          }}
        </Show>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={props.onClose}>Close</Button>
          <Show when={props.onAssign && card()}>
            {(card) => <Button type="button" variant="outline" onClick={() => props.onAssign?.(card().id)}>Assign to runner</Button>}
          </Show>
          <Show when={card()}>
            {(card) => <Button type="button" onClick={() => print(card())}>Print</Button>}
          </Show>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
