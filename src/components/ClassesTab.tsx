import { useQxEventApi } from "~/api/qxeventApi";
import ClassesOverview from "~/components/ClassesOverview";
import { StageSelect } from "~/components/StageSelect";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { useWsClient } from "~/context/WsClient";
import type { EventConfig } from "~/lib/eventConfig";
import { createLiveRows } from "~/lib/reactive";

/** Overview of the working stage classes. */
export default function ClassesTab(props: {
  eventId: number;
  eventConfig: () => EventConfig;
  workingStage: () => number | undefined;
  setWorkingStage: (stage: number) => void;
}) {
  const api = useQxEventApi();
  const { status } = useWsClient();

  const classes = createLiveRows({
    args: () => {
      const stage = props.workingStage();
      if (status() !== "Connected" || stage === undefined) return undefined;
      return { eventId: props.eventId, stage };
    },
    load: ({ eventId, stage }) => api.listClassOverviews(eventId, stage),
  });

  const stageStart = () => {
    const stage = props.workingStage();
    return stage === undefined ? undefined : props.eventConfig().stages[stage - 1]?.stageStart;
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
          ]}
        />
      </div>

      <ClassesOverview
        eventId={props.eventId}
        classes={classes}
        stageStart={stageStart()}
      />
    </div>
  );
}
