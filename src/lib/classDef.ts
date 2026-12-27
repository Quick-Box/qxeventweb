import type { RpcValue } from "libshv-js";
import { toBoolean } from "~/lib/results";
import { createSqlTable, type SqlTable } from "~/lib/SqlTable";

/** A class run in a stage with its start definition, times in minutes. */
export type ClassDef = {
  id: number;
  name: string;
  start: number;
  interval: number;
  /** Last start slot of the drawn start list including the vacants, 0 when not drawn. */
  lastStart: number;
  /** 0 when not set. */
  mapCount: number;
};

/** A class with its course and the counts of its runners in the stage. */
export type ClassOverview = ClassDef & {
  /** Undefined when no course is assigned. */
  courseId: number | undefined;
  /** Course name, empty when no course is assigned. */
  course: string;
  /** Course length in meters, 0 when not set. */
  length: number;
  /** Course climb in meters, 0 when not set. */
  climb: number;
  /** Running runners. */
  runners: number;
  /** Running runners with a run time. */
  finished: number;
};

/** A course code, start and finish ones included. */
export type CourseControl = {
  code: number;
  /** Whether the control sends the punches online. */
  radio: boolean;
};

function classDefAt(table: SqlTable, i: number): ClassDef {
  return {
    id: Number(table.get(i, "id")),
    name: String(table.get(i, "name")),
    start: Number(table.get(i, "startTimeMin")),
    interval: Number(table.get(i, "startIntervalMin")),
    lastStart: Number(table.get(i, "lastStartTimeMin")),
    mapCount: Number(table.get(i, "mapCount")),
  };
}

/** Parses the result of `classesQuery`. */
export function parseClassDefs(result: RpcValue): ClassDef[] {
  const table = createSqlTable(result);
  return Array.from({ length: table.rowCount() }, (_, i) => classDefAt(table, i));
}

/** Parses the result of `classOverviewsQuery`, the counts may come as strings or nulls depending on the DB. */
export function parseClassOverviews(result: RpcValue): ClassOverview[] {
  const table = createSqlTable(result);
  return Array.from({ length: table.rowCount() }, (_, i) => ({
    ...classDefAt(table, i),
    courseId: optionalId(table.get(i, "courseId")),
    course: String(table.get(i, "courseName") ?? ""),
    length: Number(table.get(i, "courseLength")),
    climb: Number(table.get(i, "courseClimb")),
    runners: Number(table.get(i, "runners")),
    finished: Number(table.get(i, "finished")),
  }));
}

function optionalId(value: unknown): number | undefined {
  return value === null || value === undefined ? undefined : Number(value);
}

/** QuickEvent's start (S1 = 11) and finish (F1 = 901) punch codes, see its `CodeDef`. */
const START_PUNCH_CODE = 10;
export const FINISH_PUNCH_CODE = 900;
const PUNCH_CODE_MIN = 30;

/** Whether the code is a finish one; QuickEvent stores the finish punches as 900, while the courses have F1 = 901. */
export function isFinishCode(code: number): boolean {
  return code >= FINISH_PUNCH_CODE;
}

/** Whether the code is a control one, not a start or finish one. */
export function isControlCode(code: number): boolean {
  return code >= PUNCH_CODE_MIN && code < FINISH_PUNCH_CODE;
}

/** Course code as QuickEvent shows it, start and finish ones as S1, F1. */
export function formatCourseCode(code: number): string {
  if (code >= FINISH_PUNCH_CODE) return `F${code - FINISH_PUNCH_CODE}`;
  if (code >= START_PUNCH_CODE && code < PUNCH_CODE_MIN) return `S${code - START_PUNCH_CODE}`;
  return code.toString();
}

/** Course code labels with the control sequence numbers, the start and finish codes have none. */
export function numberCourseCodes(controls: CourseControl[]): { seq: number | undefined; label: string; radio: boolean }[] {
  let seq = 0;
  return controls.map(({ code, radio }) => {
    const label = formatCourseCode(code);
    return { seq: label === code.toString() ? ++seq : undefined, label, radio };
  });
}

/** Parses the result of `courseCodesQuery`. */
export function parseCourseControls(result: RpcValue): CourseControl[] {
  const table = createSqlTable(result);
  return Array.from({ length: table.rowCount() }, (_, i) => ({
    code: Number(table.get(i, "code")),
    radio: toBoolean(table.get(i, "radio")),
  }));
}

/** Parses the result of `runCourseCodesQuery` and `RADIO_CODES_QUERY`. */
export function parseCourseCodes(result: RpcValue): number[] {
  const table = createSqlTable(result);
  return Array.from({ length: table.rowCount() }, (_, i) => Number(table.get(i, "code")));
}

/** Number of the class start slots, one for each map; up to the last drawn one when the map count is not set. */
function startSlotCount({ start, interval, lastStart, mapCount }: ClassDef): number {
  if (mapCount > 0) return mapCount;
  return lastStart > 0 ? Math.floor((lastStart - start) / interval) + 1 : 0;
}

/** Start slots of the class not taken by the given start times, in msec since the stage start; none without a start interval. */
export function freeStartSlots(classDef: ClassDef, takenStartTimes: (number | undefined)[]): number[] {
  if (!classDef.interval) return [];
  const taken = new Set(takenStartTimes);
  return Array.from({ length: startSlotCount(classDef) }, (_, i) => (classDef.start + i * classDef.interval) * 60 * 1000)
    .filter(slot => !taken.has(slot));
}
