import { hqHref } from "@duna/core/hq-routes";
import { redirect } from "next/navigation";

/** An old drill editor address: it opens the drill builder. */
export default function AdvancedDrillEditorPage(): never {
  redirect(hqHref("trainingDrillCreate"));
}
