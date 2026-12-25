import { createEffect, createSignal, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { useAuth } from "~/context/AuthContext";
import { useWsClient } from "~/context/WsClient";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { ProgressBar } from "~/components/ui/progress-bar";
import { TextField, TextFieldInput, TextFieldLabel } from "~/components/ui/text-field";
import { showToast } from "~/components/ui/toast";
import { errorMessage } from "~/lib/reactive";

/** Creates an event from a QuickEvent *.qbe file. The import goes on when the dialog is closed meanwhile. */
export default function ImportQbeDialog(props: { open: boolean; onClose: () => void }) {
  const api = useQxEventApi();
  const { user } = useAuth();
  const { status } = useWsClient();

  const [file, setFile] = createSignal<File>();
  /** Uploaded part of the file, 0 to 1, undefined when no import is running. */
  const [progress, setProgress] = createSignal<number>();
  const importing = () => progress() !== undefined;
  const percent = () => Math.floor((progress() ?? 0) * 100);
  // The file input is empty when the dialog is opened again.
  createEffect(() => { if (!props.open) setFile(undefined); });

  const canImport = () => file() !== undefined && !importing() && status() === "Connected";

  const importEvent = async () => {
    const qbe = file();
    if (!qbe || !canImport()) return;
    setProgress(0);
    try {
      // The new event's row comes to the events table with its recchng.
      const eventId = await api.createEventQbeImport(await qbe.arrayBuffer(), user()?.email || "", setProgress);
      showToast({ title: `Import event ${eventId} success`, description: qbe.name });
      props.onClose();
    } catch (error) {
      showToast({ title: "Import event error", description: `${qbe.name}: ${errorMessage(error)}`, variant: "destructive" });
    } finally {
      setProgress(undefined);
    }
  };

  const progressText = () => percent() === 0 ? "Preparing QBE..." : percent() < 100 ? "Uploading QBE..." : "Installing QBE...";

  return (
    <Dialog open={props.open} onOpenChange={open => { if (!open) props.onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import event from QBE file</DialogTitle>
        </DialogHeader>

        <TextField>
          <TextFieldLabel>QuickEvent *.qbe file</TextFieldLabel>
          <TextFieldInput
            type="file"
            accept=".qbe"
            disabled={importing()}
            onChange={(e: Event & { currentTarget: HTMLInputElement }) => setFile(e.currentTarget.files?.[0])}
          />
        </TextField>

        <Show when={importing()}>
          <ProgressBar text={progressText()} label="Import QBE" percent={percent()} />
        </Show>

        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>Close</Button>
          <Button onClick={importEvent} disabled={!canImport()}>{importing() ? "Importing..." : "Import"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
