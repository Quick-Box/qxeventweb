import { createSignal, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { HamburgerMenu } from "~/components/ui/hamburger-menu";
import { showToast } from "~/components/ui/toast";
import { useAuth } from "~/context/AuthContext";
import { useWsClient } from "~/context/WsClient";
import { EventConfig, eventDate, eventName, eventPlace, eventTime } from "~/lib/eventConfig";
import { downloadFile, fileName } from "~/lib/printHtml";
import { snapshotFileTitle } from "~/lib/pullDb";
import { errorMessage } from "~/lib/reactive";
import type { EventRecord } from "~/schema/event-record-schema";

interface EventInfoProps {
  eventId: () => number;
  eventConfig: EventConfig;
  eventRecord: () => EventRecord | undefined;
}

const EventInfoTab = ({ eventId, eventConfig, eventRecord }: EventInfoProps) => {
  const api = useQxEventApi();
  const { status } = useWsClient();
  const { user } = useAuth();
  /** Downloaded part of the QBE file, 0 to 1, undefined when no download is running. */
  const [progress, setProgress] = createSignal<number>();
  const downloading = () => progress() !== undefined;
  const percent = () => Math.floor((progress() ?? 0) * 100);

  const downloadQbe = async () => {
    const id = eventId();
    const name = eventName(eventConfig, eventRecord()) || `event-${id}`;
    setProgress(0);
    try {
      const { data, created } = await api.downloadEventDb(id, setProgress);
      downloadFile(data, `${fileName(snapshotFileTitle(name, created))}.qbe`, "application/octet-stream");
    } catch (error) {
      showToast({ title: "Download QBE error", description: errorMessage(error), variant: "destructive" });
    } finally {
      setProgress(undefined);
    }
  };

  return (
    <div class="shadow-lg rounded-lg p-6">
      <div class="flex items-center justify-between mb-4">
        <h2 class="text-2xl font-semibold">Event Information</h2>
        <HamburgerMenu
          items={[
            {
              label: "Download QBE",
              onClick: downloadQbe,
              // qxeventd provides the event DB to signed-in users only
              disabled: !user() || downloading() || status() !== "Connected",
            },
          ]}
        />
      </div>

      <Show when={downloading()}>
        <div class="mb-4">
          <div class="mb-1 flex justify-between text-sm">
            <span>{percent() === 0 ? "Preparing QBE..." : "Downloading QBE..."}</span>
            <span>{percent()} %</span>
          </div>
          <div
            class="h-2 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Download QBE"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent()}
          >
            <div class="h-full bg-primary" style={{ width: `${percent()}%` }} />
          </div>
        </div>
      </Show>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label class="block text-sm font-medium text-muted-foreground mb-1">Name</label>
          <p class="text-lg">{eventName(eventConfig, eventRecord()) || 'N/A'}</p>
        </div>

        <div>
          <label class="block text-sm font-medium text-muted-foreground mb-1">Place</label>
          <p class="text-lg">{eventPlace(eventConfig, eventRecord()) || 'N/A'}</p>
        </div>

        <div>
          <label class="block text-sm font-medium text-muted-foreground mb-1">Date</label>
          <p class="text-lg">{eventDate(eventConfig, eventRecord())?.toLocaleDateString() || 'N/A'}</p>
        </div>

        <div>
          <label class="block text-sm font-medium text-muted-foreground mb-1">Time</label>
          <p class="text-lg">{eventTime(eventConfig, eventRecord()) || 'N/A'}</p>
        </div>

        <div>
          <label class="block text-sm font-medium text-muted-foreground mb-1">Stages</label>
          <p class="text-lg">{eventConfig.stageCount}</p>
        </div>

        <div>
          <label class="block text-sm font-medium text-muted-foreground mb-1">Current stage</label>
          <p class="text-lg">{eventConfig.currentStage}</p>
        </div>
      </div>

      {eventConfig.stages.length > 0 && (
        <div class="mt-6">
          <h3 class="text-lg font-medium mb-3">Stage Information</h3>
          <div class="space-y-2">
            {eventConfig.stages.map((stage, index) => (
              <div class="flex justify-between items-center py-2 px-3 rounded">
                <span class="font-medium">Stage {index + 1}</span>
                <span>start: {stage.stageStart?.toLocaleString() ?? 'N/A'}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default EventInfoTab;
