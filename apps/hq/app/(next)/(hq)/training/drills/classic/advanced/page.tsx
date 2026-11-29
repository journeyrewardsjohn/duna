import { hqHref } from "@duna/core/hq-routes";
import { redirect } from "next/navigation";

/** The classic court editor's old address: the drill editor replaced it. */
export default function ClassicCourtEditorPage(): never {
  redirect(hqHref("trainingDrillCreate"));
}
