import { FlexDropdown } from "~/components/ui/flexdropdown";
import { showToast } from "~/components/ui/toast";
import { useQxEventApi } from "~/api/qxeventApi";
import { useWsClient } from "~/context/WsClient";
import type { ClassDef } from "~/lib/classDef";
import { createLiveRows, errorMessage } from "~/lib/reactive";

const ALL_CLASSES = "All classes";

/**
 * Classes of the stage, the selected one is kept when they are loaded again. When it is not among them, the first one is selected,
 * or all the classes when `onSelectAll` is set.
 */
export function ClassSelector(props: {
  classDef: () => ClassDef | undefined;
  setClassDef: (cd: ClassDef) => void;
  /** Offers all the classes too, `classDef` is undefined for them. */
  onSelectAll?: () => void;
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
      // The start definition differs between stages, so the kept class is replaced by its loaded row.
      const selectedId = props.classDef()?.id;
      const selected = classlist.find(c => c.id === selectedId);
      if (selected) props.setClassDef(selected);
      else if (props.onSelectAll) props.onSelectAll();
      else if (classlist.length > 0) props.setClassDef(classlist[0]);
    },
    onError: error => showToast({ title: "Load classes error", description: errorMessage(error), variant: "destructive" }),
  });

  const selectClass = (name: string) => {
    if (props.onSelectAll && name === ALL_CLASSES) {
      props.onSelectAll();
      return;
    }
    const selectedClass = classes.rows().find(c => c.name === name);
    if (selectedClass) props.setClassDef(selectedClass);
  };

  return (
    <div class="w-full">
      {(props.classDef() || props.onSelectAll) && (
        <FlexDropdown
          value={props.classDef()?.name ?? (props.onSelectAll ? ALL_CLASSES : "")}
          options={[...(props.onSelectAll ? [ALL_CLASSES] : []), ...classes.rows().map(c => c.name)]}
          onSelect={selectClass}
          variant="default"
          fullWidth={true}
        />
      )}
    </div>
  );
}
