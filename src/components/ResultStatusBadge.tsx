import { Show } from "solid-js";
import type { ResultStatus } from "~/lib/results";

/**
 * Badge of the run status, nothing when there is none yet.
 * With `onClick` it is a button, the click doesn't get to the table row under it.
 */
export function ResultStatusBadge(props: { status: ResultStatus | undefined; onClick?: () => void; title?: string }) {
  const badge = () => (
    <span class={`inline-block w-10 rounded px-1 text-center text-xs font-semibold ${props.status === "OK" ? "status-ok" : "status-error"}`}>
      {props.status}
    </span>
  );
  return (
    <Show when={props.status}>
      <Show when={props.onClick} fallback={badge()}>
        {onClick => (
          <button type="button" class="cursor-pointer" title={props.title} onClick={e => { e.stopPropagation(); onClick()(); }}>
            {badge()}
          </button>
        )}
      </Show>
    </Show>
  );
}
