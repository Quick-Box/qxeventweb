import { createSignal, For, Show } from "solid-js";
import menuIcon from "../../../assets/menu.svg";
import { theme } from "~/stores/theme";

export interface HamburgerMenuItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

/** List of actions below the menu button, its parent has to be positioned. */
export function MenuPopup(props: { items: HamburgerMenuItem[]; open: boolean; onClose: () => void; class?: string }) {
  return (
    <Show when={props.open}>
      {/* Click outside to close the menu */}
      <div class="fixed inset-0 z-40" onClick={() => props.onClose()} />
      <ul class={`absolute top-full z-50 mt-1 min-w-40 rounded-md border bg-background p-1 shadow-lg ${props.class ?? ""}`}>
        <For each={props.items}>
          {(item) => (
            <li>
              <button
                type="button"
                class="w-full rounded-sm px-3 py-2 text-left whitespace-nowrap hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                disabled={item.disabled}
                onClick={() => {
                  props.onClose();
                  item.onClick();
                }}
              >
                {item.label}
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** Button with a hamburger icon opening a dropdown list of actions, aligned to the right. */
export function HamburgerMenu(props: { items: HamburgerMenuItem[]; class?: string }) {
  const [isOpen, setIsOpen] = createSignal(false);

  return (
    <div class={`relative ${props.class ?? ""}`}>
      <button
        type="button"
        class="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-input hover:bg-accent"
        onClick={() => setIsOpen(!isOpen())}
        aria-label="Open menu"
        aria-expanded={isOpen()}
      >
        <img
          src={menuIcon}
          width="24px"
          height="24px"
          alt=""
          class={theme() === "light" ? "invert-0" : "invert"}
        />
      </button>

      <MenuPopup items={props.items} open={isOpen()} onClose={() => setIsOpen(false)} class="right-0" />
    </div>
  );
}
