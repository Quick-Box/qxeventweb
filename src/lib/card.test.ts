import { describe, expect, it } from "vitest";
import { SqlOperation, type RecChng } from "~/schema/rpc-sql-schema";
import { applyRecChngToCards, cardReadout, formatDayTime, formatInterval, matchCourse, parseCardRows, parsePunches, RECENT_CARDS_LIMIT, siInterval, type CardRow, type ReadCard } from "./card";
import { parseStationCodes } from "./stationCodes";

describe("parsePunches", () => {
  it("parses the QuickEvent punches JSON", () => {
    expect(parsePunches("[[31, 36010, 250], [32, 36100, 0]]")).toEqual([
      { code: 31, time: 36010, msec: 250 },
      { code: 32, time: 36100, msec: 0 },
    ]);
  });

  it("takes no punches as empty", () => {
    expect(parsePunches(null)).toEqual([]);
    expect(parsePunches("")).toEqual([]);
    expect(parsePunches("[]")).toEqual([]);
  });

  it("rejects a malformed list", () => {
    expect(() => parsePunches("{}")).toThrow();
    expect(() => parsePunches("[1]")).toThrow();
  });
});

describe("parseCardRows", () => {
  it("reads the cards, also those without a run", () => {
    const result = {
      fields: ["card_id", "siId", "checkTime", "startTime", "finishTime", "runIdAssignError", "printerConnectionId", "id", "startTimeMs", "timeMs",
        "disqualifiedByOrganizer", "misPunch", "badCheck", "notStart", "notFinish", "overTime", "notCompeting",
        "competitor_id", "firstName", "lastName", "registration", "class_name"].map(name => ({ name })),
      rows: [
        [2, 777, 35900, 0xEEEE, 36300, null, 5, 11, 0, 300000, false, true, false, false, false, false, false, 101, "Jan", "Novák", "ABC8001", "H21"],
        [1, 888, 0xEEEE, 0xEEEE, 36200, "Cannot find run", ...new Array(16).fill(null)],
      ],
    } as never;
    const [assigned, unassigned] = parseCardRows(result);
    expect(assigned).toMatchObject({
      id: 2, siid: 777, checktime: 35900, starttime: undefined, finishtime: 36300, error: "", printer: 5, className: "H21",
      run: { id: 11, starttimems: 0, timems: 300000, mispunch: true, lastname: "Novák", registration: "ABC8001" },
    });
    expect(unassigned).toEqual({
      id: 1, siid: 888, checktime: undefined, starttime: undefined, finishtime: 36200, error: "Cannot find run", className: "", run: undefined,
    });
  });
});

describe("applyRecChngToCards", () => {
  const { Insert, Update, Delete } = SqlOperation;
  const card = (id: number): CardRow => ({
    id, siid: 700 + id, error: "", className: "H21", run: { id: 10 + id, timems: 0, competitor_id: 110 + id, lastname: "Novák" },
  });
  const rows = [card(3), card(2)];
  const apply = (table: string, op: SqlOperation, id: number, record?: RecChng["record"], from = rows) =>
    applyRecChngToCards(from, { table, op, id, record }, 1);

  it("adds a new card on the top, its run is to be loaded", () => {
    const change = apply("cards", Insert, 4, { siId: 704, stageId: 1, runId: 14, startTime: 0xEEEE, finishTime: 36300 });
    expect(change.rows.map(row => row.id)).toEqual([4, 3, 2]);
    expect(change.rows[0]).toMatchObject({ siid: 704, starttime: undefined, finishtime: 36300, runMissing: true });
    expect(change.reload).toBe(false);
  });

  it("has no run to load for a card without one", () => {
    const change = apply("cards", Insert, 4, { siId: 704, stageId: 1, runId: 0, runIdAssignError: "Cannot find run" });
    expect(change.rows[0]).toMatchObject({ runMissing: false, error: "Cannot find run" });
  });

  it("keeps the length of the list", () => {
    const full = Array.from({ length: RECENT_CARDS_LIMIT }, (_, i) => card(RECENT_CARDS_LIMIT - i));
    const { rows: added } = apply("cards", Insert, 500, { siId: 1, stageId: 1 }, full);
    expect([added.length, added[0].id]).toEqual([RECENT_CARDS_LIMIT, 500]);
  });

  it("has the run to load for a card assigned to another run only", () => {
    const unassigned: CardRow = { id: 4, siid: 704, error: "Cannot find run", className: "" };
    const { rows: assigned, reload } = apply("cards", Update, 4, { runId: 14, runIdAssignTS: "2026-12-31" }, [unassigned, ...rows]);
    expect(assigned[0]).toMatchObject({ id: 4, runMissing: true });
    expect(assigned[1]).toBe(rows[0]);
    expect(reload).toBe(false);
    expect(apply("cards", Update, 3, { runId: 15 }).rows[0]).toMatchObject({ run: undefined, className: "", runMissing: true });
    expect(apply("cards", Update, 3, { runId: 0 }).rows[0].runMissing).toBe(true);

    // The same run, no run again, a run being loaded already, and another change of the card.
    expect(apply("cards", Update, 3, { runId: 13 }).rows).toBe(rows);
    expect(apply("cards", Update, 4, { runId: 0 }, [unassigned]).rows[0]).toBe(unassigned);
    expect(apply("cards", Update, 4, { runId: 14 }, assigned).rows).toBe(assigned);
    expect(apply("cards", Update, 3, { stationNumber: 5 }).rows).toBe(rows);
  });

  it("updates the printer", () => {
    const { rows: printed, reload } = apply("cards", Update, 3, { printerConnectionId: 5 });
    expect(printed[0]).toEqual({ ...rows[0], printer: 5 });
    expect(reload).toBe(false);
    expect(apply("cards", Update, 3, { printerConnectionId: 5 }, printed).rows).toBe(printed);
    expect(apply("cards", Update, 3, { printerConnectionId: null }, printed).rows[0].printer).toBeUndefined();
  });

  it("updates the error", () => {
    const { rows: changed, reload } = apply("cards", Update, 3, { runIdAssignError: "Missing codes: 1-31" });
    expect(changed[0]).toEqual({ ...rows[0], error: "Missing codes: 1-31" });
    expect(changed[1]).toBe(rows[1]);
    expect(reload).toBe(false);
    expect(apply("cards", Update, 3, { runIdAssignError: null }, changed).rows[0].error).toBe("");
    expect(apply("cards", Update, 3, { runIdAssignError: null }).rows).toBe(rows);
    expect(apply("cards", Update, 9, { runIdAssignError: "x" }).rows).toBe(rows);
  });

  it("updates the run and competitor", () => {
    const { rows: changed } = apply("runs", Update, 13, { timeMs: 300000, misPunch: true });
    expect(changed[0].run).toMatchObject({ timems: 300000, mispunch: true, lastname: "Novák" });
    expect(changed[1]).toBe(rows[1]);
    expect(apply("competitors", Update, 113, { lastName: "Nová" }).rows[0].run?.lastname).toBe("Nová");
  });

  it("reloads after a deletion and a class rename", () => {
    expect([apply("cards", Delete, 3), apply("runs", Delete, 13), apply("classes", Update, 7, { name: "H20" })].map(c => c.reload))
      .toEqual([true, true, true]);
  });

  it("ignores what is not shown", () => {
    for (const change of [
      apply("cards", Insert, 4, { siId: 704, stageId: 2, runId: 14 }),
      apply("cards", Delete, 9),
      apply("runs", Update, 99, { timeMs: 1000 }),
      apply("competitors", Update, 99, { lastName: "X" }),
      apply("punches", Insert, 1, { runId: 13 }),
    ]) {
      expect(change.rows).toBe(rows);
      expect(change.reload).toBe(false);
    }
  });
});

describe("times", () => {
  it("formats the day time", () => {
    expect(formatDayTime(10 * 3600 + 5 * 60 + 7)).toBe("10:05:07");
  });

  it("wraps the interval in 12 hours", () => {
    expect(siInterval(100, 160)).toBe(60);
    expect(siInterval(12 * 3600 - 30, 30)).toBe(60);
  });

  it("formats the interval", () => {
    expect(formatInterval(65)).toBe("1:05");
    expect(formatInterval(3600 + 65)).toBe("1:01:05");
  });
});

describe("cardReadout", () => {
  const card: ReadCard = { id: 1, siid: 123, starttime: 36000, finishtime: 36300, punches: [{ code: 31, time: 36060, msec: 0 }, { code: 32, time: 36200, msec: 0 }] };

  it("gives the elapsed and split times from the card start", () => {
    expect(cardReadout(card, undefined)).toEqual({
      check: undefined,
      start: "10:00:00",
      lines: [
        { label: "1", code: 31, time: "10:01:00", elapsed: "1:00", split: "1:00" },
        { label: "2", code: 32, time: "10:03:20", elapsed: "3:20", split: "2:20" },
        { label: "Finish", code: undefined, time: "10:05:00", elapsed: "5:00", split: "1:40", finish: true },
      ],
    });
  });

  it("uses the run start when the card has none", () => {
    const readout = cardReadout({ ...card, starttime: undefined, checktime: 35900 }, 35940);
    expect(readout).toMatchObject({ check: "09:58:20", start: "09:59:00" });
    expect(readout.lines[0]).toMatchObject({ elapsed: "2:00", split: "2:00" });
  });

  it("shows the 12 hour card times after the 24 hour run start", () => {
    const pm = 12 * 3600;
    const readout = cardReadout({ ...card, starttime: undefined, checktime: 35900 }, 35940 + pm);
    expect([readout.check, readout.start, ...readout.lines.map(line => line.time)])
      .toEqual(["21:58:20", "21:59:00", "22:01:00", "22:03:20", "22:05:00"]);
    expect(readout.lines[0]).toMatchObject({ elapsed: "2:00", split: "2:00" });
  });

  it("leaves the missing times empty", () => {
    const readout = cardReadout({ ...card, starttime: undefined, finishtime: undefined }, undefined);
    expect(readout.start).toBeUndefined();
    expect(readout.lines.at(-1)).toEqual({ label: "Finish", code: undefined, time: undefined, finish: true });
  });
});

describe("matchCourse", () => {
  it("matches the controls in order, skipping the extra punches", () => {
    expect(matchCourse([31, 99, 32, 33], [31, 32, 33])).toEqual([0, 2, 3]);
  });

  it("finds the punches out of order missing", () => {
    expect(matchCourse([32, 31, 33], [31, 32, 33])).toEqual([1, undefined, 2]);
  });

  it("matches the most controls when one is missing", () => {
    // A greedy match of 31 at the end would leave all the other controls missing.
    expect(matchCourse([32, 33, 34, 31], [31, 32, 33, 34])).toEqual([undefined, 0, 1, 2]);
  });

  it("matches the repeated codes", () => {
    expect(matchCourse([31, 32, 31, 33], [31, 33, 31])).toEqual([0, 3, undefined]);
    expect(matchCourse([31, 31], [31, 31])).toEqual([0, 1]);
  });

  it("matches the alternative codes", () => {
    expect(matchCourse([131, 32], [31, 32], { 131: 31 })).toEqual([0, 1]);
    expect(matchCourse([131, 32], [31, 32], { 131: 33 })).toEqual([undefined, 1]);
  });

  it("takes all controls missing without punches", () => {
    expect(matchCourse([], [31, 32])).toEqual([undefined, undefined]);
  });
});

describe("cardReadout course check", () => {
  const punches = [{ code: 31, time: 36060, msec: 0 }, { code: 50, time: 36100, msec: 0 }, { code: 32, time: 36200, msec: 0 }];
  const card: ReadCard = { id: 1, siid: 123, starttime: 36000, finishtime: 36300, punches };

  it("is OK with the extra punches, they have no number and no split", () => {
    const readout = cardReadout(card, undefined, [11, 31, 32, 901]);
    expect(readout.courseOk).toBe(true);
    expect(readout.lines.map(line => [line.label, line.code, line.extra, line.split])).toEqual([
      ["1", 31, undefined, "1:00"],
      ["", 50, true, undefined],
      ["2", 32, undefined, "2:20"],
      ["Finish", undefined, undefined, "1:40"],
    ]);
    expect(readout.lines[1].elapsed).toBe("1:40");
  });

  it("lists the course controls, the missing ones red, the extra punches before the next punched control", () => {
    const readout = cardReadout({ ...card, punches: [...punches, { code: 60, time: 36250, msec: 0 }] }, undefined, [30, 31, 40, 32, 41]);
    expect(readout.courseOk).toBe(false);
    expect(readout.lines.map(line => [line.label, line.code, line.missing ?? line.extra ?? false])).toEqual([
      ["1", 30, true],
      ["2", 31, false],
      ["3", 40, true],
      ["", 50, true],
      ["4", 32, false],
      ["5", 41, true],
      ["", 60, true],
      ["Finish", undefined, false],
    ]);
  });

  it("accepts the alternative codes and the controls out of order", () => {
    const codes = parseStationCodes('{"outOfOrder":[40],"alt":{"50":33}}');
    const readout = cardReadout(card, undefined, [31, 33, 40, 32], codes);
    expect(readout.courseOk).toBe(true);
    expect(readout.lines.map(line => [line.label, line.code, line.missing, line.outOfOrder])).toEqual([
      ["1", 31, undefined, undefined],
      ["2", 33, undefined, undefined],
      ["3", 40, true, true],
      ["4", 32, undefined, undefined],
      ["Finish", undefined, undefined, undefined],
    ]);
    expect(cardReadout(card, undefined, [31, 41, 40, 32], codes).courseOk).toBe(false);
  });

  it("is not checked without the course", () => {
    expect(cardReadout(card, undefined, undefined).courseOk).toBeUndefined();
    expect(cardReadout(card, undefined, []).courseOk).toBeUndefined();
    expect(cardReadout(card, undefined, []).lines.some(line => line.extra)).toBe(false);
  });
});
