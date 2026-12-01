import type { DunaApiClient } from "../../../../mobile-api";

export type MatchJournal = Awaited<
  ReturnType<DunaApiClient["player"]["matchJournal"]["query"]>
>;
export type MatchJournalNote = MatchJournal["notes"][number];
export type MatchJournalShare = MatchJournal["shares"][number];
export type CommunityComment = Awaited<
  ReturnType<DunaApiClient["public"]["communityComments"]["query"]>
>[number];
export type MatchVideo = Awaited<
  ReturnType<DunaApiClient["player"]["matchVideos"]["query"]>
>[number];
