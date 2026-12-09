import { SaveState, type SaveStatus } from "../../components/ui/SaveState";
import type { SavedFile } from "../../components/ui/SavedChip";
import type { ListingSave } from "../../hooks/listingAutosave";

type Subject = SavedFile["subject"];

/** What the editor's save indicator says about a listing's or listing template's saves. */
function saveStatusOf(save: ListingSave, subject: Subject = "listing", phone = false): SaveStatus {
  const template = subject === "listing-template";
  switch (save.kind) {
    case "unnamed":
      return { kind: "pending", message: unnamed(template, phone) };
    case "name-taken":
      return {
        kind: "error",
        message: `There is already a ${template ? "listing template" : "listing"} called “${save.name}” — pick another name`,
      };
    case "save-failed":
      return {
        kind: "error",
        message: "Couldn't save — the edit is kept locally and retries on your next change",
      };
    case "unsaved":
      return {
        kind: "error",
        message:
          save.reason === undefined
            ? "Not saved — fix the highlighted field and it will be written"
            : `Not saved — ${save.reason}`,
      };
    case "saving":
      return save;
    case "saved":
      return save;
  }
}

/** The editor's save indicator; once saved, a chip naming the file `name` was written to. */
export function SaveMeta({
  save,
  name,
  subject = "listing",
  phone = false,
}: {
  save: ListingSave;
  name: string | null;
  subject?: Subject;
  phone?: boolean;
}) {
  const path =
    subject === "listing-template"
      ? `listing-templates/${name}/template.yaml`
      : `listings/${name}/listing.yaml`;
  return <SaveState status={saveStatusOf(save, subject, phone)} file={{ path, subject }} />;
}

function unnamed(template: boolean, phone: boolean): string {
  if (template) return "Not saved — name this template to save it";
  const gesture = phone ? "tap" : "double-click";
  return `Not saved — ${gesture} the name above to name this listing`;
}
