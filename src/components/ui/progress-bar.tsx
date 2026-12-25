/** Progress bar with a text and percents above it. */
export function ProgressBar(props: { text: string; label: string; percent: number; class?: string }) {
  return (
    <div class={props.class}>
      <div class="mb-1 flex justify-between gap-2 text-sm">
        <span class="min-w-0 break-words">{props.text}</span>
        <span class="shrink-0">{props.percent} %</span>
      </div>
      <div
        class="h-2 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={props.percent}
      >
        <div class="h-full bg-primary" style={{ width: `${props.percent}%` }} />
      </div>
    </div>
  );
}
