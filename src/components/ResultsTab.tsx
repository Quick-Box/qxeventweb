import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { useWsClient } from "~/context/WsClient";
import { useQxEventApi } from "~/api/qxeventApi";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { Table, type TableColumn } from "~/components/ui/table";
import { ClassSelector } from "~/components/ClassSelector";
import { StageSelect } from "~/components/StageSelect";
import PrintResultsDialog from "~/components/PrintResultsDialog";
import { ResultStatusBadge } from "~/components/ResultStatusBadge";
import CardDialog, { runCardTarget, type CardTarget } from "~/components/CardDialog";
import type { ClassDef } from "~/lib/classDef";
import { createDebounced, createLiveRows } from "~/lib/reactive";
import { formatStartTime, fullName } from "~/lib/runnerEntry";
import { applyRecChngToResults, bestTimems, formatLoss, formatResultTime, isFinished, isOnCourse, resultStatus, type ResultRow } from "~/lib/results";
import { eventDate, eventName, type EventConfig } from "~/lib/eventConfig";
import type { EventRecord } from "~/schema/event-record-schema";
import type { RecChng } from "~/schema/rpc-sql-schema";
import type { Listen } from "~/lib/emitter";

// A new competitor's runs arrive as separate inserts followed by updates, so the reload waits for them.
const RESULTS_RELOAD_DELAY_MS = 1000;

export default function ResultsTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
  eventRecord: () => EventRecord | undefined;
  currentStage: () => number | undefined;
  onRecchng: Listen<RecChng>;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();

  const [classDef, setClassDef] = createSignal<ClassDef | undefined>(undefined);
  // Classes are loaded again on stage change or reconnect, the memo avoids reloading the rows when the class stays the same.
  const classId = createMemo(() => classDef()?.id);

  // Stage chosen by the user, the current stage until then or when the chosen one no longer exists.
  const [selectedStage, setSelectedStage] = createSignal<number | undefined>(undefined);
  const stage = () => {
    const s = selectedStage();
    return s !== undefined && s <= props.eventConfig().stageCount ? s : props.currentStage();
  };
  const live = createLiveRows({
    args: () => {
      const s = stage();
      const id = classId();
      if (status() !== "Connected" || s === undefined || id === undefined) return undefined;
      return { eventId: props.eventId, classId: id, stage: s };
    },
    load: ({ eventId, classId, stage }) => api.listResults(eventId, classId, stage),
  });
  const results = live.rows;
  const stageStart = () => {
    const s = stage();
    return s === undefined ? undefined : props.eventConfig().stages[s - 1]?.stageStart;
  };
  // Ticks only while somebody is on course, the estimated times read it.
  const [now, setNow] = createSignal(Date.now());
  const hasRunnersOnCourse = createMemo(() => results().some(isOnCourse));
  createEffect(() => {
    if (!hasRunnersOnCourse()) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  });

  /** Time the runner would have when finishing right now, undefined before their start. */
  const estimatedTimems = (row: ResultRow): number | undefined => {
    const start = stageStart();
    if (!start || row.starttimems === undefined) return undefined;
    const elapsed = now() - start.getTime() - row.starttimems;
    return elapsed >= 0 ? elapsed : undefined;
  };

  const formatTime = (row: ResultRow) => {
    if (isFinished(row)) return formatResultTime(row.timems);
    if (!isOnCourse(row)) return "";
    const estimated = estimatedTimems(row);
    return estimated === undefined ? "" : <span class="opacity-50">{formatResultTime(estimated)}</span>;
  };

  const [cardTarget, setCardTarget] = createSignal<CardTarget | undefined>(undefined);
  const showCard = (row: ResultRow) => setCardTarget(runCardTarget(row, {
    className: classDef()?.name, stage: stage(), stageCount: props.eventConfig().stageCount,
    stageConfig: props.eventConfig().stages[(stage() ?? 0) - 1],
  }));

  const best = createMemo(() => bestTimems(results()));

  const resultColumns: TableColumn<ResultRow>[] = [
    {
      key: "order",
      header: "#",
      cell: (row) => row.order === undefined ? "" : `${row.order}.`,
      sortable: false,
      width: "40px",
      align: "right",
    },
    {
      key: "name",
      header: "Name",
      cell: (row) => (
        <div class="leading-tight">
          <div>{fullName(row.lastname, row.firstname)}</div>
          <div class="text-xs opacity-60">{row.registration}</div>
        </div>
      ),
      sortable: false,
      sortFn: (a, b) => fullName(a.lastname, a.firstname).localeCompare(fullName(b.lastname, b.firstname)),
    },
    {
      key: "starttimems",
      header: "Start",
      cell: (row) => formatStartTime(row.starttimems, stageStart()),
      sortable: false,
      align: "right",
      width: "80px",
    },
    {
      key: "timems",
      header: "Time",
      cell: formatTime,
      sortable: false,
      align: "right",
      width: "64px",
    },
    {
      key: "loss",
      header: "Loss",
      cell: (row) => formatLoss(row, best()),
      sortable: false,
      align: "right",
      width: "64px",
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => <ResultStatusBadge status={resultStatus(row)} title="Show card" onClick={() => showCard(row)} />,
      sortable: false,
      align: "center",
      width: "64px",
    },
  ];

  const [printOpen, setPrintOpen] = createSignal(false);

  const scheduleReload = createDebounced(live.reload, RESULTS_RELOAD_DELAY_MS);

  props.onRecchng(recchng => {
    const { rows, reload } = applyRecChngToResults(results(), recchng, stage(), classId());
    live.setRows(rows);
    if (reload) scheduleReload();
  });

  return (
    <div class="flex w-full flex-col items-center justify-center">
      <div class="w-full max-w-7xl space-y-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <ClassSelector
              classDef={classDef}
              setClassDef={setClassDef}
              eventId={() => props.eventId}
              stage={stage}
            />
            <StageSelect
              stage={stage()}
              stageCount={props.eventConfig().stageCount}
              onChange={setSelectedStage}
              disabled={status() !== "Connected"}
            />
          </div>
          <HamburgerMenu
            items={[
              {
                label: "Print results",
                onClick: () => setPrintOpen(true),
                disabled: stage() === undefined || status() !== "Connected",
              },
              {
                label: live.loading() ? "Loading..." : "Refresh",
                onClick: live.reload,
                disabled: live.loading() || classId() === undefined || status() !== "Connected",
              },
            ]}
          />
        </div>

        {live.error() && (
          <div class="text-red-600 p-2 border border-red-300 rounded bg-red-50">
            Load results error: {live.error()}
          </div>
        )}

        <div class="rounded-md table-border">
          <Table
            data={results()}
            columns={resultColumns}
            loading={live.loading()}
            emptyMessage="No results found"
            variant="striped"
            sortable={true}
            globalFilter={true}
          />
        </div>

        <PrintResultsDialog
          open={printOpen()}
          onClose={() => setPrintOpen(false)}
          eventId={props.eventId}
          stage={stage()}
          stageCount={props.eventConfig().stageCount}
          eventName={eventName(props.eventConfig(), props.eventRecord())}
          eventDate={eventDate(props.eventConfig(), props.eventRecord())}
        />

        <CardDialog eventId={props.eventId} target={cardTarget()} onClose={() => setCardTarget(undefined)} />
      </div>
    </div>
  );
}
