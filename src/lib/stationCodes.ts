import { makeMap, type RpcValue } from "libshv-js";
import { isFinishCode } from "~/lib/classDef";

/** Kinds of the station codes saved as a list, in the order of QuickEvent's dialog. */
export const STATION_CODE_LISTS = ["start", "finish", "check", "radio", "outOfOrder"] as const;
export type StationCodeList = typeof STATION_CODE_LISTS[number];

/**
 * Codes with a special role in the stage, QuickEvent's `StationCodes`. The start, finish and check ones are codes
 * of the radio stations, the radio and out of order ones are course codes; all in ascending order.
 */
export type StationCodes = Record<StationCodeList, number[]> & {
  /** Course codes by the station codes punched instead of them. */
  alt: Record<number, number>;
};

const isCode = (code: number) => Number.isSafeInteger(code) && code > 0;

const sortedCodes = (codes: number[]) => [...new Set(codes)].sort((a, b) => a - b);

/** Parses the config table's JSON, invalid values are ignored. */
export function parseStationCodes(json: string | undefined): StationCodes {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(json || "{}");
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>;
  } catch (e) {
    console.warn("Invalid station codes in the event config:", json, e);
  }
  const list = (key: StationCodeList) => Array.isArray(value[key]) ? sortedCodes(value[key].map(Number).filter(isCode)) : [];
  const alt = value.alt && typeof value.alt === "object" ? Object.entries(value.alt) : [];
  return {
    start: list("start"),
    finish: list("finish"),
    check: list("check"),
    radio: list("radio"),
    outOfOrder: list("outOfOrder"),
    alt: Object.fromEntries(alt.map(([station, course]) => [Number(station), Number(course)]).filter(codes => codes.every(isCode))),
  };
}

/** Radio controls without the finish ones. */
export function radioControls(codes: StationCodes | undefined): number[] {
  return codes?.radio.filter(code => !isFinishCode(code)) ?? [];
}

/** Text `31, 45` of the codes, or `131=31, 132=31` of the alternative ones, as in QuickEvent. */
export function stationCodesText(codes: StationCodes | undefined, key: keyof StationCodes): string {
  if (!codes) return "";
  return key === "alt" ? Object.entries(codes.alt).map(([station, course]) => `${station}=${course}`).join(", ") : codes[key].join(", ");
}

const splitCodes = (text: string) => text.split(/[,;\s]+/).filter(item => item);

/** Codes separated by a comma or space, undefined when the text is not valid. */
export function parseCodesText(text: string): number[] | undefined {
  const items = splitCodes(text);
  return items.every(item => /^\d+$/.test(item) && isCode(Number(item))) ? sortedCodes(items.map(Number)) : undefined;
}

/** Pairs `station=course` separated by a comma or space, undefined when the text is not valid or a station has more course codes. */
export function parseAltCodesText(text: string): Record<number, number> | undefined {
  const alt: Record<number, number> = {};
  for (const item of splitCodes(text.replace(/\s*=\s*/g, "="))) {
    const [station, course] = /^(\d+)=(\d+)$/.exec(item)?.slice(1).map(Number) ?? [0, 0];
    if (!isCode(station) || !isCode(course) || station === course || (alt[station] ?? course) !== course) return undefined;
    alt[station] = course;
  }
  return alt;
}

/** Value of qxeventd's `stationCodes` config node. */
export function stationCodesToRpc(codes: StationCodes): RpcValue {
  return makeMap({ ...codes, alt: makeMap(Object.fromEntries(Object.entries(codes.alt))) });
}
