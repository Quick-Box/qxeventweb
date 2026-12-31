import CardsTab from "~/components/CardsTab";
import ClassesTab from "~/components/ClassesTab";
import EventSettingsTab from "~/components/EventSettingsTab";
import RunsTab from "~/components/RunsTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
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
  eventRecord: () => EventRecord | undefined;
  workingStage: () => number | undefined;
  setWorkingStage: (stage: number) => void;
  onRecchng: Listen<RecChng>;
}) {
  return (
    <Tabs value={props.activeTab} onChange={props.setActiveTab} class="w-full">
      <TabsList class="flex w-full flex-row">
        <TabsTrigger value="runs">Runs</TabsTrigger>
        <TabsTrigger value="classes">Classes</TabsTrigger>
        <TabsTrigger value="cards">Cards</TabsTrigger>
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
          eventRecord={props.eventRecord}
          workingStage={props.workingStage}
          setWorkingStage={props.setWorkingStage}
        />
      </TabsContent>

      <TabsContent value="cards" class="space-y-4">
        <CardsTab
          eventId={props.eventId}
          eventConfig={props.eventConfig}
          eventRecord={props.eventRecord}
          workingStage={props.workingStage}
          setWorkingStage={props.setWorkingStage}
          onRecchng={props.onRecchng}
        />
      </TabsContent>

      <TabsContent value="settings" class="space-y-4">
        <EventSettingsTab
          eventId={props.eventId}
          eventConfig={props.eventConfig}
          eventRecord={props.eventRecord}
        />
      </TabsContent>
    </Tabs>
  );
}
