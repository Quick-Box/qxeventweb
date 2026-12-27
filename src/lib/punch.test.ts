import { describe, expect, it } from "vitest";
import { formatPunchRunTime, parsePunchRows, UNREAL_TIME_MSEC } from "./punch";

describe("parsePunchRows", () => {
  it("reads the punches, also those without a runner", () => {
    const result = {
      fields: ["id", "code", "siId", "timeMs", "runTimeMs", "position", "firstName", "lastName", "registration", "class_name"].map(name => ({ name })),
      rows: [
        [2, 101, 777, 900000, 300000, 3, "Jan", "Novák", "ABC8001", "H21"],
        [1, 102, 888, 800000, null, null, null, null, null, null],
      ],
    } as never;
    expect(parsePunchRows(result)).toEqual([
      { id: 2, code: 101, siid: 777, timems: 900000, runtimems: 300000, position: 3, runner: "Novák Jan", registration: "ABC8001", className: "H21" },
      { id: 1, code: 102, siid: 888, timems: 800000, runtimems: undefined, position: undefined, runner: "", registration: "", className: "" },
    ]);
  });

  it("drops the times of a punch without a valid time", () => {
    const result = {
      fields: ["id", "code", "siId", "timeMs", "runTimeMs", "position", "firstName", "lastName", "registration", "class_name"].map(name => ({ name })),
      rows: [[1, 1000, 777, UNREAL_TIME_MSEC, UNREAL_TIME_MSEC - 43 * 60 * 1000, null, "Jan", "Novák", "ABC8001", "H21"]],
    } as never;
    const [row] = parsePunchRows(result);
    expect([row.timems, row.runtimems]).toEqual([undefined, undefined]);
  });
});

describe("formatPunchRunTime", () => {
  it("handles missing and negative times", () => {
    expect([undefined, 0, 65000, -65000].map(formatPunchRunTime)).toEqual(["", "0:00", "1:05", "-1:05"]);
  });
});
