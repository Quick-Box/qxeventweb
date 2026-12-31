import { Show, createEffect, createMemo, createSignal, on } from "solid-js";
import { useAuth } from "~/context/AuthContext";
import { eventName, eventPlace, isEventOrganizer, isEventSpeaker } from "~/lib/eventConfig";
import type { ClassDef } from "~/lib/classDef";
import { useWsClient } from "~/context/WsClient";
import { createOpenedEvent } from "~/stores/openedEvent";
import { createReceiptPrinter } from "~/stores/receiptPrinter";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "~/components/ui/tabs";
import { StageControl } from "~/components/StageControl";
import EventInfoTab from "~/components/EventInfoTab";
import StartTab from "~/components/StartTab";
import ResultsTab from "~/components/ResultsTab";
import LateEntriesTab from "~/components/LateEntriesTab";
import RadioTab from "~/components/RadioTab";
import OrganizeTab from "~/components/OrganizeTab";

interface EventProps {
  event_id_str: string;
}

const OpenedEvent = (props: EventProps) => {
  const { user } = useAuth();

  // Derived from the route param, so navigating to another event reloads instead of keeping the old one.
  const eventId = () => parseInt(props.event_id_str);
  const { eventConfig, eventRecord, workingStage, setWorkingStage, loading, error, queuedLateEntries, reloadQueuedLateEntries, onRecchng } = createOpenedEvent(eventId);
  const { status } = useWsClient();
  // Here and not in the Cards tab, so the receipts are printed whichever tab is open.
  createReceiptPrinter({
    eventId,
    ready: () => status() === "Connected" && !loading() && !error() && eventRecord()?.id === eventId(),
    eventConfig,
    eventRecord,
    onRecchng,
  });
  const [activeTab, setActiveTab] = createSignal("start");
  // Kept here, so the choices survive switching the main tabs.
  const [organizeTab, setOrganizeTab] = createSignal("runs");
  const [radioCode, setRadioCode] = createSignal<number | undefined>(undefined);
  const [radioClass, setRadioClass] = createSignal<ClassDef | undefined>(undefined);
  // The station and class belong to the event DB, they must not be kept for another one.
  createEffect(on(loading, isLoading => {
    if (!isLoading) return;
    setRadioCode(undefined);
    setRadioClass(undefined);
  }));

  const isOrganizer = createMemo(() => isEventOrganizer(eventRecord(), user()?.email));
  const isSpeaker = createMemo(() => isEventSpeaker(eventRecord(), user()?.email));
  // The Radio and Organize tabs disappear when the user signs out or loses the role, even while they are open.
  const shownTab = () => {
    const tab = activeTab();
    return tab === "radio" && !isSpeaker() || tab === "organize" && !isOrganizer() ? "start" : tab;
  };

  return (
    <div class="flex w-full flex-col items-center justify-center p-4">
      <div class="flex flex-row w-full mb-6 justify-between">
        <div class="leading-tight">
          <p class="text-3xl font-bold">{eventName(eventConfig, eventRecord())}</p>
          {eventPlace(eventConfig, eventRecord()) && <p class="opacity-60">{eventPlace(eventConfig, eventRecord())}</p>}
        </div>
        <StageControl currentStage={() => eventConfig.currentStage} />
      </div>


      {loading() && (
        <div class="text-blue-600 mb-4">Loading event configuration...</div>
      )}

      {error() && (
        <div class="text-red-600 mb-4 p-2 border border-red-300 rounded bg-red-50">
          {error()}
        </div>
      )}

      {!loading() && !error() && eventRecord() && (
        <div class="w-full max-w-7xl">
          <Tabs value={shownTab()} onChange={setActiveTab} class="w-full">
            <TabsList class="flex w-full flex-row">
              <TabsTrigger value="start">Start</TabsTrigger>
              <TabsTrigger value="results">Results</TabsTrigger>
              <TabsTrigger value="event-info">Event</TabsTrigger>
              <TabsTrigger value="late_entries" disabled={!user()}>Late entries</TabsTrigger>
              <Show when={isSpeaker()}>
                <TabsTrigger value="radio">Radio</TabsTrigger>
              </Show>
              <Show when={isOrganizer()}>
                <TabsTrigger value="organize">Organize</TabsTrigger>
              </Show>
            </TabsList>

            <TabsContent value="event-info" class="space-y-4">
              <EventInfoTab eventId={eventId} eventConfig={eventConfig} eventRecord={eventRecord} />
            </TabsContent>

            <TabsContent value="start" class="space-y-4">
              <StartTab
                eventId={eventId()}
                eventConfig={() => eventConfig}
                eventRecord={eventRecord}
                stage={() => eventConfig.currentStage}
                queuedLateEntries={queuedLateEntries}
                onRecchng={onRecchng}
                onNewLateEntrySaved={() => setActiveTab("late_entries")}
              />
            </TabsContent>

            <TabsContent value="results" class="space-y-4">
              <ResultsTab
                eventId={eventId()}
                eventConfig={() => eventConfig}
                eventRecord={eventRecord}
                currentStage={() => eventConfig.currentStage}
                onRecchng={onRecchng}
              />
            </TabsContent>

            <TabsContent value="late_entries" class="space-y-4">
              <LateEntriesTab
                queuedLateEntries={queuedLateEntries}
                reloadQueuedLateEntries={reloadQueuedLateEntries}
                eventId={eventId()}
                eventConfig={() => eventConfig}
                eventRecord={eventRecord}
                stage={() => eventConfig.currentStage}
                onRecchng={onRecchng}
              />
            </TabsContent>

            <TabsContent value="radio" class="space-y-4">
              <RadioTab
                eventId={eventId()}
                eventConfig={() => eventConfig}
                workingStage={workingStage}
                setWorkingStage={setWorkingStage}
                code={radioCode()}
                setCode={setRadioCode}
                classDef={radioClass()}
                setClassDef={setRadioClass}
                onRecchng={onRecchng}
              />
            </TabsContent>

            <TabsContent value="organize" class="space-y-4">
              <OrganizeTab
                activeTab={organizeTab()}
                setActiveTab={setOrganizeTab}
                eventId={eventId()}
                eventConfig={() => eventConfig}
                eventRecord={eventRecord}
                workingStage={workingStage}
                setWorkingStage={setWorkingStage}
                onRecchng={onRecchng}
              />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
};

export default OpenedEvent;
