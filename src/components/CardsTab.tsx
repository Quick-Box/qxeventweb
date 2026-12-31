import { createEffect, createSignal, on, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import CardDialog, { runCardTarget, startDayTime, type CardTarget } from "~/components/CardDialog";
import { ResultStatusBadge } from "~/components/ResultStatusBadge";
import { StageSelect } from "~/components/StageSelect";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { Table, type TableColumn } from "~/components/ui/table";
import { useWsClient } from "~/context/WsClient";
import { cardReadout, type CardRow } from "~/lib/card";
import type { Listen } from "~/lib/emitter";
import type { EventConfig } from "~/lib/eventConfig";
import { createLiveRows, createThrottled } from "~/lib/reactive";
import { normalizedRecChngRecord } from "~/lib/recChng";
import { formatResultTime, isFinished, RUN_FLAGS, runStatus } from "~/lib/results";
import { compareOptional, fullName } from "~/lib/runnerEntry";
import { SqlOperation, type RecChng } from "~/schema/rpc-sql-schema";

// Cards may be read in bursts, the table is reloaded at most once per this time.
const RELOAD_INTERVAL_MS = 1000;

/** Tables the shown cards are read from, except runs, see `RUN_COLUMNS`. */
const CARD_TABLES = ["cards", "competitors", "classes"];

/** Shown columns of runs, changes of the other ones don't matter. */
const RUN_COLUMNS = ["competitorid", "starttimems", "timems", ...RUN_FLAGS];

/** Cards read out in the working stage, the last read first. */
export default function CardsTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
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

  const isShownRunChange = (recchng: RecChng) => {
    if (recchng.table.toLowerCase() !== "runs" || recchng.op !== SqlOperation.Update) return false;
    const record = normalizedRecChngRecord(recchng) ?? {};
    return RUN_COLUMNS.some(column => column in record);
  };

  const scheduleReload = createThrottled(cards.reload, RELOAD_INTERVAL_MS);
  props.onRecchng(recchng => {
    if (CARD_TABLES.includes(recchng.table.toLowerCase()) || isShownRunChange(recchng)) scheduleReload();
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
  const showCard = (row: CardRow) => setCardTarget({
    ...runCardTarget(row.run ?? { id: undefined }, {
      className: row.className || undefined, stage: props.workingStage(), stageCount: props.eventConfig().stageCount, stageStart: stageStart(),
    }),
    cardId: row.id,
  });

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
      // A card without a run has the reason there instead.
      cell: row => (
        <>
          {runner(row)}
          <Show when={row.error}>
            <span class={`text-error text-xs ${row.run ? "ml-2" : ""}`}>{row.error}</span>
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
  ];

  return (
    <div class="w-full space-y-4">
      <div class="flex items-center justify-between">
        <StageSelect
          stage={props.workingStage()}
          stageCount={props.eventConfig().stageCount}
          onChange={props.setWorkingStage}
          disabled={status() !== "Connected"}
        />
        <HamburgerMenu
          items={[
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

      <CardDialog eventId={props.eventId} target={cardTarget()} onClose={() => setCardTarget(undefined)} />
    </div>
  );
}
