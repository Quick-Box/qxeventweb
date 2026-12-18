import type { RpcValue } from "libshv-js";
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
  /** Course name, empty when no course is assigned. */
  course: string;
  /** Running runners. */
  runners: number;
  /** Running runners with a run time. */
  finished: number;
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
    course: String(table.get(i, "courseName") ?? ""),
    runners: Number(table.get(i, "runners")),
    finished: Number(table.get(i, "finished")),
  }));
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
