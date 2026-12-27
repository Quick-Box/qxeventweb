import { createEffect, createMemo, For, on, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { ClassSelector } from "~/components/ClassSelector";
import { StageSelect } from "~/components/StageSelect";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { Table, type TableColumn } from "~/components/ui/table";
import { showToast } from "~/components/ui/toast";
import { useWsClient } from "~/context/WsClient";
import { FINISH_PUNCH_CODE, formatCourseCode, isFinishCode, type ClassDef } from "~/lib/classDef";
import type { Listen } from "~/lib/emitter";
import type { EventConfig } from "~/lib/eventConfig";
import { formatPunchRunTime, type PunchRow } from "~/lib/punch";
import { createLiveRows, createThrottled, errorMessage } from "~/lib/reactive";
import { normalizedRecChngRecord } from "~/lib/recChng";
import { RUN_FLAGS } from "~/lib/results";
import { compareOptional, formatStartTime } from "~/lib/runnerEntry";
import { SqlOperation, type RecChng } from "~/schema/rpc-sql-schema";

// Punches may arrive in bursts, the table is reloaded at most once per this time.
const RELOAD_INTERVAL_MS = 1000;

/** Tables the shown punches are read from, except runs, see `RUN_COLUMNS`. */
const PUNCH_TABLES = ["punches", "competitors", "classes"];

/** Columns of runs changing the shown runners or their positions, the other ones change often and don't matter. */
const RUN_COLUMNS = ["competitorid", "isrunning", ...RUN_FLAGS];

/** Recent punches of the working stage, the last received first. */
export default function RadioTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
  workingStage: () => number | undefined;
  setWorkingStage: (stage: number) => void;
  /** Station the punches are filtered by, `FINISH_PUNCH_CODE` for any finish one, all of them when undefined. */
  code: number | undefined;
  setCode: (code: number | undefined) => void;
  /** Class the punches are filtered by, all of them when undefined. */
  classDef: ClassDef | undefined;
  setClassDef: (classDef: ClassDef | undefined) => void;
  onRecchng: Listen<RecChng>;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();

  // The selector replaces the class by its loaded row, the memo avoids reloading the punches when the class stays the same.
  const classId = createMemo(() => props.classDef?.id);

  const punches = createLiveRows({
    args: () => {
      const stage = props.workingStage();
      if (status() !== "Connected" || stage === undefined) return undefined;
      return { eventId: props.eventId, stage, code: props.code, classId: classId() };
    },
    load: ({ eventId, stage, code, classId }) => api.listRecentPunches(eventId, stage, { code, classId }),
  });
  // The rows stay shown during a reload, so those of another stage, station, class or event have to be dropped.
  createEffect(on(() => [props.eventId, props.workingStage(), props.code, classId()], () => punches.setRows([]), { defer: true }));

  const radioCodes = createLiveRows({
    args: () => status() === "Connected" ? { eventId: props.eventId } : undefined,
    load: ({ eventId }) => api.listRadioCodes(eventId),
    // The selected station may not be a radio one any more.
    onLoaded: codes => {
      if (props.code !== undefined && !isFinishCode(props.code) && !codes.includes(props.code)) props.setCode(undefined);
    },
    onError: error => showToast({ title: "Load radio codes error", description: errorMessage(error), variant: "destructive" }),
  });
  const scheduleCodesReload = createThrottled(radioCodes.reload, RELOAD_INTERVAL_MS);

  /** Whether the change is a new punch of another station than the selected one. */
  const isOtherStationPunch = (recchng: RecChng) => {
    if (props.code === undefined || recchng.table.toLowerCase() !== "punches" || recchng.op !== SqlOperation.Insert) return false;
    const code = normalizedRecChngRecord(recchng)?.code;
    if (typeof code !== "number") return false;
    return isFinishCode(props.code) ? !isFinishCode(code) : code !== props.code;
  };

  const isRunnerChange = (recchng: RecChng) => {
    if (recchng.table.toLowerCase() !== "runs" || recchng.op !== SqlOperation.Update) return false;
    const record = normalizedRecChngRecord(recchng) ?? {};
    return RUN_COLUMNS.some(column => column in record);
  };

  const scheduleReload = createThrottled(punches.reload, RELOAD_INTERVAL_MS);
  props.onRecchng(recchng => {
    const table = recchng.table.toLowerCase();
    if (table === "codes") scheduleCodesReload();
    if (PUNCH_TABLES.includes(table) && !isOtherStationPunch(recchng) || isRunnerChange(recchng)) scheduleReload();
  });

  const stageStart = () => {
    const stage = props.workingStage();
    return stage === undefined ? undefined : props.eventConfig().stages[stage - 1]?.stageStart;
  };

  const columns: TableColumn<PunchRow>[] = [
    {
      key: "timems",
      header: "Time",
      cell: row => formatStartTime(row.timems, stageStart()),
      sortFn: (a, b) => compareOptional(a.timems, b.timems),
      width: "100px",
    },
    {
      key: "code",
      header: "Code",
      cell: row => formatCourseCode(row.code),
      sortFn: (a, b) => a.code - b.code,
      width: "80px",
    },
    {
      key: "siid",
      header: "SI",
      cell: row => row.siid || "",
      sortFn: (a, b) => compareOptional(a.siid, b.siid),
      width: "100px",
    },
    {
      key: "runner",
      header: "Name",
      cell: row => row.runner,
      sortFn: (a, b) => compareOptional(a.runner || undefined, b.runner || undefined),
    },
    {
      key: "registration",
      header: "Reg",
      cell: row => row.registration,
      sortFn: (a, b) => compareOptional(a.registration || undefined, b.registration || undefined),
      width: "120px",
      hidden: "hidden sm:table-cell",
    },
    {
      key: "className",
      header: "Class",
      cell: row => row.className,
      sortFn: (a, b) => compareOptional(a.className || undefined, b.className || undefined),
      width: "100px",
    },
    {
      key: "runtimems",
      header: "Split time",
      cell: row => formatPunchRunTime(row.runtimems),
      sortFn: (a, b) => compareOptional(a.runtimems, b.runtimems),
      align: "right",
      width: "100px",
    },
    {
      key: "position",
      header: "Pos",
      cell: row => row.position ?? "",
      sortFn: (a, b) => compareOptional(a.position, b.position),
      align: "right",
      width: "70px",
    },
  ];

  return (
    <div class="w-full space-y-4">
      <div class="flex items-center justify-between">
        <div class="flex flex-wrap items-center gap-3">
          <div class="shrink-0">
            <ClassSelector
              classDef={() => props.classDef}
              setClassDef={props.setClassDef}
              onSelectAll={() => props.setClassDef(undefined)}
              eventId={() => props.eventId}
              stage={props.workingStage}
            />
          </div>
          <StageSelect
            stage={props.workingStage()}
            stageCount={props.eventConfig().stageCount}
            onChange={props.setWorkingStage}
            disabled={status() !== "Connected"}
          />
          <label class="flex items-center gap-2 text-sm font-medium whitespace-nowrap">
            Code
            <select
              onChange={e => props.setCode(e.currentTarget.value === "" ? undefined : Number(e.currentTarget.value))}
              disabled={status() !== "Connected"}
              class="rounded-md border border-border bg-input px-3 py-2 text-sm"
            >
              {/* `selected` instead of the select's value, the options are loaded after it is set. */}
              <option value="" selected={props.code === undefined}>All</option>
              <For each={radioCodes.rows()}>{code => (
                <option value={code.toString()} selected={code === props.code}>{formatCourseCode(code)}</option>
              )}</For>
              <option value={FINISH_PUNCH_CODE.toString()} selected={props.code === FINISH_PUNCH_CODE}>Finish</option>
            </select>
          </label>
        </div>
        <HamburgerMenu
          items={[
            {
              label: punches.loading() ? "Loading..." : "Refresh",
              onClick: () => {
                punches.reload();
                radioCodes.reload();
              },
              disabled: punches.loading() || props.workingStage() === undefined || status() !== "Connected",
            },
          ]}
        />
      </div>

      <Show when={punches.error()}>
        <div class="text-red-600 p-2 border border-red-300 rounded bg-red-50">Load punches error: {punches.error()}</div>
      </Show>

      <div class="rounded-md table-border">
        <Table
          data={punches.rows()}
          columns={columns}
          // Live reloads keep the table shown.
          loading={punches.loading() && punches.rows().length === 0}
          emptyMessage="No punches found"
          variant="striped"
          sortable={true}
          globalFilter={true}
          rowProps={(row: PunchRow) => ({
            class: row.position !== undefined && row.position <= 3 ? `place-${row.position}` : undefined,
          })}
        />
      </div>
    </div>
  );
}
