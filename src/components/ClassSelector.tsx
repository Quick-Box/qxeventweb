import { FlexDropdown } from "~/components/ui/flexdropdown";
import { showToast } from "~/components/ui/toast";
import { useQxEventApi } from "~/api/qxeventApi";
import { useWsClient } from "~/context/WsClient";
import type { ClassDef } from "~/lib/classDef";
import { createLiveRows, errorMessage } from "~/lib/reactive";

/** Classes of the stage, the selected one is kept when they are loaded again, the first one is selected when it is not among them. */
export function ClassSelector(props: {
  classDef: () => ClassDef | undefined;
  setClassDef: (cd: ClassDef) => void;
  eventId: () => number;
  stage: () => number | undefined;
}) {
  const { status } = useWsClient();
  const api = useQxEventApi();

  const classes = createLiveRows({
    args: () => {
      const stage = props.stage();
      if (status() !== "Connected" || stage === undefined) return undefined;
      return { eventId: props.eventId(), stage };
    },
    load: ({ eventId, stage }) => api.listClasses(eventId, stage),
    onLoaded: classlist => {
      if (classlist.length === 0) return;
      // The start definition differs between stages, so the kept class is replaced by its loaded row.
      const selectedId = props.classDef()?.id;
      props.setClassDef(classlist.find(c => c.id === selectedId) ?? classlist[0]);
    },
    onError: error => showToast({ title: "Load classes error", description: errorMessage(error), variant: "destructive" }),
  });

  const selectClass = (name: string) => {
    const selectedClass = classes.rows().find(c => c.name === name);
    if (selectedClass) props.setClassDef(selectedClass);
  };

  return (
    <div class="w-full">
      {props.classDef() && (
        <FlexDropdown
          value={props.classDef()?.name ?? ""}
          options={classes.rows().map(c => c.name)}
          onSelect={selectClass}
          variant="default"
          fullWidth={true}
        />
      )}
    </div>
  );
}
