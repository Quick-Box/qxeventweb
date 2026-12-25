import { createEffect, createSignal, Show } from "solid-js";
import { useQxEventApi } from "~/api/qxeventApi";
import { useAuth } from "~/context/AuthContext";
import { useWsClient } from "~/context/WsClient";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Table, type TableColumn } from "~/components/ui/table";
import { showToast } from "~/components/ui/toast";
import { listFutureOrisEvents, type OrisEvent } from "~/lib/oris";
import { createLiveRows, errorMessage } from "~/lib/reactive";

const columns: TableColumn<OrisEvent>[] = [
  { key: "date", header: "Date", cell: event => event.date, width: "100px" },
  {
    key: "name",
    header: "Name",
    cell: event => (
      <div class="leading-tight">
        {event.name}
        <Show when={event.place}><div class="text-xs opacity-60">{event.place}</div></Show>
      </div>
    ),
    sortFn: (a, b) => a.name.localeCompare(b.name),
  },
  { key: "organizer", header: "Club", cell: event => event.organizer, width: "80px", hidden: "hidden sm:table-cell" },
  { key: "sport", header: "Sport", cell: event => event.sport, width: "90px", hidden: "hidden sm:table-cell" },
  { key: "discipline", header: "Discipline", cell: event => event.discipline, width: "150px", hidden: "hidden sm:table-cell" },
];

/** Picks a future ORIS event and lets qxeventd import it. The import goes on when the dialog is closed meanwhile. */
export default function ImportEventDialog(props: { open: boolean; onClose: () => void }) {
  const api = useQxEventApi();
  const { user } = useAuth();
  const { status } = useWsClient();

  const events = createLiveRows({
    args: () => props.open ? {} : undefined,
    load: () => listFutureOrisEvents(),
  });

  const [selected, setSelected] = createSignal<OrisEvent>();
  const [importing, setImporting] = createSignal(false);
  createEffect(() => { if (!props.open && !importing()) setSelected(undefined); });

  const canImport = () => selected() !== undefined && !importing() && !events.loading() && status() === "Connected";

  const importEvent = async () => {
    const event = selected();
    if (!event || !canImport()) return;
    setImporting(true);
    try {
      // The new event's row comes to the events table with its recchng.
      const eventId = await api.createEventOrisImport(event.id, user()?.email || "");
      showToast({ title: `Import event ${eventId} success`, description: event.name });
      props.onClose();
    } catch (error) {
      showToast({ title: "Import event error", description: `${event.name}: ${errorMessage(error)}`, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={open => { if (!open) props.onClose(); }}>
      <DialogContent resizable>
        <DialogHeader>
          <DialogTitle>Import event from ORIS</DialogTitle>
        </DialogHeader>

        <Show when={events.error()}>
          <div class="text-red-600 p-2 border border-red-300 rounded bg-red-50">Load ORIS events error: {events.error()}</div>
        </Show>

        <div class="min-h-0 min-w-0 flex-1 overflow-auto pr-3 [scrollbar-gutter:stable] rounded-md table-border">
          <Table
            data={events.rows()}
            columns={columns}
            loading={events.loading()}
            emptyMessage="No events found"
            variant="striped"
            sortable={true}
            globalFilter={true}
            onRowClick={(event: OrisEvent) => { if (!importing()) setSelected(event); }}
            rowProps={(event: OrisEvent) => ({ class: event.id === selected()?.id ? "bg-muted font-bold" : undefined })}
          />
        </div>

        <div class="text-sm text-muted-foreground">
          <Show when={selected()} fallback="Click an event to select it.">
            {event => <>{importing() ? "Importing, it can take a minute: " : "Selected: "}{event().date} {event().name}</>}
          </Show>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={events.reload} disabled={events.loading() || importing()}>
            {events.loading() ? "Loading..." : "Refresh"}
          </Button>
          <Button variant="outline" onClick={props.onClose}>Close</Button>
          <Button onClick={importEvent} disabled={!canImport()}>{importing() ? "Importing..." : "Import"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
