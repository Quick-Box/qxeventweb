import { createEffect, createSignal, on, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { SearchCombobox } from "~/components/SearchCombobox";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { showToast } from "~/components/ui/toast";
import type { CardRow } from "~/lib/card";
import { errorMessage } from "~/lib/reactive";
import { isFinished } from "~/lib/results";
import { fullName } from "~/lib/runnerEntry";
import type { FoundRun } from "~/lib/runs";

/** Assigns the card to a runner found in the start list of the stage, open while `card` is set. */
export default function AssignCardDialog(props: {
  eventId: number;
  /** Stage the card was read in. */
  stage: number | undefined;
  stageCount: number;
  card: CardRow | undefined;
  onClose: () => void;
}) {
  const api = useQxEventApi();
  const [run, setRun] = createSignal<FoundRun | undefined>(undefined);
  const [useSiInNextStages, setUseSiInNextStages] = createSignal(false);
  const [saving, setSaving] = createSignal(false);

  // The last card stays shown while the dialog is closing.
  const [shown, setShown] = createSignal<CardRow | undefined>(undefined);
  createEffect(on(() => props.card, card => {
    if (!card) return;
    setShown(card);
    setRun(undefined);
    setUseSiInNextStages(false);
  }));

  const hasNextStages = () => props.stage !== undefined && props.stage < props.stageCount;
  const previousRun = () => {
    const previous = shown()?.run;
    return previous && previous.id !== run()?.id ? previous : undefined;
  };

  const assign = async () => {
    const card = props.card;
    const target = run();
    if (!card || !target || saving()) return;
    setSaving(true);
    try {
      await api.assignCard(props.eventId, card.id, target.id, hasNextStages() && useSiInNextStages());
      showToast({ title: `Card ${card.siid} assigned to ${fullName(target.lastname, target.firstname)}` });
      // Another card may be opened meanwhile.
      if (props.card?.id === card.id) props.onClose();
    } catch (error) {
      showToast({ title: "Assign card error", description: errorMessage(error), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={props.card !== undefined} onOpenChange={(open) => { if (!open) props.onClose(); }}>
      <DialogContent class="max-w-md">
        <DialogHeader>
          <DialogTitle>Assign card {shown()?.siid} to runner</DialogTitle>
        </DialogHeader>
        {/* High enough for the list of the found runners, the dialog would scroll otherwise. */}
        <div class="min-h-84 space-y-4">
          <SearchCombobox<FoundRun>
            label="Find in start list"
            placeholder="Name, registration, class or SI"
            emptyMessage="No runner found in this stage"
            disabled={saving()}
            search={async text => props.stage === undefined ? [] : api.searchRuns(props.eventId, props.stage, text)}
            onSelect={setRun}
          >
            {(found) => (
              <>
                <span class="min-w-0 flex-1 truncate font-medium">{fullName(found.lastname, found.firstname)}</span>
                <span>{found.className}</span>
                <span>{found.registration}</span>
                <span class="w-16 text-right">{found.siid || ""}</span>
              </>
            )}
          </SearchCombobox>

          <Show when={run()} fallback={<p class="text-sm text-muted-foreground">No runner selected.</p>}>
            {(run) => (
              <div class="space-y-2 text-sm">
                <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  <dt class="text-muted-foreground">Runner</dt>
                  <dd class="font-medium">{fullName(run().lastname, run().firstname)}</dd>
                  <dt class="text-muted-foreground">Registration</dt>
                  <dd>{run().registration || "—"}</dd>
                  <dt class="text-muted-foreground">Class</dt>
                  <dd>{run().className || "—"}</dd>
                  <dt class="text-muted-foreground">SI</dt>
                  <dd>{run().siid || "—"}{run().siid !== shown()?.siid ? ` → ${shown()?.siid}` : ""}</dd>
                </dl>
                <Show when={!run().isrunning}>
                  <p class="text-warn">The runner is not running in this stage, they will be set as running.</p>
                </Show>
                <Show when={isFinished(run()) || run().finishtimems}>
                  <p class="text-warn">The runner has a result already, it will be replaced by the one from this card.</p>
                </Show>
              </div>
            )}
          </Show>
          <Show when={previousRun()}>
            {(previous) => (
              <p class="text-sm text-warn">
                The card is assigned to {fullName(previous().lastname, previous().firstname)} now, their result will not be cleared.
              </p>
            )}
          </Show>

          <Show when={hasNextStages()}>
            <label class="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={useSiInNextStages()}
                onChange={(e) => setUseSiInNextStages(e.currentTarget.checked)}
                disabled={saving()}
              />
              Use SI also in next stages
            </label>
          </Show>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={props.onClose}>Cancel</Button>
          <Button type="button" onClick={assign} disabled={!run() || saving()}>{saving() ? "Assigning..." : "Assign"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
