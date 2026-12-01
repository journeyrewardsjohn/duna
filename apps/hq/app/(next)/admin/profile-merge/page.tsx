import { redirect } from "next/navigation";

/** The older address for profile merging: it lives with player mapping. */
export default function ProfileMergePage(): never {
  redirect("/admin/player-mapping#profile-merge");
}
