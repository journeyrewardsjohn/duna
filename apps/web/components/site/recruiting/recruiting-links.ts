import { DUNA_HQ_URL } from "@/lib/site-urls";

/** A player's page: through sign-up, back to the page they came for. */
export const playerRecruitingHref = `/sign-up?returnTo=${encodeURIComponent("/app/recruiting")}`;
/** A coach's way in; HQ asks who they are first when it has to. */
export const collegeRecruitingHref = `${DUNA_HQ_URL}/setup/start/college`;
