import { useQxEventApi, type Registration } from "~/api/qxeventApi";
import { SearchCombobox } from "~/components/SearchCombobox";
import { fullName } from "~/lib/runnerEntry";

/** Finds a runner in the registrations by a part of the name or registration, the matching ones are offered in a list. */
export function RegistrationSearch(props: {
  eventId: number;
  disabled: boolean;
  onSelect: (registration: Registration) => void;
}) {
  const api = useQxEventApi();
  return (
    <SearchCombobox<Registration>
      label="Find in registrations"
      placeholder="Name or registration"
      emptyMessage="No registration found"
      disabled={props.disabled}
      search={text => api.searchRegistrations(props.eventId, text)}
      onSelect={props.onSelect}
    >
      {(registration) => (
        <>
          <span class="min-w-0 flex-1 truncate font-medium">{fullName(registration.lastname, registration.firstname)}</span>
          <span>{registration.registration}</span>
          <span class="w-20 text-right">{registration.siid || ""}</span>
        </>
      )}
    </SearchCombobox>
  );
}
