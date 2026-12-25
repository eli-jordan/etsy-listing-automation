import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import type { Button } from "../reviewRules";

const SIGNS = { approve: CheckIcon, write: PencilSimpleIcon, next: null };

/** What the main button says, after the sign of what it does. */
export function MainWords({ does, words }: { does: keyof typeof SIGNS; words: Button["words"] }) {
  const Sign = SIGNS[does];
  return (
    <>
      {Sign && <Sign weight="bold" className="flex-none" aria-hidden="true" />}
      {words}
    </>
  );
}
