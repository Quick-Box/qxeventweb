import { describe, expect, it } from "vitest";
import { formatCourseCode, numberCourseCodes, freeStartSlots, parseClassDefs, parseClassOverviews, parseCourseCodes, parseCourseControls } from "./classDef";

describe("parseClassDefs", () => {
  it("reads the class start definitions regardless of column name casing", () => {
    const result = {
      fields: [{ name: "id" }, { name: "name" }, { name: "startTimeMin" }, { name: "startIntervalMin" }, { name: "lastStartTimeMin" }, { name: "mapCount" }],
      rows: [[7, "H21", 10, 2, 60, 30], [8, "H35", 10, 2, null, null]],
    } as never;
    expect(parseClassDefs(result)).toEqual([
      { id: 7, name: "H21", start: 10, interval: 2, lastStart: 60, mapCount: 30 },
      { id: 8, name: "H35", start: 10, interval: 2, lastStart: 0, mapCount: 0 },
    ]);
  });
});

describe("freeStartSlots", () => {
  const classDef = { id: 7, name: "H21", start: 10, interval: 2, lastStart: 12, mapCount: 4 };
  const MIN = 60 * 1000;

  it("offers the slots not taken", () => {
    expect(freeStartSlots(classDef, [12 * MIN, 13 * MIN, undefined])).toEqual([10 * MIN, 14 * MIN, 16 * MIN]);
  });

  it("offers the slots up to the last drawn one when the map count is not set", () => {
    expect(freeStartSlots({ ...classDef, lastStart: 16, mapCount: 0 }, [12 * MIN])).toEqual([10 * MIN, 14 * MIN, 16 * MIN]);
  });

  it("offers nothing when neither the map count is set nor the class drawn", () => {
    expect(freeStartSlots({ ...classDef, start: 0, lastStart: 0, mapCount: 0 }, [])).toEqual([]);
  });

  it("offers nothing without a start interval", () => {
    expect(freeStartSlots({ ...classDef, interval: 0 }, [])).toEqual([]);
  });
});

describe("parseClassOverviews", () => {
  it("reads the course and the runner counts, missing ones as empty or zero", () => {
    const result = {
      fields: [{ name: "id" }, { name: "name" }, { name: "startTimeMin" }, { name: "startIntervalMin" }, { name: "lastStartTimeMin" }, { name: "mapCount" }, { name: "courseId" }, { name: "courseName" }, { name: "courseLength" }, { name: "courseClimb" }, { name: "runners" }, { name: "finished" }],
      rows: [[7, "H21", 10, 2, 60, 30, 3, "A", 5400, "120", 12, "5"], [8, "H35", 10, 2, null, null, null, null, null, null, 0, null]],
    } as never;
    expect(parseClassOverviews(result)).toEqual([
      { id: 7, name: "H21", start: 10, interval: 2, lastStart: 60, mapCount: 30, courseId: 3, course: "A", length: 5400, climb: 120, runners: 12, finished: 5 },
      { id: 8, name: "H35", start: 10, interval: 2, lastStart: 0, mapCount: 0, courseId: undefined, course: "", length: 0, climb: 0, runners: 0, finished: 0 },
    ]);
  });
});

describe("course codes", () => {
  it("parses the codes in order", () => {
    const result = { fields: [{ name: "code" }], rows: [[11], [31], ["45"], [901]] } as never;
    expect(parseCourseCodes(result)).toEqual([11, 31, 45, 901]);
  });

  it("parses the radio flags regardless of their DB type", () => {
    const result = { fields: [{ name: "code" }, { name: "radio" }], rows: [[11, null], [31, true], [45, 1], [901, false]] } as never;
    expect(parseCourseControls(result)).toEqual([
      { code: 11, radio: false },
      { code: 31, radio: true },
      { code: 45, radio: true },
      { code: 901, radio: false },
    ]);
  });

  it("formats the start and finish codes", () => {
    expect([11, 31, 899, 901].map(formatCourseCode)).toEqual(["S1", "31", "899", "F1"]);
  });

  it("numbers the controls only", () => {
    expect(numberCourseCodes([11, 155, 149, 901].map(code => ({ code, radio: code === 149 })))).toEqual([
      { seq: undefined, label: "S1", radio: false },
      { seq: 1, label: "155", radio: false },
      { seq: 2, label: "149", radio: true },
      { seq: undefined, label: "F1", radio: false },
    ]);
  });
});
