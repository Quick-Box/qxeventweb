import { createSignal, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import ClassesOverview from "~/components/ClassesOverview";
import ImportCoursesDialog, { type CourseFileFormat } from "~/components/ImportCoursesDialog";
import { StageSelect } from "~/components/StageSelect";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { useWsClient } from "~/context/WsClient";
import type { EventConfig } from "~/lib/eventConfig";
import { createLiveRows } from "~/lib/reactive";
import { radioControls } from "~/lib/stationCodes";
import type { EventRecord } from "~/schema/event-record-schema";

/** Overview of the working stage classes. */
export default function ClassesTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
  eventRecord: () => EventRecord | undefined;
  workingStage: () => number | undefined;
  setWorkingStage: (stage: number) => void;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();
  const [importOpen, setImportOpen] = createSignal(false);
  const [importFormat, setImportFormat] = createSignal<CourseFileFormat>("iofXml");
  const openImport = (format: CourseFileFormat) => {
    setImportFormat(format);
    setImportOpen(true);
  };

  const classes = createLiveRows({
    args: () => {
      const stage = props.workingStage();
      if (status() !== "Connected" || stage === undefined) return undefined;
      return { eventId: props.eventId, stage };
    },
    load: ({ eventId, stage }) => api.listClassOverviews(eventId, stage),
  });

  const stageConfig = () => {
    const stage = props.workingStage();
    return stage === undefined ? undefined : props.eventConfig().stages[stage - 1];
  };

  return (
    <div class="w-full space-y-4">
      <div class="flex items-center justify-between">
        <StageSelect
          stage={props.workingStage()}
          stageCount={props.eventConfig().stageCount}
          onChange={props.setWorkingStage}
          disabled={status() !== "Connected"}
        />
        <HamburgerMenu
          items={[
            {
              label: classes.loading() ? "Loading..." : "Refresh",
              onClick: classes.reload,
              disabled: classes.loading() || props.workingStage() === undefined || status() !== "Connected",
            },
            {
              label: "Import courses IOF-XML 3.0",
              onClick: () => openImport("iofXml"),
              disabled: props.workingStage() === undefined || status() !== "Connected",
            },
            {
              label: "Import courses TXT",
              onClick: () => openImport("txt"),
              disabled: props.workingStage() === undefined || status() !== "Connected",
            },
          ]}
        />
      </div>

      <ClassesOverview
        eventId={props.eventId}
        classes={classes}
        stageStart={stageConfig()?.stageStart}
        radioCodes={radioControls(stageConfig()?.stationCodes)}
      />

      <Show when={props.workingStage()}>
        {stage => (
          <ImportCoursesDialog
            open={importOpen()}
            format={importFormat()}
            onClose={() => setImportOpen(false)}
            eventId={props.eventId}
            eventRecord={props.eventRecord}
            stage={stage()}
            onImported={classes.reload}
          />
        )}
      </Show>
    </div>
  );
}
