import { For } from "solid-js";

/** Combo box choosing one of the event's stages. */
export function StageSelect(props: {
  stage: number | undefined;
  stageCount: number;
  onChange: (stage: number) => void;
  disabled?: boolean;
}) {
  return (
    <label class="flex items-center gap-2 text-sm font-medium whitespace-nowrap">
      Stage
      <select
        value={props.stage?.toString()}
        onChange={(e) => props.onChange(Number(e.currentTarget.value))}
        disabled={props.disabled}
        class="rounded-md border border-border bg-input px-3 py-2 text-sm"
      >
        <For each={Array.from({ length: props.stageCount }, (_, index) => index + 1)}>{stage => (
          <option value={stage.toString()}>{stage}</option>
        )}</For>
      </select>
    </label>
  );
}
