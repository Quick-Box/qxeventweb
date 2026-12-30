import { Index, createMemo, createSignal, createEffect } from "solid-js";
import { A } from "@solidjs/router";
import QRCode from "qrcode";

import { Button } from "~/components/ui/button";
import {
  Table,
  TableColumn,
} from "~/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  TextField,
  TextFieldInput,
  TextFieldLabel,
} from "~/components/ui/text-field";
import { showToast } from "~/components/ui/toast";
import { DateTimeField } from "~/components/ui/date-time-field";
import { MenuButton } from "~/components/ui/menu-button";
import ImportEventDialog from "~/components/ImportEventDialog";
import ImportQbeDialog from "~/components/ImportQbeDialog";
import { useQxEventApi } from "~/api/qxeventApi";
import { useAuth } from "~/context/AuthContext";
import { copyRecordChanges, formatLocalDate, isRecordEmpty } from "~/lib/utils";
import { errorMessage } from "~/lib/reactive";
import { createEventList } from "~/stores/eventList";
import type { EventDbMode, EventRecord, EventTableRecord } from "~/schema/event-record-schema";

const MEMBER_ROLES = ["Speaker", "Organizer", "Banned"] as const;
type MemberRole = typeof MEMBER_ROLES[number];

/** ID of a record not created yet, qxeventd assigns positive ones. */
const NEW_EVENT_ID = 0;

function normalizeMemberRole(role: string): MemberRole {
  return MEMBER_ROLES.find(known => known === role) ?? "Organizer";
}

/** Event start as stored, local `YYYY-MM-DD HH:MM`. */
function formatEventStart(rec: EventTableRecord): string {
  return [rec.date, rec.time?.slice(0, 5)].filter(Boolean).join(" ");
}

function EventsTable() {
  const api = useQxEventApi();
  const { user } = useAuth();
  const events = createEventList();

  const [importOpen, setImportOpen] = createSignal(false);
  const [importQbeOpen, setImportQbeOpen] = createSignal(false);

  // Edit dialog state — single signal holds the record being edited (null = closed)
  const [formData, setFormData] = createSignal<EventRecord | null>(null);
  // The record as it was when the dialog opened, the edits are diffed against it.
  let loadedRecord: EventRecord | null = null;
  /** The edited event does not exist in qxeventd yet, it is created on save. */
  const isNewEvent = () => formData()?.id === NEW_EVENT_ID;
  const [creating, setCreating] = createSignal(false);

  const isFormValid = () => !!(formData()?.name?.trim());

  const formMembers = createMemo(() =>
    Object.entries(formData()?.config?.members ?? {})
      .map(([member, role]) => [member, normalizeMemberRole(role)] as const)
  );
  const updateFormMembers = (updater: (members: Record<string, string>) => Record<string, string>) => {
    setFormData(prev => {
      if (!prev) return null;
      const members = updater(prev.config?.members ?? {});
      return { ...prev, config: { ...(prev.config ?? {}), members } };
    });
  };

  const addMember = () => {
    updateFormMembers(members => {
      let key = "member@example.com";
      let index = 2;
      while (Object.prototype.hasOwnProperty.call(members, key)) {
        key = `member${index}@example.com`;
        index += 1;
      }
      return { ...members, [key]: "Organizer" };
    });
  };

  const updateMemberKey = (oldKey: string, newKey: string) => {
    updateFormMembers(members => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(members)) {
        next[key === oldKey ? newKey : key] = value;
      }
      return next;
    });
  };

  const updateMemberValue = (key: string, value: MemberRole) => {
    updateFormMembers(members => ({ ...members, [key]: value }));
  };

  const removeMember = (key: string) => {
    updateFormMembers(members => {
      const next = { ...members };
      delete next[key];
      return next;
    });
  };
  const eventUrl = () => {
    const eventId = formData()?.id;
    if (!eventId) return "";
    return `https://qxqx.org/event/${eventId}`;
  };
  const [qrCodeDataURL, setQrCodeDataURL] = createSignal<string>("");

  // Regenerate QR code only when the event URL changes
  createEffect(() => {
    const url = eventUrl();
    if (!url) {
      setQrCodeDataURL(""); return;
    }
    QRCode.toDataURL(url, {
      width: 200, margin: 2, color: { dark: '#000000', light: '#FFFFFF' }
    }).then(setQrCodeDataURL).catch(() => setQrCodeDataURL(""));
  });

  const openNewEventDialog = () => {
    // The same defaults as in qxeventd
    const record: EventRecord = {
      id: NEW_EVENT_ID,
      name: "",
      place: "",
      date: formatLocalDate(new Date()),
      time: "00:00:00",
      stage_count: 1,
      owner: user()?.email || "",
      db_mode: "Master",
      config: { members: {} },
    };
    loadedRecord = record;
    setFormData(record);
  };

  const openEditRecordDialog = async (id: number) => {
    try {
      const record = await api.eventRecord(id);
      loadedRecord = record;
      setFormData(record);
    } catch (error) {
      showToast({ title: "Open event error", description: errorMessage(error), variant: "destructive" });
    }
  };

  const closeDialog = () => {
    loadedRecord = null;
    setFormData(null);
  };

  const acceptEditRecordDialog = () => {
    const record = formData();
    const original = loadedRecord;
    if (!record || !original || !isFormValid()) return;
    if (isNewEvent()) {
      void createEvent(original, record);
      return;
    }
    closeDialog();
    updateRecordInDb(original, record);
  };

  /** Creates the event filled in by the form. The dialog stays open on failure, so the form can be saved again. */
  const createEvent = async (defaults: EventRecord, record: EventRecord) => {
    if (creating()) return;
    setCreating(true);
    try {
      // The new event's row comes with its recchng.
      const eventId = await api.createEvent(user()?.email || "");
      try {
        // The date is always sent, qxeventd can have another default in its time zone.
        await api.updateEventRecord(eventId, copyRecordChanges({ ...defaults, date: undefined }, record));
      } catch (error) {
        // Do not leave a blank event behind.
        await api.deleteEvent(eventId).catch(e => console.error(`Error deleting incomplete event ${eventId}:`, e));
        throw error;
      }
      showToast({ title: `Create event ${eventId} success` });
      // The dialog could have been closed and opened for another event meanwhile.
      if (isNewEvent()) closeDialog();
    } catch (error) {
      showToast({ title: "Create event error", description: errorMessage(error), variant: "destructive" });
    } finally {
      setCreating(false);
    }
  };

  const deleteEditedRecord = async () => {
    const eventId = formData()?.id;
    if (eventId !== undefined) {
      closeDialog();
      await deleteRecordInDb(eventId);
    }
  };

  // Diffed against the full loaded record: a table row lacks `config`,
  // so diffing against it would send it as changed on every save.
  const updateRecordInDb = async (original: EventRecord, record: EventRecord) => {
    try {
      const change = copyRecordChanges(original, record);
      if (!isRecordEmpty(change)) {
        await api.updateEventRecord(record.id, change);
        showToast({ title: "Update event success" });
      }
    } catch (error) {
      showToast({ title: "Update event error", description: errorMessage(error), variant: "destructive" });
    }
  };

  const deleteRecordInDb = async (eventId: number) => {
    try {
      await api.deleteEvent(eventId);
      showToast({ title: "Delete event success" });
    } catch (error) {
      console.error("Error deleting event:", error);
      showToast({ title: "Delete event error", description: errorMessage(error), variant: "destructive" });
    }
  };

  // Table columns configuration with sorting - optimized for mobile
  const allColumns: TableColumn<EventTableRecord>[] = [
    {
      key: "id",
      header: "ID",
      cell: (rec: EventTableRecord) => {
        return <span class="text-sm">{rec.id}</span>;
      },
      sortable: true,
      width: "50px",
      hidden: "hidden sm:table-cell",
    },
    {
      key: "name",
      header: "Name",
      cell: (rec: EventTableRecord) => {
        return (
          // Negative margins cancel the cell padding, so that the link covers the whole cell.
          <A
            href={`/event/${rec.id}`}
            class="group -mx-[2px] -my-[5px] px-[2px] py-[5px] min-h-[38px] flex flex-col justify-center text-sm leading-tight"
          >
            <span class="group-hover:underline" title={rec.name}>{rec.name}</span>
            {rec.place && <span class="text-xs opacity-60" title={rec.place}>{rec.place}</span>}
          </A>
        );
      },
      sortable: true,
    },
    {
      key: "stage_count",
      header: "Stages",
      cell: (rec: EventTableRecord) => {
        return <span class="text-sm" title={rec.stage_count?.toString()}>{rec.stage_count ?? "—"}</span>;
      },
      sortable: true,
    },
    {
      key: "date",
      header: "Date",
      cell: (rec: EventTableRecord) => {
        return <span class="text-sm" title={[rec.date, rec.time].filter(Boolean).join(" ")}>{formatEventStart(rec)}</span>;
      },
      sortable: true,
    },
    {
      key: "owner",
      header: "Owner",
      cell: (rec: EventTableRecord) => {
        return <span class="text-sm" title={rec.owner}>{rec.owner}</span>;
      },
      sortable: true,
      hidden: "hidden sm:table-cell",
    },
    {
      key: "db_mode",
      header: "Db",
      cell: (rec: EventTableRecord) => {
        return <span class="text-sm">{rec.db_mode}</span>;
      },
      sortable: true,
      hidden: "hidden sm:table-cell",
    },
    {
      key: "actions",
      header: "Edit",
      cell: (rec: EventTableRecord) => (
        <Button
          size="sm"
          variant="outline"
          onClick={() => openEditRecordDialog(rec.id)}
          disabled={user()?.email != rec.owner}
          class="text-xs px-2 py-1 h-7"
        >
          Edit
        </Button>
      ),
      sortable: false,
      width: "60px",
    },
  ];
  // Anonymous users cannot edit any event, the Edit column is pointless for them.
  const columns = createMemo(() =>
    user() ? allColumns : allColumns.filter(col => col.key !== "actions"));

  return (
    <div class="w-full">
      <div class="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 class="text-xl sm:text-2xl font-bold">Events</h2>
        <div class="flex gap-2 flex-wrap">
          <Button onClick={openNewEventDialog} size="sm" class="text-xs" disabled={!user()?.email || creating()}>Create event</Button>
          <MenuButton
            label="Import event"
            size="sm"
            class="text-xs"
            disabled={!user()?.email}
            items={[
              { label: "From ORIS", onClick: () => setImportOpen(true) },
              { label: "From QBE file", onClick: () => setImportQbeOpen(true) },
            ]}
          />
          <Button variant="outline" onClick={events.reload} disabled={events.loading()} size="sm" class="text-xs">
            {events.loading() ? "Loading..." : "Refresh"}
          </Button>
        </div>
      </div>

      {/* Mobile-optimized table with compact styling */}
      <div class="rounded-md border overflow-x-auto min-w-0 pl-2">
        <div class="min-w-105">
          <Table
            data={events.rows()}
            columns={columns()}
            loading={events.loading()}
            emptyMessage="No events found"
            variant="striped"
            sortable={true}
            globalFilter={true}
            onSortChange={(sort: any) => console.log("Sort changed:", sort)}
            class="text-sm w-full table-fixed"
          />
        </div>
      </div>

      <ImportEventDialog open={importOpen()} onClose={() => setImportOpen(false)} />
      <ImportQbeDialog open={importQbeOpen()} onClose={() => setImportQbeOpen(false)} />

      <Dialog open={!!formData()} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent class="max-w-md md:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{isNewEvent() ? "Create Event" : "Edit Event"}</DialogTitle>
          </DialogHeader>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            {!isNewEvent() && (
              <TextField readOnly>
                <TextFieldLabel>ID</TextFieldLabel>
                <TextFieldInput value={formData()?.id.toString() ?? ""} type="text" readOnly />
              </TextField>
            )}

            <TextField>
              <TextFieldLabel>Name *</TextFieldLabel>
              <TextFieldInput
                value={formData()?.name || ""}
                type="text"
                onInput={(e) => setFormData(prev => prev ? { ...prev, name: e.currentTarget.value || undefined } : null)}
                class={!isFormValid() ? "border-red-500" : ""}
              />
              {!isFormValid() && <div class="text-sm text-red-500 mt-1">Name is required</div>}
            </TextField>

            <TextField>
              <TextFieldLabel>Place</TextFieldLabel>
              <TextFieldInput
                value={formData()?.place || ""}
                type="text"
                onInput={(e) => setFormData(prev => prev ? { ...prev, place: e.currentTarget.value } : null)}
              />
            </TextField>

            <TextField>
              <TextFieldLabel>Stage count</TextFieldLabel>
              <TextFieldInput
                value={formData()?.stage_count?.toString() ?? ""}
                type="number"
                min="1"
                step="1"
                onInput={(e) => {
                  const stage_count = e.currentTarget.valueAsNumber;
                  setFormData(prev => prev ? { ...prev, stage_count: Number.isFinite(stage_count) ? stage_count : 0 } : null);
                }}
              />
            </TextField>

            <DateTimeField
              label="Date"
              date={formData()?.date}
              time={formData()?.time}
              onDateChange={(date) => setFormData(prev => prev ? { ...prev, date } : null)}
              onTimeChange={(time) => setFormData(prev => prev ? { ...prev, time } : null)}
            />

            {!isNewEvent() && (
              <TextField readOnly>
                <TextFieldLabel>API token</TextFieldLabel>
                <TextFieldInput value={formData()?.api_token ?? ""} type="text" readOnly />
              </TextField>
            )}

            {qrCodeDataURL() && (
              <div class="flex flex-col items-center space-y-2">
                <img src={qrCodeDataURL()} alt="Event QR Code" class="border rounded-lg shadow-sm" />
                <div class="text-xs text-gray-500 text-center max-w-xs break-all">
                  {eventUrl()}
                </div>
              </div>
            )}

            <TextField>
              <TextFieldLabel>Owner</TextFieldLabel>
              <TextFieldInput
                value={formData()?.owner || ""}
                type="text"
                onInput={(e) => setFormData(prev => prev ? { ...prev, owner: e.currentTarget.value } : null)}
              />
            </TextField>
            <div class="flex flex-col gap-1">
              <label class="text-sm font-medium leading-none">Event DB mode</label>
              <select
                value={formData()?.db_mode}
                onChange={(e) => {
                  const db_mode = e.currentTarget.value as EventDbMode;
                  setFormData(prev => prev ? { ...prev, db_mode } : null);
                }}
                aria-label="Event DB mode"
                class="min-w-0 rounded-md border border-border bg-input px-3 py-2 text-sm"
              >
                <option value="Archived">Archived</option>
                <option value="ReadOnly">ReadOnly</option>
                <option value="Master">Master</option>
                <option value="Replica">Replica</option>
              </select>
            </div>

            <div class="space-y-3 rounded-md border border-border p-3 md:col-span-2">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h3 class="font-semibold">Members</h3>
                  <p class="text-xs text-muted-foreground">Manage event member permissions.</p>
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={addMember}>➕</Button>
              </div>

              {formMembers().length === 0 ? (
                <p class="text-sm text-muted-foreground">No members configured.</p>
              ) : (
                <div class="space-y-2">
                  <Index each={formMembers()}>{(entry) => (
                    <div class="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_8rem_auto]">
                      <input
                        value={entry()[0]}
                        onInput={(e) => updateMemberKey(entry()[0], e.currentTarget.value)}
                        aria-label="Member"
                        placeholder="email@example.com"
                        class="min-w-0 rounded-md border border-border bg-input px-3 py-2 text-sm"
                      />
                      <select
                        value={entry()[1]}
                        onChange={(e) => updateMemberValue(entry()[0], e.currentTarget.value as MemberRole)}
                        aria-label="Role"
                        class="min-w-0 rounded-md border border-border bg-input px-3 py-2 text-sm"
                      >
                        <option value="Speaker">Speaker</option>
                        <option value="Organizer">Organizer</option>
                        <option value="Banned">Banned</option>
                      </select>
                      <Button type="button" variant="destructive" size="sm" onClick={() => removeMember(entry()[0])} aria-label="Remove member" title="Remove member">➖</Button>
                    </div>
                  )}</Index>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            {!isNewEvent() && <Button variant="destructive" onClick={() => {
              const name = formData()?.name;
              if (confirm(`Are you sure you want to delete the event "${name || 'this event'}"?\n\nThis action cannot be undone.`))
                deleteEditedRecord();
            }}>Delete</Button>}
            <Button onClick={acceptEditRecordDialog} disabled={!isFormValid() || (isNewEvent() && creating())}>
              {!isNewEvent() ? "Save Changes" : creating() ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


    </div>
  );
}

const Events = () => {
  return (
    <div class="flex w-full flex-col items-center justify-center px-2 sm:px-4">
      <h1 class="mt-7 mb-7 text-2xl sm:text-3xl font-bold">Events</h1>
      <div class="w-full max-w-full sm:max-w-7xl space-y-4">
        <EventsTable />
      </div>
    </div>
  );
};

export default Events;
