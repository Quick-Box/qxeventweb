import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { useWsClient } from "~/context/WsClient";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Table, type TableColumn } from "~/components/ui/table";
import { numberCourseCodes, type ClassDef, type ClassOverview } from "~/lib/classDef";
import { createLiveRows, type LiveRows } from "~/lib/reactive";
import { compareOptional, formatStartTime } from "~/lib/runnerEntry";

const MIN = 60 * 1000;

/**
 * Overview of the stage classes with their start definitions and runner counts.
 * A click on a class shows its course codes, in a side panel on desktop and in a dialog on small screens;
 * a double click picks the class.
 */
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

  const [selectedId, setSelectedId] = createSignal<number>();
  const selected = () => classes.rows().find(row => row.id === selectedId());
  createEffect(() => { if (!props.open) setSelectedId(undefined); });

  const courseCodes = createLiveRows({
    args: () => {
      const courseId = selected()?.courseId;
      if (courseId === undefined || status() !== "Connected") return undefined;
      return { eventId: props.eventId, courseId };
    },
    load: ({ eventId, courseId }) => api.listCourseCodes(eventId, courseId),
  });

  const desktop = createMediaQuery("(min-width: 640px)");
  const [codesOpen, setCodesOpen] = createSignal(false);

  const pick = (row: ClassOverview) => {
    const { courseId: _courseId, course: _course, runners: _runners, finished: _finished, ...classDef } = row;
    props.onSelect(classDef);
    props.onClose();
  };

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

        <div class="flex min-h-0 min-w-0 flex-1 gap-4">
          <div class="min-h-0 min-w-0 flex-1 overflow-auto pr-3 [scrollbar-gutter:stable] rounded-md table-border">
            <Table
              data={classes.rows()}
              columns={columns}
              loading={classes.loading()}
              emptyMessage="No classes found"
              variant="striped"
              sortable={true}
              globalFilter={true}
              onRowClick={(row: ClassOverview) => {
                setSelectedId(row.id);
                setCodesOpen(true);
              }}
              rowProps={(row: ClassOverview) => ({
                class: row.id === selectedId() ? "bg-muted" : undefined,
                onDblClick: () => pick(row),
              })}
            />
          </div>

          <div class="hidden sm:flex flex-col gap-2 p-2 rounded-md table-border w-44 shrink-0 min-h-0">
            <Show when={selected()} fallback={<div class="text-sm text-muted-foreground">Click a class to see its course codes.</div>}>
              {row => <CourseCodes classDef={row()} codes={courseCodes} />}
            </Show>
          </div>
        </div>

        <Dialog open={codesOpen() && !desktop() && selected() !== undefined} onOpenChange={open => { if (!open) setCodesOpen(false); }}>
          <DialogContent class="max-w-xs">
            <Show when={selected()}>
              {row => <CourseCodes classDef={row()} codes={courseCodes} />}
            </Show>
          </DialogContent>
        </Dialog>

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

/** Signal of a CSS media query match. */
function createMediaQuery(query: string): () => boolean {
  const media = window.matchMedia(query);
  const [matches, setMatches] = createSignal(media.matches);
  const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
  media.addEventListener("change", onChange);
  onCleanup(() => media.removeEventListener("change", onChange));
  return matches;
}

/** Class course with its codes, the controls numbered. */
function CourseCodes(props: { classDef: ClassOverview; codes: LiveRows<number> }) {
  return (
    <>
      <div class="font-medium">
        {props.classDef.name}
        <div class="text-sm font-normal text-muted-foreground">{props.classDef.course ? `course ${props.classDef.course}` : "no course"}</div>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show when={props.classDef.courseId !== undefined}>
          <Show when={!props.codes.error()} fallback={<div class="text-red-600 text-sm">Load course codes error: {props.codes.error()}</div>}>
            <Show when={props.codes.rows().length > 0} fallback={<span class="text-sm text-muted-foreground">{props.codes.loading() ? "Loading..." : "No codes"}</span>}>
              <table class="font-mono text-sm">
                <tbody>
                  <For each={numberCourseCodes(props.codes.rows())}>
                    {code => (
                      <tr>
                        <td class="pr-3 text-right text-muted-foreground">{code.seq ?? ""}</td>
                        <td>{code.label}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>
          </Show>
        </Show>
      </div>
    </>
  );
}
