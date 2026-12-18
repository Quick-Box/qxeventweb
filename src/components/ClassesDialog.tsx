import { Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { useWsClient } from "~/context/WsClient";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Table, type TableColumn } from "~/components/ui/table";
import type { ClassDef, ClassOverview } from "~/lib/classDef";
import { createLiveRows } from "~/lib/reactive";
import { compareOptional, formatStartTime } from "~/lib/runnerEntry";

const MIN = 60 * 1000;

/** Overview of the stage classes with their start definitions and runner counts, a click on a class picks it. */
export default function ClassesDialog(props: {
  open: boolean;
  onClose: () => void;
  eventId: number;
  stage: number | undefined;
  stageCount: number;
  stageStart: Date | undefined;
  onSelect: (classDef: ClassDef) => void;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();

  const classes = createLiveRows({
    args: () => {
      if (!props.open || status() !== "Connected" || props.stage === undefined) return undefined;
      return { eventId: props.eventId, stage: props.stage };
    },
    load: ({ eventId, stage }) => api.listClassOverviews(eventId, stage),
  });

  const columns: TableColumn<ClassOverview>[] = [
    {
      key: "name",
      header: "Class",
      cell: row => row.name,
      sortFn: (a, b) => a.name.localeCompare(b.name),
    },
    {
      key: "start",
      header: "First start",
      cell: row => formatStartTime(row.start * MIN, props.stageStart),
      sortFn: (a, b) => a.start - b.start,
      width: "110px",
    },
    {
      key: "interval",
      header: "Interval",
      cell: row => row.interval ? `${row.interval} min` : "",
      sortFn: (a, b) => a.interval - b.interval,
      align: "right",
      width: "90px",
    },
    {
      key: "mapCount",
      header: "Maps",
      cell: row => row.mapCount || "",
      sortFn: (a, b) => compareOptional(a.mapCount || undefined, b.mapCount || undefined),
      align: "right",
      width: "80px",
    },
    {
      key: "runners",
      header: "Runners",
      cell: row => row.runners,
      sortFn: (a, b) => a.runners - b.runners,
      align: "right",
      width: "90px",
    },
    {
      key: "finished",
      header: "Finished",
      cell: row => row.finished,
      sortFn: (a, b) => a.finished - b.finished,
      align: "right",
      width: "90px",
    },
    {
      key: "course",
      header: "Course",
      cell: row => row.course,
      sortFn: (a, b) => a.course.localeCompare(b.course),
      width: "100px",
    },
  ];

  return (
    <Dialog open={props.open} onOpenChange={open => { if (!open) props.onClose(); }}>
      <DialogContent resizable>
        <DialogHeader>
          <DialogTitle>Classes{props.stageCount > 1 ? ` – stage ${props.stage}` : ""}</DialogTitle>
        </DialogHeader>

        <Show when={classes.error()}>
          <div class="text-red-600 p-2 border border-red-300 rounded bg-red-50">Load classes error: {classes.error()}</div>
        </Show>

        <div class="max-h-[60vh] overflow-y-auto pr-3 [scrollbar-gutter:stable] rounded-md table-border sm:max-h-none sm:min-h-0 sm:flex-1">
          <Table
            data={classes.rows()}
            columns={columns}
            loading={classes.loading()}
            emptyMessage="No classes found"
            variant="striped"
            sortable={true}
            globalFilter={true}
            onRowClick={(row: ClassOverview) => {
              const { course: _course, runners: _runners, finished: _finished, ...classDef } = row;
              props.onSelect(classDef);
              props.onClose();
            }}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={classes.reload} disabled={classes.loading() || status() !== "Connected"}>
            {classes.loading() ? "Loading..." : "Refresh"}
          </Button>
          <Button variant="outline" onClick={props.onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
