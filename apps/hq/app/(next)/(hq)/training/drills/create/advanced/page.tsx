import { hqHref } from "@duna/core/hq-routes";
import { redirect } from "next/navigation";

/** The old advanced editor address: the drill editor draws on the court. */
export default function AdvancedDrillEditorPage(): never {
  redirect(hqHref("trainingDrillCreate"));
}
