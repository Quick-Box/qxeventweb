import { createEffect, createSignal, on, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import AssignCardDialog from "~/components/AssignCardDialog";
import AutoPrintSwitch from "~/components/AutoPrintSwitch";
import CardDialog, { cardRowTarget, startDayTime, type CardTarget } from "~/components/CardDialog";
import { ResultStatusBadge } from "~/components/ResultStatusBadge";
import PrintNewDialog from "~/components/PrintNewDialog";
import { StageSelect } from "~/components/StageSelect";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { Table, type TableColumn } from "~/components/ui/table";
import { showToast } from "~/components/ui/toast";
import { useWsClient } from "~/context/WsClient";
import { applyRecChngToCards, cardReadout, type CardRow } from "~/lib/card";
import type { Listen } from "~/lib/emitter";
import type { EventConfig } from "~/lib/eventConfig";
import { createDebounced, createLiveRows, createThrottled, errorMessage } from "~/lib/reactive";
import { formatResultTime, isFinished, runStatus } from "~/lib/results";
import { compareOptional, fullName } from "~/lib/runnerEntry";
import type { EventRecord } from "~/schema/event-record-schema";
import type { RecChng } from "~/schema/rpc-sql-schema";
import { canAutoPrint, isReplica, useReceiptPrint } from "~/stores/receiptPrinter";

// Most changes are applied to the rows, the other ones reload the table at most once per this time.
const RELOAD_INTERVAL_MS = 1000;

// The run is updated by separate changes right after its card is read, so loading it waits for them.
const RUN_LOAD_DELAY_MS = 500;

/** Cards read out in the working stage, the last read first. */
export default function CardsTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
  eventRecord: () => EventRecord | undefined;
  workingStage: () => number | undefined;
  setWorkingStage: (stage: number) => void;
  onRecchng: Listen<RecChng>;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();

  const cards = createLiveRows({
    args: () => {
      const stage = props.workingStage();
      if (status() !== "Connected" || stage === undefined) return undefined;
      return { eventId: props.eventId, stage };
    },
    load: ({ eventId, stage }) => api.listRecentCards(eventId, stage),
  });
  // The rows stay shown during a reload, so those of another stage or event have to be dropped.
  createEffect(on(() => [props.eventId, props.workingStage()], () => cards.setRows([]), { defer: true }));

  const scheduleReload = createThrottled(cards.reload, RELOAD_INTERVAL_MS);

  const scheduleRunsLoad = createDebounced(async () => {
    const eventId = props.eventId;
    const stage = props.workingStage();
    const ids = cards.rows().filter(row => row.runMissing).map(row => row.id);
    if (stage === undefined || ids.length === 0) return;
    try {
      const loaded = new Map((await api.listRecentCards(eventId, stage, { ids })).map(row => [row.id, row]));
      // The IDs are unique in the event only.
      if (eventId === props.eventId) cards.setRows(rows => rows.map(row => loaded.get(row.id) ?? row));
    } catch (error) {
      console.error("Load runs of cards failed:", error);
      scheduleReload();
    }
  }, RUN_LOAD_DELAY_MS);

  props.onRecchng(recchng => {
    const stage = props.workingStage();
    if (stage === undefined) return;
    const { rows, reload } = applyRecChngToCards(cards.rows(), recchng, stage);
    const changed = rows !== cards.rows();
    cards.setRows(rows);
    // The rows being loaded may be older than the change and they would overwrite it.
    if (reload || changed && cards.loading()) scheduleReload();
    else if (changed && rows.some(row => row.runMissing)) scheduleRunsLoad();
  });

  const stageStart = () => {
    const stage = props.workingStage();
    return stage === undefined ? undefined : props.eventConfig().stages[stage - 1]?.stageStart;
  };

  /** Start and finish times as the card dialog shows them. */
  const times = (row: CardRow) => {
    const { start, lines } = cardReadout({ ...row, punches: [] }, startDayTime(row.run?.starttimems, stageStart()));
    return { start, finish: lines.find(line => line.finish)?.time };
  };
  const runner = (row: CardRow) => fullName(row.run?.lastname, row.run?.firstname);
  const runTime = (row: CardRow) => row.run && isFinished(row.run) ? row.run.timems : undefined;
  const cardStatus = (row: CardRow) => row.run && runStatus(row.run);

  const [cardTarget, setCardTarget] = createSignal<CardTarget | undefined>(undefined);
  const showCard = (row: CardRow) => setCardTarget(cardRowTarget(row, props.workingStage(), props.eventConfig()));

  // In Replica DB mode qxeventd makes the changes in the master DB in QuickEvent.
  const canAssign = () => ["Master", "Replica"].includes(props.eventRecord()?.db_mode ?? "") && status() === "Connected";
  const [assignedCard, setAssignedCard] = createSignal<CardRow | undefined>(undefined);
  const assignCard = (cardId: number) => {
    setAssignedCard(cards.rows().find(row => row.id === cardId));
    setCardTarget(undefined);
  };
  // The dialog searches the runs of the working stage, the card has to be from it.
  createEffect(on(() => [props.eventId, props.workingStage()], () => setAssignedCard(undefined), { defer: true }));

  const { markPrinted } = useReceiptPrint();
  const canPrintNew = () => canAutoPrint(props.eventRecord());
  const [printNewOpen, setPrintNewOpen] = createSignal(false);
  const onPrinted = (cardId: number) => {
    const stage = props.workingStage();
    if (stage === undefined || !canPrintNew()) return;
    markPrinted({ eventId: props.eventId, stage }, cardId)
      .catch(e => showToast({ title: "Mark card as printed error", description: errorMessage(e), variant: "destructive" }));
  };

  const columns: TableColumn<CardRow>[] = [
    {
      key: "siid",
      header: "SI",
      cell: row => row.siid,
      sortFn: (a, b) => a.siid - b.siid,
      width: "100px",
    },
    {
      key: "className",
      header: "Class",
      cell: row => row.className,
      sortFn: (a, b) => compareOptional(a.className || undefined, b.className || undefined),
      width: "100px",
    },
    {
      key: "runner",
      header: "Name",
      // A card without a run has the reason there instead. QuickEvent keeps it when the run is assigned by hand,
      // so it is not highlighted then.
      cell: row => (
        <>
          {runner(row)}
          <Show when={row.error}>
            <span class={`text-xs ${row.run ? "ml-2" : ""} ${row.run || row.runMissing ? "text-muted-foreground" : "text-error"}`}>{row.error}</span>
          </Show>
        </>
      ),
      sortFn: (a, b) => compareOptional(runner(a) || undefined, runner(b) || undefined),
    },
    {
      key: "registration",
      header: "Reg",
      cell: row => row.run?.registration ?? "",
      sortFn: (a, b) => compareOptional(a.run?.registration || undefined, b.run?.registration || undefined),
      width: "120px",
      hidden: "hidden sm:table-cell",
    },
    {
      key: "start",
      header: "Start",
      cell: row => times(row).start ?? "",
      sortFn: (a, b) => compareOptional(times(a).start, times(b).start),
      width: "100px",
      hidden: "hidden sm:table-cell",
    },
    {
      key: "finish",
      header: "Finish",
      cell: row => times(row).finish ?? "",
      sortFn: (a, b) => compareOptional(times(a).finish, times(b).finish),
      width: "100px",
    },
    {
      key: "timems",
      header: "Time",
      cell: row => {
        const time = runTime(row);
        return time === undefined ? "" : formatResultTime(time);
      },
      sortFn: (a, b) => compareOptional(runTime(a), runTime(b)),
      align: "right",
      width: "80px",
    },
    {
      key: "status",
      header: "Status",
      cell: row => <ResultStatusBadge status={cardStatus(row)} />,
      sortFn: (a, b) => compareOptional(cardStatus(a), cardStatus(b)),
      align: "center",
      width: "100px",
    },
    {
      key: "printed",
      header: "Printed",
      cell: row => row.printer === undefined ? "" : <span title="The receipt is printed">✓</span>,
      sortFn: (a, b) => Number(a.printer !== undefined) - Number(b.printer !== undefined),
      align: "center",
      width: "90px",
      hidden: "hidden sm:table-cell",
    },
  ];

  return (
    <div class="w-full space-y-4">
      <div class="flex items-center justify-between gap-4">
        <StageSelect
          stage={props.workingStage()}
          stageCount={props.eventConfig().stageCount}
          onChange={props.setWorkingStage}
          disabled={status() !== "Connected"}
        />
        <Show when={canPrintNew()}>
          <AutoPrintSwitch eventId={props.eventId} isReplica={isReplica(props.eventRecord())} />
        </Show>
        <HamburgerMenu
          items={[
            ...canPrintNew() ? [{
              label: "Print new receipts",
              onClick: () => setPrintNewOpen(true),
              disabled: props.workingStage() === undefined || status() !== "Connected",
            }] : [],
            {
              label: cards.loading() ? "Loading..." : "Refresh",
              onClick: cards.reload,
              disabled: cards.loading() || props.workingStage() === undefined || status() !== "Connected",
            },
          ]}
        />
      </div>

      <Show when={cards.error()}>
        <div class="text-red-600 p-2 border border-red-300 rounded bg-red-50">Load cards error: {cards.error()}</div>
      </Show>

      <div class="rounded-md table-border">
        <Table
          data={cards.rows()}
          columns={columns}
          // Live reloads keep the table shown.
          loading={cards.loading() && cards.rows().length === 0}
          emptyMessage="No cards found"
          variant="striped"
          sortable={true}
          globalFilter={true}
          onRowClick={showCard}
        />
      </div>

      <CardDialog
        eventId={props.eventId}
        target={cardTarget()}
        onClose={() => setCardTarget(undefined)}
        onPrinted={onPrinted}
        onAssign={canAssign() ? assignCard : undefined}
      />
      <AssignCardDialog
        eventId={props.eventId}
        stage={props.workingStage()}
        stageCount={props.eventConfig().stageCount}
        card={assignedCard()}
        onClose={() => setAssignedCard(undefined)}
      />
      <PrintNewDialog
        open={printNewOpen()}
        onClose={() => setPrintNewOpen(false)}
        eventId={props.eventId}
        stage={props.workingStage()}
        eventConfig={props.eventConfig}
      />
    </div>
  );
}
