import { createEffect, createSignal, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { useWsClient } from "~/context/WsClient";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { TextField, TextFieldInput, TextFieldLabel } from "~/components/ui/text-field";
import { showToast } from "~/components/ui/toast";
import { courseImportWarnings } from "~/lib/courseImport";
import { errorMessage } from "~/lib/reactive";
import type { EventRecord } from "~/schema/event-record-schema";

/** Replaces the courses of the stage with those of an IOF XML 3.0 file exported by OCAD, then shows what has to be fixed by hand. */
export default function ImportCoursesDialog(props: {
  open: boolean;
  onClose: () => void;
  eventId: number;
  eventRecord: () => EventRecord | undefined;
  stage: number;
  onImported: () => void;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();

  const [file, setFile] = createSignal<File>();
  const [importing, setImporting] = createSignal(false);
  // The file input is empty when the dialog is opened again.
  createEffect(() => { if (!props.open) setFile(undefined); });

  // qxeventd refuses the import in the other modes.
  const isMaster = () => props.eventRecord()?.db_mode === "Master";
  const canImport = () => file() !== undefined && isMaster() && !importing() && status() === "Connected";

  const importCourses = async () => {
    const xml = file();
    if (!xml || !canImport()) return;
    const stage = props.stage;
    setImporting(true);
    try {
      const result = await api.importCourses(props.eventId, stage, await xml.text());
      const warnings = courseImportWarnings(result);
      showToast({
        title: `${result.course_count} courses imported to stage ${stage}`,
        description: warnings.join(" ") || xml.name,
        variant: warnings.length > 0 ? "warning" : "default",
        // Longer, there are names to read.
        duration: warnings.length > 0 ? 30_000 : undefined,
      });
      props.onImported();
      props.onClose();
    } catch (error) {
      showToast({ title: "Import courses error", description: `${xml.name}: ${errorMessage(error)}`, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={open => { if (!open) props.onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import courses to stage {props.stage}</DialogTitle>
        </DialogHeader>

        <Show
          when={isMaster()}
          fallback={
            <div class="text-sm text-muted-foreground">
              Courses can be imported only in Master DB mode, the event is in {props.eventRecord()?.db_mode} mode.
              <Show when={props.eventRecord()?.db_mode === "Replica"}> Import them in QuickEvent.</Show>
            </div>
          }
        >
          <TextField>
            <TextFieldLabel>OCAD IOF XML 3 file</TextFieldLabel>
            <TextFieldInput
              type="file"
              accept=".xml"
              disabled={importing()}
              onChange={(e: Event & { currentTarget: HTMLInputElement }) => setFile(e.currentTarget.files?.[0])}
            />
          </TextField>
          <div class="text-sm text-muted-foreground">All the current courses of stage {props.stage} will be replaced.</div>
        </Show>

        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>Close</Button>
          <Button onClick={importCourses} disabled={!canImport()}>{importing() ? "Importing..." : "Import"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
