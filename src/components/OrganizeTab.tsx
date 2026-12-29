import { createSignal } from "solid-js";
import ClassesTab from "~/components/ClassesTab";
import EventSettingsTab from "~/components/EventSettingsTab";
import RadioTab from "~/components/RadioTab";
import RunsTab from "~/components/RunsTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import type { ClassDef } from "~/lib/classDef";
import type { Listen } from "~/lib/emitter";
import type { EventConfig } from "~/lib/eventConfig";
import type { EventRecord } from "~/schema/event-record-schema";
import type { RecChng } from "~/schema/rpc-sql-schema";

/** Organizer's part of the event with its own second level tabs. */
export default function OrganizeTab(props: {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  eventId: number;
  eventConfig: () => EventConfig;
  reloadEventConfig: () => Promise<void>;
  eventRecord: () => EventRecord | undefined;
  workingStage: () => number | undefined;
  setWorkingStage: (stage: number) => void;
  onRecchng: Listen<RecChng>;
}) {
  // Kept here, so the choices survive switching the tabs.
  const [radioCode, setRadioCode] = createSignal<number | undefined>(undefined);
  const [radioClass, setRadioClass] = createSignal<ClassDef | undefined>(undefined);

  return (
    <Tabs value={props.activeTab} onChange={props.setActiveTab} class="w-full">
      <TabsList class="flex w-full flex-row">
        <TabsTrigger value="runs">Runs</TabsTrigger>
        <TabsTrigger value="classes">Classes</TabsTrigger>
        <TabsTrigger value="radio">Radio</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>

      <TabsContent value="runs" class="space-y-4">
        <RunsTab
          eventId={props.eventId}
          eventConfig={props.eventConfig}
          eventRecord={props.eventRecord}
          workingStage={props.workingStage}
          setWorkingStage={props.setWorkingStage}
          onRecchng={props.onRecchng}
        />
      </TabsContent>

      <TabsContent value="classes" class="space-y-4">
        <ClassesTab
          eventId={props.eventId}
          eventConfig={props.eventConfig}
          workingStage={props.workingStage}
          setWorkingStage={props.setWorkingStage}
        />
      </TabsContent>

      <TabsContent value="radio" class="space-y-4">
        <RadioTab
          eventId={props.eventId}
          eventConfig={props.eventConfig}
          workingStage={props.workingStage}
          setWorkingStage={props.setWorkingStage}
          code={radioCode()}
          setCode={setRadioCode}
          classDef={radioClass()}
          setClassDef={setRadioClass}
          onRecchng={props.onRecchng}
        />
      </TabsContent>

      <TabsContent value="settings" class="space-y-4">
        <EventSettingsTab
          eventId={props.eventId}
          eventConfig={props.eventConfig}
          eventRecord={props.eventRecord}
          reloadEventConfig={props.reloadEventConfig}
        />
      </TabsContent>
    </Tabs>
  );
}
