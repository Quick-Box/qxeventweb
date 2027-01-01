import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { Button } from "~/components/ui/button";
import { DateTimeField } from "~/components/ui/date-time-field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { TextField, TextFieldErrorMessage, TextFieldInput, TextFieldLabel } from "~/components/ui/text-field";
import { showToast } from "~/components/ui/toast";
import { useAuth } from "~/context/AuthContext";
import { useWsClient } from "~/context/WsClient";
import { isEventOwner, type EventConfig } from "~/lib/eventConfig";
import { applySettingsEdit, joinDateTime, settingsFieldText, splitDateTime, stageStartField, stationCodesField, type SettingsEdit, type SettingsField } from "~/lib/eventSettings";
import { errorMessage } from "~/lib/reactive";
import type { StationCodes } from "~/lib/stationCodes";
import type { EventRecord } from "~/schema/event-record-schema";

const STATION_CODE_FIELDS: { key: keyof StationCodes; label: string; placeholder?: string }[] = [
  { key: "start", label: "Start stations" },
  { key: "finish", label: "Finish stations" },
  { key: "check", label: "Check stations" },
  { key: "radio", label: "Radio controls" },
  { key: "outOfOrder", label: "Controls out of order" },
  { key: "alt", label: "Alternative codes", placeholder: "e.g. 131=31" },
];

type SettingsTab = "event" | "stages" | "codes";

/** Tab where the settings field is edited. */
function fieldTab(field: string): SettingsTab {
  if (field.includes("/stationCodes/")) return "codes";
  return field === "currentStage" || field.endsWith("/startDateTime") ? "stages" : "event";
}

/** Event config edited by the event owner, read only for the organizers. The fields not edited follow the live changes of the config. */
export default function EventSettingsTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
  eventRecord: () => EventRecord | undefined;
}) {
  const api = useQxEventApi();
  const { user } = useAuth();
  const { status } = useWsClient();
  const [edit, setEdit] = createSignal<SettingsEdit>({});
  const [saving, setSaving] = createSignal(false);
  /** Everything is sent, waiting for the config with the saved values. */
  const [confirming, setConfirming] = createSignal(false);

  const result = createMemo(() => applySettingsEdit(props.eventConfig(), edit()));
  const isOwner = () => isEventOwner(props.eventRecord(), user()?.email);
  const isReplica = () => props.eventRecord()?.db_mode === "Replica";
  // qxeventd refuses to set the config in the other modes.
  const isEditableMode = () => isReplica() || props.eventRecord()?.db_mode === "Master";
  const disabled = () => !isOwner() || !isEditableMode() || saving() || status() !== "Connected";
  const canSave = () => !disabled() && result().changes.length > 0 && Object.keys(result().errors).length === 0;
  const stages = createMemo(() => Array.from({ length: props.eventConfig().stageCount }, (_, i) => i + 1));

  const tabHasError = (tab: SettingsTab) => Object.keys(result().errors).some(field => fieldTab(field) === tab);

  const fieldText = (field: SettingsField) => edit()[field] ?? settingsFieldText(props.eventConfig(), field);
  const setText = (field: SettingsField, value: string) => setEdit(prev => ({ ...prev, [field]: value }));

  // The saved values come with the config reloaded on recchng, in Replica DB mode once QuickEvent confirms them.
  // There is no timeout, the page can be reloaded if they never come.
  createEffect(() => {
    if (!confirming() || result().changes.length > 0) return;
    setConfirming(false);
    setSaving(false);
    setEdit({});
    showToast({ title: "Settings saved" });
  });

  const save = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!canSave()) return;
    const { changes } = result();
    setSaving(true);
    try {
      await api.saveEventConfig(props.eventId, changes);
      setConfirming(true);
    } catch (error) {
      // The edits are kept, those already saved are not changes anymore once the config is reloaded by its recchng.
      showToast({ title: "Save settings error", description: errorMessage(error), variant: "destructive" });
      setSaving(false);
    }
  };

  const Field = (p: { field: SettingsField; label: string; placeholder?: string }) => (
    <TextField
      class="min-w-0"
      value={fieldText(p.field)}
      onChange={(value: string) => setText(p.field, value)}
      disabled={disabled()}
      validationState={result().errors[p.field] ? "invalid" : "valid"}
    >
      <TextFieldLabel>{p.label}</TextFieldLabel>
      <TextFieldInput type="text" autocomplete="off" placeholder={p.placeholder} />
      <TextFieldErrorMessage>{result().errors[p.field]}</TextFieldErrorMessage>
    </TextField>
  );

  const SettingsTabTrigger = (p: { tab: SettingsTab; label: string }) => (
    <TabsTrigger value={p.tab} class={tabHasError(p.tab) ? "text-destructive data-[selected]:text-destructive" : undefined}>
      {p.label}
    </TabsTrigger>
  );

  const FieldError = (p: { text: string | undefined }) => (
    <Show when={p.text}><div class="mt-1 text-xs text-destructive">{p.text}</div></Show>
  );

  const StageStartField = (p: { stage: number }) => {
    const field = () => stageStartField(p.stage);
    const value = () => splitDateTime(fieldText(field()));
    return (
      <div class="min-w-0">
        <DateTimeField
          label={`Stage ${p.stage} start`}
          date={value().date}
          time={value().time}
          onDateChange={date => setText(field(), joinDateTime(date, value().time))}
          onTimeChange={time => setText(field(), joinDateTime(value().date, time))}
          disabled={disabled()}
        />
        <FieldError text={result().errors[field()]} />
      </div>
    );
  };

  return (
    // Validated by applySettingsEdit, the browser would refuse to save anything when a saved start has non-zero seconds.
    <form class="w-full space-y-6" noValidate onSubmit={save}>
      <Show when={!isOwner() || !isEditableMode()}>
        <div class="rounded-md border border-border p-3 text-sm text-muted-foreground">
          <Show when={isOwner()} fallback="Settings can be changed only by the event owner.">
            Settings can be changed only in Master or Replica DB mode, the event is in {props.eventRecord()?.db_mode} mode.
          </Show>
        </div>
      </Show>

      {/* All tabs are saved together, those with an error are marked as the error can be on a hidden one. */}
      <Tabs defaultValue="event" class="w-full">
        <TabsList>
          <SettingsTabTrigger tab="event" label="Event" />
          <SettingsTabTrigger tab="stages" label="Stages" />
          <SettingsTabTrigger tab="codes" label="Codes" />
        </TabsList>

        <TabsContent value="event" class="mt-4">
          <div class="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
            <div class="min-w-0 space-y-4">
              <Field field="name" label="Name *" />
              <Field field="place" label="Place" />
              <Field field="country" label="Country" />
              <div class="min-w-0">
                <DateTimeField
                  label="Date"
                  date={fieldText("date") || undefined}
                  time={fieldText("time") || undefined}
                  onDateChange={date => setText("date", date ?? "")}
                  onTimeChange={time => setText("time", time ?? "")}
                  disabled={disabled()}
                />
                <FieldError text={result().errors.date ?? result().errors.time} />
              </div>
            </div>

            <div class="min-w-0 space-y-4">
              <Field field="director" label="Director" />
              <Field field="mainReferee" label="Main referee" />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="stages" class="mt-4 max-w-sm space-y-4">
          <div class="min-w-0">
            <label class="flex flex-col gap-1 text-sm font-medium leading-none">
              Current stage
              <select
                onChange={e => setText("currentStage", e.currentTarget.value)}
                disabled={disabled() || isReplica()}
                class="h-10 w-24 rounded-md border border-border bg-input px-3 py-2 text-sm font-normal disabled:cursor-not-allowed disabled:opacity-50"
              >
                {/* The stage chosen before the event lost it, shown with the error. */}
                <Show when={Number(fieldText("currentStage")) > stages().length}>
                  <option value={fieldText("currentStage")} selected>{fieldText("currentStage")}</option>
                </Show>
                <For each={stages()}>
                  {stage => <option value={stage} selected={fieldText("currentStage") === String(stage)}>{stage}</option>}
                </For>
              </select>
            </label>
            <FieldError text={result().errors.currentStage} />
            <Show when={isOwner() && isReplica()}>
              <div class="mt-1 text-xs text-muted-foreground">Current stage can be changed only in QuickEvent in Replica DB mode.</div>
            </Show>
          </div>
          <For each={stages()}>{stage => <StageStartField stage={stage} />}</For>
        </TabsContent>

        <TabsContent value="codes" class="mt-4">
          <div class="space-y-4">
            <div class="text-xs text-muted-foreground">
              Station codes separated by a comma. An alternative code is accepted instead of the control one, 131=31 means that 131 is punched instead of 31.
            </div>
            <For each={stages()}>
              {stage => (
                <fieldset class="min-w-0">
                  <legend class="mb-2 text-sm font-medium">Stage {stage}</legend>
                  <div class="grid grid-cols-[repeat(auto-fill,10rem)] gap-x-4 gap-y-3">
                    <For each={STATION_CODE_FIELDS}>
                      {({ key, label, placeholder }) => <Field field={stationCodesField(stage, key)} label={label} placeholder={placeholder} />}
                    </For>
                  </div>
                </fieldset>
              )}
            </For>
          </div>
        </TabsContent>
      </Tabs>

      <Show when={isOwner()}>
        <div class="flex justify-end">
          <Button type="submit" disabled={!canSave()}>
            <Show when={saving()} fallback="Save">
              <span class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
              Saving...
            </Show>
          </Button>
        </div>
      </Show>
    </form>
  );
}
