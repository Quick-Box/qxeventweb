import * as v from "valibot";
import { formatLocalDate } from "~/lib/utils";

const ORIS_API_URL = "https://oris.ceskyorientak.cz/API/";
const TIMEOUT_MS = 60_000;
/** ORIS needs tens of milliseconds for each event, so a longer period takes long to load. */
const MONTHS_AHEAD = 3;

const OrisEventSchema = v.object({
  ID: v.pipe(v.union([v.string(), v.number()]), v.transform(Number), v.integer()),
  Name: v.string(),
  Date: v.string(),
  Place: v.nullish(v.string()),
  Org1: v.optional(v.unknown()),
  Sport: v.optional(v.unknown()),
  Discipline: v.optional(v.unknown()),
  Cancelled: v.optional(v.union([v.string(), v.number()])),
});

const OrisEventListSchema = v.object({
  Status: v.string(),
  /** Events by `Event_<id>`, an empty array if there are none */
  Data: v.optional(v.union([v.array(v.unknown()), v.record(v.string(), v.unknown())])),
});

/** Event of the ORIS calendar */
export type OrisEvent = {
  id: number;
  name: string;
  /** `YYYY-MM-DD` */
  date: string;
  place: string;
  /** Abbreviation of the organizing club */
  organizer: string;
  sport: string;
  discipline: string;
};

const HTML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };

/** Texts in the ORIS JSON have HTML special characters escaped. */
function unescapeHtml(text: string): string {
  return text.replace(/&(?:#(\d+)|(amp|lt|gt|quot));/g, (_, code: string | undefined, name: string) =>
    code ? String.fromCodePoint(Number(code)) : HTML_ENTITIES[name]);
}

/** String field of a nested object, ORIS sends an empty array instead of a missing object. */
function nestedText(value: unknown, field: string): string {
  const text = (value as Record<string, unknown> | null | undefined)?.[field];
  return typeof text === "string" ? unescapeHtml(text) : "";
}

/** Parses the `getEventList` response, cancelled events are left out. */
export function parseOrisEventList(json: unknown): OrisEvent[] {
  const { Status, Data } = v.parse(OrisEventListSchema, json);
  if (Status !== "OK") throw new Error(`ORIS: ${Status}`);
  return Object.values(Data ?? {})
    .map(item => v.parse(OrisEventSchema, item))
    .filter(event => Number(event.Cancelled ?? 0) === 0)
    .map(event => ({
      id: event.ID,
      name: unescapeHtml(event.Name),
      date: event.Date,
      place: unescapeHtml(event.Place ?? ""),
      organizer: nestedText(event.Org1, "Abbr"),
      sport: nestedText(event.Sport, "NameEN"),
      discipline: nestedText(event.Discipline, "NameEN"),
    }));
}

/** ORIS events of the next 3 months including today, sorted by date. */
export async function listFutureOrisEvents(today = new Date()): Promise<OrisEvent[]> {
  const params = new URLSearchParams({
    format: "json",
    method: "getEventList",
    // the events out of the official calendar too
    all: "1",
    datefrom: formatLocalDate(today),
    // without it ORIS does not return the events of the next years
    dateto: formatLocalDate(new Date(today.getFullYear(), today.getMonth() + MONTHS_AHEAD, today.getDate())),
  });
  const response = await fetch(`${ORIS_API_URL}?${params}`, {
    // ORIS lets the responses be cached for a year
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ORIS: HTTP ${response.status}`);
  return parseOrisEventList(await response.json())
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
