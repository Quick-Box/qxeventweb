import { withOffset, type RpcValue } from "libshv-js";
import { normalizeTime } from "~/components/ui/date-time-field";
import { parseDate, type EventConfig } from "~/lib/eventConfig";
import { formatLocalDate } from "~/lib/utils";

const TEXT_FIELDS = ["name", "place", "country", "director", "mainReferee"] as const;
type StageStartField = `stages/${number}/startDateTime`;
/** Editable value of the event config, named by its path in qxeventd's `config` node. */
export type SettingsField = typeof TEXT_FIELDS[number] | "date" | "time" | "currentStage" | StageStartField;

/** Edited texts, a field not edited yet is missing. */
export type SettingsEdit = Partial<Record<SettingsField, string>>;

export type SettingsChange = { field: SettingsField; value: RpcValue };

export type SettingsEditResult = {
  changes: SettingsChange[];
  errors: Partial<Record<SettingsField, string>>;
};

/** SHV RPC cannot send a date-time before 2018-02-02. */
const MIN_STAGE_START = new Date(2018, 1, 3);

export const stageStartField = (stage: number): StageStartField => `stages/${stage}/startDateTime`;

/** Text `YYYY-MM-DDTHH:MM:SS` of a local date and time, either part can be missing while it is edited. */
export function joinDateTime(date: string | undefined, time: string | undefined): string {
  return date || time ? `${date ?? ""}T${time ?? ""}` : "";
}

export function splitDateTime(text: string): { date: string | undefined; time: string | undefined } {
  const [date, time] = text.split("T");
  return { date: date || undefined, time: time || undefined };
}

/** Text of the config value as shown in the form, empty when it is not set. */
export function settingsFieldText(config: EventConfig, field: SettingsField): string {
  switch (field) {
    case "currentStage": return config.currentStage.toString();
    case "date": return config.date ? formatLocalDate(config.date) : "";
    case "time": return normalizeTime(/^\d{2}:\d{2}(:\d{2})?/.exec(config.time ?? "")?.[0] ?? "") ?? "";
    case "name":
    case "place":
    case "country":
    case "director":
    case "mainReferee": return config[field] ?? "";
    default: {
      const start = config.stages[Number(field.split("/")[1]) - 1]?.stageStart;
      return start ? joinDateTime(formatLocalDate(start), start.toTimeString().slice(0, 8)) : "";
    }
  }
}

/**
 * Validates the edit and finds the values changed by it. Only the changed fields are validated, so an incomplete config
 * can be edited one by one.
 */
export function applySettingsEdit(config: EventConfig, edit: SettingsEdit): SettingsEditResult {
  const changes: SettingsChange[] = [];
  const errors: SettingsEditResult["errors"] = {};

  /** The new text of a changed field. */
  const changedText = (field: SettingsField): string | undefined => {
    const text = edit[field]?.trim();
    return text === settingsFieldText(config, field).trim() ? undefined : text;
  };

  for (const field of TEXT_FIELDS) {
    const text = changedText(field);
    if (text === undefined) continue;
    if (field === "name" && !text) errors.name = "Name is required";
    else changes.push({ field, value: text });
  }

  // qxeventd cannot clear a date or time.
  for (const field of ["date", "time"] as const) {
    const text = changedText(field);
    if (text === undefined) continue;
    if (!text) errors[field] = `Enter the ${field}, it cannot be cleared`;
    else changes.push({ field, value: text });
  }

  for (let stage = 1; stage <= config.stageCount; stage++) {
    const field = stageStartField(stage);
    const text = changedText(field);
    if (text === undefined) continue;
    const { date, time } = splitDateTime(text);
    const start = date && time ? parseDate(text) : undefined;
    if (!start) errors[field] = "Enter both date and time";
    else if (start < MIN_STAGE_START) errors[field] = "The date is too old";
    else changes.push({ field, value: withOffset(start, -start.getTimezoneOffset()) });
  }

  const currentText = changedText("currentStage");
  if (currentText !== undefined) {
    const stage = Number(currentText);
    if (Number.isInteger(stage) && stage >= 1 && stage <= config.stageCount) changes.push({ field: "currentStage", value: stage });
    else errors.currentStage = `Choose a stage from 1 to ${config.stageCount}`;
  }

  return { changes, errors };
}
