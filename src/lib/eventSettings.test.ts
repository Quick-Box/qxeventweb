import { describe, expect, it } from "vitest";
import { EventConfig } from "./eventConfig";
import { parseStationCodes } from "./stationCodes";
import { rpcMapToObject } from "./utils";
import { applySettingsEdit, joinDateTime, settingsFieldText, splitDateTime, stageStartField, stationCodesField } from "./eventSettings";

const config = (): EventConfig => ({
  name: "Spring Cup",
  place: "Brno",
  date: new Date(2026, 5, 1),
  time: "10:00",
  stageCount: 2,
  currentStage: 2,
  stages: [{ stageStart: new Date(2026, 5, 1, 10, 0, 0) }, {}],
});

describe("settingsFieldText", () => {
  it("formats the config values", () => {
    expect(settingsFieldText(config(), "date")).toBe("2026-06-01");
    expect(settingsFieldText(config(), "time")).toBe("10:00:00");
    expect(settingsFieldText(config(), "director")).toBe("");
    expect(settingsFieldText(config(), "currentStage")).toBe("2");
    expect(settingsFieldText(config(), stageStartField(1))).toBe("2026-06-01T10:00:00");
    expect(settingsFieldText(config(), stageStartField(2))).toBe("");
  });

  it("keeps an incomplete date and time", () => {
    expect(splitDateTime(joinDateTime("2026-06-01", undefined))).toEqual({ date: "2026-06-01", time: undefined });
    expect(splitDateTime(joinDateTime(undefined, "10:00:00"))).toEqual({ date: undefined, time: "10:00:00" });
    expect(joinDateTime(undefined, undefined)).toBe("");
  });
});

describe("applySettingsEdit", () => {
  it("returns only the changed values", () => {
    const { changes, errors } = applySettingsEdit(config(), { name: " Spring Cup ", place: "", director: "Eva" });
    expect(changes).toEqual([{ field: "place", value: "" }, { field: "director", value: "Eva" }]);
    expect(errors).toEqual({});
  });

  it("sends a stage start as a local date-time", () => {
    const { changes } = applySettingsEdit(config(), { [stageStartField(2)]: "2026-06-02T09:30:00" });
    const start = changes[0].value as Date & { utc_offset?: number };
    expect(start.getTime()).toBe(new Date(2026, 5, 2, 9, 30).getTime());
    expect(start.utc_offset).toBe(-start.getTimezoneOffset() || 0);
  });

  it("rejects cleared and invalid values", () => {
    const { changes, errors } = applySettingsEdit(config(), {
      name: "", date: "", time: "", currentStage: "3", [stageStartField(1)]: "", [stageStartField(2)]: "2026-06-02T",
    });
    expect(changes).toEqual([]);
    expect(Object.keys(errors).sort()).toEqual(["date", "name", "currentStage", stageStartField(1), stageStartField(2), "time"].sort());
    expect(applySettingsEdit(config(), { [stageStartField(1)]: "2017-06-02T10:00:00" }).errors[stageStartField(1)]).toBeDefined();
  });

  it("sends all the station codes of a changed stage", () => {
    const withCodes = { ...config(), stages: [{ stationCodes: parseStationCodes('{"check":[5],"radio":[31,45]}') }, {}] };
    expect(settingsFieldText(withCodes, stationCodesField(1, "radio"))).toBe("31, 45");
    expect(settingsFieldText(withCodes, stationCodesField(2, "alt"))).toBe("");
    const { changes, errors } = applySettingsEdit(withCodes, { [stationCodesField(1, "radio")]: "45 101", [stationCodesField(1, "alt")]: "131=31" });
    expect(errors).toEqual({});
    expect(changes.map(({ field, value }) => [field, rpcMapToObject(value)])).toEqual([
      ["stages/1/stationCodes", { start: [], finish: [], check: [5], radio: [45, 101], outOfOrder: [], alt: { 131: 31 } }],
    ]);
    // the same codes written in another way
    expect(applySettingsEdit(withCodes, { [stationCodesField(1, "radio")]: "45,31" })).toEqual({ changes: [], errors: {} });
  });

  it("does not send the station codes of a stage with an invalid one", () => {
    const { changes, errors } = applySettingsEdit(config(), {
      [stationCodesField(1, "radio")]: "31", [stationCodesField(1, "alt")]: "131", [stationCodesField(2, "finish")]: "x",
    });
    expect(changes).toEqual([]);
    expect(Object.keys(errors)).toEqual([stationCodesField(1, "alt"), stationCodesField(2, "finish")]);
  });

  it("changes the current stage", () => {
    expect(applySettingsEdit(config(), { currentStage: "1" }).changes).toEqual([{ field: "currentStage", value: 1 }]);
  });
});
