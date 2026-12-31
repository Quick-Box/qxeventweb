import type { RpcValue } from "libshv-js";
import { isFinishCode } from "~/lib/classDef";
import { createSqlTable, type TableCell } from "~/lib/SqlTable";
import type { EventRecord } from "~/schema/event-record-schema";

export type StageConfig = {
  stageStart?: Date;
  /** Controls sending the punches online, in ascending order; undefined when none are set. */
  radioCodes?: number[];
}

/** Radio controls of QuickEvent's `StationCodes` JSON, the finish ones are left out; undefined when there are none. */
function parseRadioCodes(stationCodes: string | undefined): number[] | undefined {
  if (!stationCodes) return undefined;
  try {
    const radio: unknown = JSON.parse(stationCodes)?.radio;
    if (!Array.isArray(radio)) return undefined;
    const codes = new Set(radio.map(Number).filter(code => Number.isInteger(code) && code > 0 && !isFinishCode(code)));
    return codes.size > 0 ? [...codes].sort((a, b) => a - b) : undefined;
  } catch (e) {
    console.warn("Invalid station codes in the event config:", stationCodes, e);
    return undefined;
  }
}

export class EventConfig {
  name?: string;
  place?: string;
  country?: string;
  director?: string;
  mainReferee?: string;
  date?: Date;
  /** Local start time `HH:MM[:SS]` */
  time?: string;
  stageCount: number = 1;
  currentStage: number = 1;
  stages: StageConfig[] = [];
}

/** Only the owner can change the event config, organizers cannot. */
export function isEventOwner(eventRecord: Pick<EventRecord, "owner"> | undefined, email: string | undefined): boolean {
  return !!email && eventRecord?.owner === email;
}

/** Owner and members live in qxeventd's event record, not in the event's config table. */
export function isEventOrganizer(eventRecord: Pick<EventRecord, "owner" | "config"> | undefined, email: string | undefined): boolean {
  if (!eventRecord || !email) return false;
  return eventRecord.owner === email || eventRecord.config?.members[email] === "Organizer";
}

/** Speakers and the higher roles, i.e. organizers and the owner. */
export function isEventSpeaker(eventRecord: Pick<EventRecord, "owner" | "config"> | undefined, email: string | undefined): boolean {
  if (!eventRecord || !email) return false;
  return isEventOrganizer(eventRecord, email) || eventRecord.config?.members[email] === "Speaker";
}

/** Strips one pair of matching surrounding quotes, e.g. `"Spring Cup"` -> `Spring Cup`; inner quotes are kept. */
export function unquote(value: string): string {
  const quoted = value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0];
  return quoted ? value.slice(1, -1) : value;
}

/** Date of a config value, a text without a time zone is taken as local; undefined when it is missing or not valid. */
export function parseDate(value: TableCell | string | undefined): Date | undefined {
  if (value instanceof Date) return isNaN(value.getTime()) ? undefined : value;
  if (value === undefined || value === null || value === "") return undefined;
  // A date-only `YYYY-MM-DD` is a local date, `new Date()` would take it as UTC midnight.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(String(value));
  return isNaN(date.getTime()) ? undefined : date;
}

/** Event name shown in the UI: the config table's `event.name`, else the qxeventd event record's name. */
export function eventName(config: EventConfig, eventRecord: EventRecord | undefined): string | undefined {
  return config.name || eventRecord?.name;
}

/** Event place shown in the UI: the config table's `event.place`, else the qxeventd event record's place. */
export function eventPlace(config: EventConfig, eventRecord: EventRecord | undefined): string | undefined {
  return config.place || eventRecord?.place;
}

/** Event date shown in the UI: the config table's `event.date`, else the qxeventd event record's date. */
export function eventDate(config: EventConfig, eventRecord: EventRecord | undefined): Date | undefined {
  return config.date ?? parseDate(eventRecord?.date);
}

/** Event start time `HH:MM` shown in the UI: the config table's `event.time`, else the qxeventd event record's time. */
export function eventTime(config: EventConfig, eventRecord: EventRecord | undefined): string | undefined {
  const time = config.time || eventRecord?.time;
  return /^\d{2}:\d{2}/.test(time ?? "") ? time!.slice(0, 5) : undefined;
}

/** Builds the event config from QuickEvent's `config` table (`id`/`cvalue` columns, looked up by name). */
export function parseEventConfig(configTable: RpcValue): EventConfig {
  const table = createSqlTable(configTable);
  const keyIx = table.fieldIndex("id");
  const valueIx = table.fieldIndex("cvalue");
  const values = new Map<string, TableCell>();
  for (const row of table.rows) {
    const key = row?.[keyIx];
    if (typeof key !== "string") continue;
    const value = row[valueIx];
    // Only null / empty mean "not set"; 0 and false are real values.
    if (value === null || value === undefined || value === "") continue;
    values.set(key, typeof value === "string" ? unquote(value) : value);
  }
  const text = (key: string): string | undefined => {
    const value = values.get(key);
    return value === undefined ? undefined : String(value);
  };
  const int = (key: string): number | undefined => {
    const value = parseInt(text(key) ?? "", 10);
    return isNaN(value) ? undefined : value;
  };

  const stageCount = Math.max(1, int("event.stageCount") ?? 1);
  const currentStage = Math.min(stageCount, Math.max(1, int("event.currentStageId") ?? 1));
  const stages: StageConfig[] = Array.from({ length: stageCount }, (_, i) => ({
    stageStart: parseDate(values.get(`stage.${i + 1}.startDateTime`)),
    radioCodes: parseRadioCodes(text(`stage.${i + 1}.stationCodes`)),
  }));

  return {
    name: text("event.name"),
    place: text("event.place"),
    country: text("event.country"),
    director: text("event.director"),
    mainReferee: text("event.mainReferee"),
    date: parseDate(values.get("event.date")),
    time: text("event.time"),
    stageCount,
    currentStage,
    stages,
  };
}
