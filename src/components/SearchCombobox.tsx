import { createSignal, createUniqueId, For, Show, type JSX } from "solid-js";
import { TextField, TextFieldInput, TextFieldLabel } from "~/components/ui/text-field";
import { useWsClient } from "~/context/WsClient";
import { createDebounced, createLiveRows } from "~/lib/reactive";

const SEARCH_DELAY_MS = 200;
const MIN_SEARCH_LENGTH = 3;

/** Text field searching the DB, the found items are offered in a list. */
export function SearchCombobox<T>(props: {
  label: string;
  placeholder: string;
  emptyMessage: string;
  disabled: boolean;
  /** Its reactive dependencies are not tracked. */
  search: (text: string) => Promise<T[]>;
  onSelect: (item: T) => void;
  /** Content of the item's row, a flex box. */
  children: (item: T) => JSX.Element;
}) {
  const { status } = useWsClient();
  const listId = createUniqueId();
  const optionId = (index: number) => `${listId}-${index}`;

  const [text, setText] = createSignal("");
  /** Text being searched, follows `text` once the typing pauses. */
  const [searched, setSearched] = createSignal("");
  const [isOpen, setIsOpen] = createSignal(false);
  const [active, setActive] = createSignal(0);
  let listRef: HTMLUListElement | undefined;

  const scheduleSearch = createDebounced(() => setSearched(text().trim()), SEARCH_DELAY_MS);

  // A single row, which keeps the found items together with the text they belong to.
  const search = createLiveRows({
    args: () => {
      const searchText = searched();
      if (status() !== "Connected" || searchText.length < MIN_SEARCH_LENGTH) return undefined;
      return { searchText };
    },
    load: async ({ searchText }) => [{ searchText, found: await props.search(searchText) }],
    onLoaded: () => setActive(0),
  });
  const found = () => search.rows()[0]?.found ?? [];
  /** The list belongs to the current text, the previous one stays shown until then. */
  const isCurrent = () => search.rows()[0]?.searchText === text().trim();
  const isListShown = () => isOpen() && !props.disabled && text().trim().length >= MIN_SEARCH_LENGTH;

  const message = () => {
    if (search.error()) return `Search error: ${search.error()}`;
    if (found().length > 0) return undefined;
    return isCurrent() ? props.emptyMessage : "Searching...";
  };

  const select = (item: T) => {
    setText("");
    setSearched("");
    setIsOpen(false);
    props.onSelect(item);
  };

  const moveActive = (step: number) => {
    const count = found().length;
    if (count === 0) return;
    setActive((active() + step + count) % count);
    listRef?.children[active()]?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      // Never submits the form, the item is only being searched for.
      e.preventDefault();
      const item = found()[active()];
      if (isListShown() && isCurrent() && !search.error() && item !== undefined) select(item);
    } else if (e.key === "Escape" && isListShown()) {
      // Closes only the list, not the dialog.
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (isListShown()) moveActive(e.key === "ArrowDown" ? 1 : -1);
      else setIsOpen(true);
    }
  };

  return (
    <div class="relative">
      <TextField
        value={text()}
        onChange={(value: string) => {
          setText(value);
          setIsOpen(true);
          scheduleSearch();
        }}
        disabled={props.disabled}
      >
        <TextFieldLabel>{props.label}</TextFieldLabel>
        {/* Native keydown listener, a delegated one would run too late to keep Escape from the dialog. */}
        <TextFieldInput
          placeholder={props.placeholder}
          autocomplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isListShown()}
          aria-controls={listId}
          aria-activedescendant={isListShown() && !message() ? optionId(active()) : undefined}
          on:keydown={onKeyDown}
          onBlur={() => setIsOpen(false)}
        />
      </TextField>
      <Show when={isListShown()}>
        <div
          class="absolute left-0 right-0 top-full z-50 mt-1 rounded-md border border-border bg-popover text-sm text-popover-foreground shadow-lg"
          // Keeps the focus in the input, its blur would close the list before the click.
          onMouseDown={(e) => e.preventDefault()}
        >
          <Show when={message()}>
            {(text) => <p class="px-3 py-2 text-muted-foreground">{text()}</p>}
          </Show>
          <ul ref={listRef} id={listId} role="listbox" class="max-h-64 overflow-y-auto" classList={{ hidden: !!message() }}>
            <For each={found()}>
              {(item, index) => (
                <li
                  id={optionId(index())}
                  role="option"
                  aria-selected={index() === active()}
                  class="flex cursor-pointer items-center gap-3 px-3 py-2"
                  classList={{ "bg-accent text-accent-foreground": index() === active() }}
                  onMouseMove={() => setActive(index())}
                  onClick={() => select(item)}
                >
                  {props.children(item)}
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </div>
  );
}
