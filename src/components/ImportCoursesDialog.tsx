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

export type CourseFileFormat = "iofXml" | "txt";

const FORMATS = {
  iofXml: { label: "OCAD IOF XML 3 file", accept: ".xml" },
  txt: { label: "OCAD courses TXT file", accept: ".txt" },
};

const TXT_EXAMPLE = [
  "H.S.H 2026 E3",
  "D10, H10\t2,4\t25\t4\tS1-168-165-172-100-F1",
  "H21A\t8,3\t180\t5\tS1-114-111-120-144-100-F1",
].join("\n");

/** Replaces the courses of the stage with those of a file exported by OCAD, then shows what has to be fixed by hand. */
export default function ImportCoursesDialog(props: {
  open: boolean;
  format: CourseFileFormat;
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
    const source = file();
    if (!source || !canImport()) return;
    const stage = props.stage;
    setImporting(true);
    try {
      const importFile = props.format === "txt" ? api.importCoursesTxt : api.importCourses;
      const result = await importFile(props.eventId, stage, await source.text());
      const warnings = courseImportWarnings(result);
      showToast({
        title: `${result.course_count} courses imported to stage ${stage}`,
        description: warnings.join(" ") || source.name,
        variant: warnings.length > 0 ? "warning" : "default",
        // Longer, there are names to read.
        duration: warnings.length > 0 ? 30_000 : undefined,
      });
      props.onImported();
      props.onClose();
    } catch (error) {
      showToast({ title: "Import courses error", description: `${source.name}: ${errorMessage(error)}`, variant: "destructive" });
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
            <TextFieldLabel>{FORMATS[props.format].label}</TextFieldLabel>
            <TextFieldInput
              type="file"
              accept={FORMATS[props.format].accept}
              disabled={importing()}
              onChange={(e: Event & { currentTarget: HTMLInputElement }) => setFile(e.currentTarget.files?.[0])}
            />
          </TextField>
          <Show when={props.format === "txt"}>
            <div class="min-w-0 space-y-2 text-sm text-muted-foreground">
              <div>
                A course on each line, with columns separated by tabs: classes, length in km, climb in m, number of controls, controls.
                The first line can be a title. The file has to be in UTF-8.
              </div>
              <pre class="overflow-x-auto rounded-md border p-2 text-xs" style={{ "tab-size": 10 }}>{TXT_EXAMPLE}</pre>
            </div>
          </Show>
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
