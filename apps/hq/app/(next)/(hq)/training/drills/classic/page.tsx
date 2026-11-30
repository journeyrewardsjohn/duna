import { hqHref } from "@duna/core/hq-routes";
import { redirect } from "next/navigation";

/** The classic Drill Studio's old address: the drill editor replaced it. */
export default function ClassicDrillStudioPage(): never {
  redirect(hqHref("trainingDrillCreate"));
}
