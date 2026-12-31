import type { RpcValue } from "libshv-js";
import { createSqlTable } from "~/lib/SqlTable";
import { normalizedRecChngRecord, num, str } from "~/lib/recChng";
import { optionalNumber, parseRunFields, patchCompetitor, patchRunResult, type ResultRow } from "~/lib/results";
import { SqlOperation, type RecChng } from "~/schema/rpc-sql-schema";
import { isControlCode } from "~/lib/classDef";
import type { StationCodes } from "~/lib/stationCodes";

/** QuickEvent SI time of a card without the time. */
const NO_SI_TIME = 0xEEEE;
/** SI times are in the 12 hour range in QuickEvent, the intervals wrap around it. */
const HALF_DAY_SEC = 12 * 60 * 60;

/** SI card punch, the time in seconds since midnight (QuickEvent may store it in the 12 hour range). */
export type CardPunch = { code: number; time: number; msec: number };

/** SI card readout of the `cards` table, times in seconds since midnight, undefined when the card has none. */
export type ReadCard = {
  id: number;
  siid: number;
  checktime?: number;
  starttime?: number;
  finishtime?: number;
  punches: CardPunch[];
};

function siTime(value: unknown): number | undefined {
  const time = optionalNumber(value);
  return time === undefined || time === NO_SI_TIME ? undefined : time;
}

/** Parses the `cards.punches` JSON, `[[code, seconds, msec], ...]` as QuickEvent stores them. */
export function parsePunches(json: unknown): CardPunch[] {
  if (typeof json !== "string" || json.trim() === "") return [];
  const list: unknown = JSON.parse(json);
  if (!Array.isArray(list)) throw new Error("Card punches are not a list");
  return list.map(item => {
    if (!Array.isArray(item)) throw new Error("Card punch is not a list");
    return { code: Number(item[0] ?? 0), time: Number(item[1] ?? 0), msec: Number(item[2] ?? 0) };
  });
}

/** Parses the result of `runCardQuery` or `cardQuery`, undefined when there is no such card. */
export function parseReadCard(result: RpcValue): ReadCard | undefined {
  const table = createSqlTable(result);
  if (table.rowCount() === 0) return undefined;
  return {
    id: Number(table.get(0, "id")),
    siid: Number(table.get(0, "siid")),
    checktime: siTime(table.get(0, "checktime")),
    starttime: siTime(table.get(0, "starttime")),
    finishtime: siTime(table.get(0, "finishtime")),
    punches: parsePunches(table.get(0, "punches")),
  };
}

/** Length of the list of the last read cards. */
export const RECENT_CARDS_LIMIT = 100;

/** Read out card in the list of cards, without its punches. */
export type CardRow = Omit<ReadCard, "punches"> & {
  /** Set for a new or reassigned card whose run is not loaded yet. */
  runMissing?: boolean;
  /** Why QuickEvent assigned no run to the card, or a note of the reader; empty when there is none. */
  error: string;
  /** ID of the QuickEvent or browser that printed the receipt, undefined when it is not printed. */
  printer?: number;
  /** Empty when the card has no run or its runner has no class. */
  className: string;
  /** Undefined when no run is assigned to the card, or with `runMissing`. */
  run?: Omit<ResultRow, "order">;
};

/** Parses the result of `recentCardsQuery`. */
export function parseCardRows(result: RpcValue): CardRow[] {
  const table = createSqlTable(result);
  return Array.from({ length: table.rowCount() }, (_, i) => ({
    id: Number(table.get(i, "card_id")),
    siid: Number(table.get(i, "siid")),
    checktime: siTime(table.get(i, "checktime")),
    starttime: siTime(table.get(i, "starttime")),
    finishtime: siTime(table.get(i, "finishtime")),
    error: String(table.get(i, "runidassignerror") ?? ""),
    printer: optionalNumber(table.get(i, "printerconnectionid")),
    className: String(table.get(i, "class_name") ?? ""),
    run: optionalNumber(table.get(i, "id")) === undefined ? undefined : parseRunFields(table, i),
  }));
}

/**
 * Applies a record change to the last cards of the stage: a new card is added and a card assigned to another run
 * is changed, both without the run (see `runMissing`), and the shown errors, printers, runs and competitors are updated.
 * `reload` is set for the other changes of the shown data, they are rare. A runner moved to another class is not handled.
 */
export function applyRecChngToCards(rows: CardRow[], recchng: RecChng, stageId: number): { rows: CardRow[]; reload: boolean } {
  const { id, op } = recchng;
  const record = normalizedRecChngRecord(recchng) ?? {};
  const patchRuns = (concerns: (run: NonNullable<CardRow["run"]>) => boolean, change: typeof patchRunResult) => ({
    rows: rows.some(row => row.run && concerns(row.run))
      ? rows.map(row => row.run && concerns(row.run) ? { ...row, run: change(row.run, record) } : row)
      : rows,
    reload: false,
  });

  switch (`${recchng.table.toLowerCase()} ${op}`) {
    case `cards ${SqlOperation.Insert}`: {
      if (typeof id !== "number" || num(record.stageid) !== stageId || rows.some(row => row.id === id)) break;
      const card: CardRow = {
        id,
        siid: num(record.siid) ?? 0,
        checktime: siTime(record.checktime),
        starttime: siTime(record.starttime),
        finishtime: siTime(record.finishtime),
        error: str(record.runidassignerror) ?? "",
        printer: num(record.printerconnectionid),
        className: "",
        // QuickEvent stores 0 for no run.
        runMissing: !!record.runid,
      };
      return { rows: [card, ...rows].slice(0, RECENT_CARDS_LIMIT), reload: false };
    }
    case `cards ${SqlOperation.Update}`: {
      const card = rows.find(row => row.id === id);
      if (!card) break;
      const error = "runidassignerror" in record ? str(record.runidassignerror) ?? "" : card.error;
      // QuickEvent sends the same run once more after each readout.
      const isReassigned = "runid" in record && !card.runMissing && card.run?.id !== (num(record.runid) || undefined);
      const printer = "printerconnectionid" in record ? num(record.printerconnectionid) : card.printer;
      if (!isReassigned && error === card.error && printer === card.printer) break;
      const changed: CardRow = { ...card, error, printer, ...isReassigned && { run: undefined, className: "", runMissing: true } };
      return { rows: rows.map(row => row === card ? changed : row), reload: false };
    }
    case `runs ${SqlOperation.Update}`:
      return patchRuns(run => run.id === id, patchRunResult);
    case `competitors ${SqlOperation.Update}`:
      return patchRuns(run => run.competitor_id === id, patchCompetitor);
    case `cards ${SqlOperation.Delete}`:
      return { rows, reload: rows.some(row => row.id === id) };
    case `runs ${SqlOperation.Delete}`:
      return { rows, reload: rows.some(row => row.run?.id === id) };
    case `classes ${SqlOperation.Update}`:
      return { rows, reload: "name" in record };
  }
  return { rows, reload: false };
}

/** Seconds since midnight as hh:mm:ss. */
export function formatDayTime(sec: number): string {
  const s = ((Math.floor(sec) % 86400) + 86400) % 86400;
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => n.toString().padStart(2, "0")).join(":");
}

/** Interval from `from` to `to` in seconds, wrapped to the 12 hour range like the SI times. */
export function siInterval(from: number, to: number): number {
  return (((to - from) % HALF_DAY_SEC) + HALF_DAY_SEC) % HALF_DAY_SEC;
}

/** Interval in seconds as m:ss, h:mm:ss over an hour. */
export function formatInterval(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor(sec / 60) % 60;
  const ss = (sec % 60).toString().padStart(2, "0");
  return h > 0 ? `${h}:${m.toString().padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * Matches the course controls to the card punches in order, the punches may have extra codes among them.
 * As many controls as possible are matched (the longest common subsequence), so one missing control
 * doesn't make the following ones missing too.
 * @param altCodes course codes by the station codes punched instead of them
 * @returns the index of the matched punch for each control, undefined for the missing ones
 */
export function matchCourse(punchCodes: number[], controlCodes: number[], altCodes: Record<number, number> = {}): (number | undefined)[] {
  const isPunchOf = (punch: number, control: number) => punch === control || altCodes[punch] === control;
  const n = punchCodes.length, m = controlCodes.length;
  // best[i][j]: the most controls from j on matched to the punches from i on.
  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i][j] = isPunchOf(punchCodes[i], controlCodes[j]) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    }
  }
  const matched: (number | undefined)[] = [];
  let i = 0, j = 0;
  while (j < m) {
    if (i < n && isPunchOf(punchCodes[i], controlCodes[j]) && best[i][j] === best[i + 1][j + 1] + 1) matched[j++] = i++;
    else if (i < n && best[i + 1][j] === best[i][j]) i++;
    else matched[j++] = undefined;
  }
  return matched;
}

/**
 * Line of the card readout, `finish` for the finish line. The label is the punch number, or the control number with the course,
 * empty for an `extra` punch not on the course; a `missing` course control not punched (in order) has no time,
 * it is not an error when the control is `outOfOrder`, i.e. it does not work.
 */
export type CardLine = {
  label: string; code?: number; time?: string; elapsed?: string; split?: string;
  finish?: boolean; extra?: boolean; missing?: boolean; outOfOrder?: boolean;
};

/**
 * Readout of the card as QuickEvent shows it, the check and start times above the punch lines.
 * `courseOk` tells if all the working course controls are punched in order, undefined without the course.
 */
export type CardReadout = { check?: string; start?: string; lines: CardLine[]; courseOk?: boolean };

/**
 * Readout of the card: the check and start times and the lines of the punches and finish,
 * each with the time since the start and since the previous punch.
 * With the course codes, the lines are the course controls numbered in order, each paired with its punch or missing;
 * the extra punches are put without a number right before the next punched control (before the finish after the last one)
 * and the splits are between the punched course controls.
 * @param runStart start in seconds since midnight used when the card has no start punch (the start list time)
 * @param courseCodes codes of the run's course in order, the start and finish ones are ignored; none or empty for no check
 * @param stationCodes codes of the run's stage, for the alternative codes and the controls out of order
 */
export function cardReadout(card: ReadCard, runStart: number | undefined, courseCodes?: number[], stationCodes?: StationCodes): CardReadout {
  const start = card.starttime ?? runStart;
  // Card times may be in the 12 hour range, they are shown in the 12 hours after (the check before) the start then.
  const afterStart = (time: number) => start === undefined ? time : start + siInterval(start, time);
  const beforeStart = (time: number) => start === undefined ? time : start - siInterval(time, start);
  const times = () => ({
    check: card.checktime === undefined ? undefined : formatDayTime(beforeStart(card.checktime)),
    start: start === undefined ? undefined : formatDayTime(start),
  });
  let prev = start;
  const timed = (label: string, time: number | undefined, code?: number, extra = false): CardLine => {
    const line: CardLine = { label, code, time: time === undefined ? undefined : formatDayTime(afterStart(time)) };
    if (time !== undefined && start !== undefined) line.elapsed = formatInterval(siInterval(start, time));
    if (extra) return { ...line, extra: true };
    if (time !== undefined && prev !== undefined) line.split = formatInterval(siInterval(prev, time));
    if (time !== undefined) prev = time;
    return line;
  };

  const controls = (courseCodes ?? []).filter(isControlCode);
  if (controls.length === 0) {
    const lines = card.punches.map((punch, i) => timed(String(i + 1), punch.time, punch.code));
    lines.push({ ...timed("Finish", card.finishtime), finish: true });
    return { ...times(), lines };
  }

  // The course controls numbered in order, each with its punch, the extra punches without a number before the next punched control.
  const matched = matchCourse(card.punches.map(punch => punch.code), controls, stationCodes?.alt);
  const isOutOfOrder = (code: number) => stationCodes?.outOfOrder.includes(code) ?? false;
  const lines: CardLine[] = [];
  let next = 0;
  const extraLines = (until: number) => {
    for (; next < until; next++) lines.push(timed("", card.punches[next].time, card.punches[next].code, true));
  };
  matched.forEach((punchIndex, j) => {
    const label = String(j + 1);
    if (punchIndex === undefined) {
      lines.push({ label, code: controls[j], missing: true, ...(isOutOfOrder(controls[j]) && { outOfOrder: true }) });
      return;
    }
    extraLines(punchIndex);
    lines.push(timed(label, card.punches[punchIndex].time, controls[j]));
    next = punchIndex + 1;
  });
  extraLines(card.punches.length);
  lines.push({ ...timed("Finish", card.finishtime), finish: true });
  return { ...times(), lines, courseOk: matched.every((punchIndex, j) => punchIndex !== undefined || isOutOfOrder(controls[j])) };
}
