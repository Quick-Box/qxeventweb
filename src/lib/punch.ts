import type { RpcValue } from "libshv-js";
import { formatResultTime, optionalNumber } from "~/lib/results";
import { createSqlTable } from "~/lib/SqlTable";
import { fullName } from "~/lib/runnerEntry";

/** `timeMs` QuickEvent stores for a punch without a valid time, e.g. of a card read out without the finish punch. */
export const UNREAL_TIME_MSEC = 9999 * 60 * 1000;

/** Punch received online with its runner, the times in msec. */
export type PunchRow = {
  id: number;
  code: number;
  siid?: number;
  /** Relative to the stage start, undefined when the punch has no valid time. */
  timems?: number;
  /** Relative to the runner's start, undefined when the punch has no valid time or no run, or the run no start time. */
  runtimems?: number;
  /** Current rank in the class at the station, undefined when not ranked; see `recentPunchesQuery`. */
  position?: number;
  /** Empty when no run is linked to the punch. */
  runner: string;
  registration: string;
  /** Empty when no run is linked to the punch or the runner has no class. */
  className: string;
};

/** Parses the result of `recentPunchesQuery`. */
export function parsePunchRows(result: RpcValue): PunchRow[] {
  const table = createSqlTable(result);
  const text = (i: number, field: string) => String(table.get(i, field) ?? "");
  return Array.from({ length: table.rowCount() }, (_, i) => {
    const timems = optionalNumber(table.get(i, "timems"));
    // The run time is computed from the placeholder too, so it is not valid either.
    const isTimeValid = timems !== UNREAL_TIME_MSEC;
    return {
      id: Number(table.get(i, "id")),
      code: Number(table.get(i, "code")),
      siid: optionalNumber(table.get(i, "siid")),
      timems: isTimeValid ? timems : undefined,
      runtimems: isTimeValid ? optionalNumber(table.get(i, "runtimems")) : undefined,
      position: optionalNumber(table.get(i, "position")),
      runner: fullName(text(i, "lastname"), text(i, "firstname")),
      registration: text(i, "registration"),
      className: text(i, "class_name"),
    };
  });
}

/** Time since the runner's start, negative for a punch before it. */
export function formatPunchRunTime(msec: number | undefined): string {
  if (msec === undefined) return "";
  return msec < 0 ? `-${formatResultTime(-msec)}` : formatResultTime(msec);
}
