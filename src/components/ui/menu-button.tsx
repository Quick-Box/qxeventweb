import { createSignal } from "solid-js";
import { Button, type ButtonProps } from "~/components/ui/button";
import { MenuPopup, type HamburgerMenuItem } from "~/components/ui/hamburger-menu";

/** Button with a text opening a dropdown list of actions, aligned to the left. */
export function MenuButton(props: { label: string; items: HamburgerMenuItem[]; disabled?: boolean; size?: ButtonProps["size"]; class?: string }) {
  const [isOpen, setIsOpen] = createSignal(false);

  return (
    <div class="relative">
      <Button
        size={props.size}
        class={props.class}
        disabled={props.disabled}
        onClick={() => setIsOpen(!isOpen())}
        aria-expanded={isOpen()}
      >
        {props.label}
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
        </svg>
      </Button>
      <MenuPopup items={props.items} open={isOpen()} onClose={() => setIsOpen(false)} class="left-0 text-sm" />
    </div>
  );
}
