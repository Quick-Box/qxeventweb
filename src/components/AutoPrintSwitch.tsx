import { createSignal, For, Match, Show, Switch } from "solid-js";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { SwitchField } from "~/components/ui/switch";
import { showToast } from "~/components/ui/toast";
import { cardPrintHtml } from "~/lib/cardPrint";
import { printHtml } from "~/lib/printHtml";
import { errorMessage } from "~/lib/reactive";
import { autoPrintEvent, setAutoPrintEvent } from "~/stores/receiptPrinter";

const testReceiptHtml = () => cardPrintHtml({
  title: "Test receipt",
  siid: 123456,
  readout: {
    start: "10:00:00",
    lines: [
      { label: "1", code: 31, time: "10:01:30", elapsed: "1:30", split: "1:30" },
      { label: "2", code: 32, time: "10:04:00", elapsed: "4:00", split: "2:30" },
      { label: "Finish", time: "10:05:00", elapsed: "5:00", split: "1:00", finish: true },
    ],
  },
  footer: `Printed ${new Date().toLocaleString()}`,
});

/** Commands starting a browser that prints this page without the print dialog. */
function kioskCommands(): { system: string; command: string }[] {
  const url = `${window.location.origin}${window.location.pathname}`;
  return [
    { system: "Windows", command: `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="%LOCALAPPDATA%\\qx-print" "${url}"` },
    { system: "Linux", command: `chromium --kiosk-printing --user-data-dir="$HOME/.qx-print" "${url}"` },
  ];
}

function KioskHelp() {
  return (
    <div class="min-w-0 space-y-2 text-sm">
      <p>
        To print without the print dialog, start Chrome, Chromium or Edge with the command below (on Windows e.g. as a shortcut)
        and switch the automatic printing on there. Set the receipt printer as the default one.
      </p>
      <For each={kioskCommands()}>
        {({ system, command }) => (
          <div>
            <p class="text-muted-foreground">{system}</p>
            <code class="block select-all break-all rounded border p-2 text-xs">{command}</code>
          </div>
        )}
      </For>
    </div>
  );
}

/** Switches the automatic printing of receipts, it is switched on after the user confirms that a test receipt was printed well. */
export default function AutoPrintSwitch(props: { eventId: number; isReplica: boolean }) {
  const [step, setStep] = createSignal<"closed" | "printing" | "confirm" | "help">("closed");
  const enabled = () => autoPrintEvent() === props.eventId;

  const printTest = async () => {
    setStep("printing");
    try {
      await printHtml(testReceiptHtml(), "Test receipt");
      // The dialog may have been closed meanwhile.
      if (step() === "printing") setStep("confirm");
    } catch (error) {
      setStep("closed");
      showToast({ title: "Print test receipt error", description: errorMessage(error), variant: "destructive" });
    }
  };

  const change = (checked: boolean) => {
    if (checked) void printTest();
    else setAutoPrintEvent(undefined);
  };

  const confirm = () => {
    setAutoPrintEvent(props.eventId);
    setStep("closed");
  };

  const close = () => setStep("closed");

  return (
    <>
      <SwitchField label="Print receipts automatically" checked={enabled()} onChange={change} />
      <Dialog open={step() !== "closed"} onOpenChange={(open) => { if (!open) close(); }}>
        <DialogContent class="max-w-lg">
          <DialogHeader>
            <DialogTitle>Automatic printing of receipts</DialogTitle>
          </DialogHeader>
          <Switch>
            <Match when={step() === "printing"}>
              <p class="text-sm">Printing a test receipt...</p>
            </Match>
            <Match when={step() === "confirm"}>
              <p class="text-sm">Was the test receipt printed without a dialog, on the right printer, and cut?</p>
              <Show when={props.isReplica}>
                <p class="text-sm text-warn">
                  QuickEvent can print the receipts too. Switch its automatic printing off to print all of them in browsers,
                  its older versions would print each receipt once more.
                </p>
              </Show>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setStep("help")}>No</Button>
                <Button type="button" onClick={confirm}>Yes, switch it on</Button>
              </DialogFooter>
            </Match>
            <Match when={step() === "help"}>
              <KioskHelp />
              <p class="text-sm">The paper is cut by the printer driver, set it to cut after each job (document), not after each page.</p>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={close}>Close</Button>
                <Button type="button" onClick={printTest}>Print again</Button>
              </DialogFooter>
            </Match>
          </Switch>
        </DialogContent>
      </Dialog>
    </>
  );
}
