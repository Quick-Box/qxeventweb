import { afterEach, describe, expect, it, vi } from "vitest";
import { listFutureOrisEvents, parseOrisEventList } from "./oris";

const event = (id: string, date: string, other = {}) => ({
  ID: id, Name: `Event ${id}`, Date: date, Place: "Brno", Org1: { ID: "1", Abbr: "ABC" }, Org2: [],
  Sport: { ID: "1", NameEN: "Foot O" }, Discipline: { ID: "3", NameEN: "Sprint" }, Cancelled: "0", ...other,
});
const list = (...events: ReturnType<typeof event>[]) => ({
  Status: "OK", Data: events.length ? Object.fromEntries(events.map(e => [`Event_${e.ID}`, e])) : [],
});

describe("parseOrisEventList", () => {
  it("parses events and unescapes their texts", () => {
    const parsed = parseOrisEventList(list(event("10", "2027-01-09", { Name: "A &amp; B", Place: "&#34;U Žabáka&#34; &amp;lt;" })));
    expect(parsed).toEqual([
      { id: 10, name: "A & B", date: "2027-01-09", place: '"U Žabáka" &lt;', organizer: "ABC", sport: "Foot O", discipline: "Sprint" },
    ]);
  });

  it("leaves out cancelled events", () => {
    expect(parseOrisEventList(list(event("1", "2027-01-09", { Cancelled: "1" }), event("2", "2027-01-09"))).map(e => e.id)).toEqual([2]);
  });

  it("accepts missing details and an empty list", () => {
    expect(parseOrisEventList(list(event("1", "2027-01-09", { Place: null, Org1: [], Discipline: null })))[0])
      .toMatchObject({ place: "", organizer: "", discipline: "" });
    expect(parseOrisEventList(list())).toEqual([]);
  });

  it("fails on an error status", () => {
    expect(() => parseOrisEventList({ Status: "Method not valid", Data: [] })).toThrow("Method not valid");
  });
});

describe("listFutureOrisEvents", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for the next 3 months and sorts the events by date", async () => {
    const fetchMock = vi.fn(async (_url: string) => Response.json(list(event("2", "2027-02-01"), event("1", "2027-01-01"))));
    vi.stubGlobal("fetch", fetchMock);
    expect((await listFutureOrisEvents(new Date(2026, 11, 25))).map(e => e.id)).toEqual([1, 2]);
    const params = new URL(fetchMock.mock.calls[0][0]).searchParams;
    expect([params.get("datefrom"), params.get("dateto")]).toEqual(["2026-12-25", "2027-03-25"]);
  });

  it("fails on an HTTP error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    await expect(listFutureOrisEvents()).rejects.toThrow("HTTP 503");
  });
});
