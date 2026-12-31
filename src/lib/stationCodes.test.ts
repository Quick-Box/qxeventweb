import { describe, expect, it } from "vitest";
import { parseAltCodesText, parseCodesText, parseStationCodes, radioControls, stationCodesText } from "./stationCodes";

const EMPTY = { start: [], finish: [], check: [], radio: [], outOfOrder: [], alt: {} };

describe("parseStationCodes", () => {
  it("reads the codes in ascending order", () => {
    const codes = parseStationCodes('{"start":[29],"radio":[101,45,901,45],"alt":{"131":31,"132":31}}');
    expect(codes).toEqual({ ...EMPTY, start: [29], radio: [45, 101, 901], alt: { 131: 31, 132: 31 } });
    expect(radioControls(codes)).toEqual([45, 101]);
    expect(stationCodesText(codes, "radio")).toBe("45, 101, 901");
    expect(stationCodesText(codes, "alt")).toBe("131=31, 132=31");
  });

  it("ignores invalid values", () => {
    for (const json of [undefined, "", "{", "null", "31", '{"radio":31,"check":[0,"x"],"alt":{"x":31,"131":0}}']) {
      expect(parseStationCodes(json)).toEqual(EMPTY);
    }
    expect(radioControls(undefined)).toEqual([]);
  });
});

describe("station codes text", () => {
  it("parses the codes", () => {
    expect(parseCodesText(" 45,31; 31 101,")).toEqual([31, 45, 101]);
    expect(parseCodesText("")).toEqual([]);
    for (const text of ["x", "0", "-1", "31.5", "131=31"]) expect(parseCodesText(text)).toBeUndefined();
  });

  it("parses the alternative codes", () => {
    expect(parseAltCodesText("131 = 31, 132=31 131=31")).toEqual({ 131: 31, 132: 31 });
    expect(parseAltCodesText("")).toEqual({});
    for (const text of ["131", "131=", "31=31", "131=31, 131=32", "0=31", "131=31=32"]) expect(parseAltCodesText(text)).toBeUndefined();
  });
});
