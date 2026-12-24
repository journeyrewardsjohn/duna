/**
 * Contract: the team board (`operator.teamBoard.*`), where an organizer moves
 * players between a division's teams, names teams and adds teams from a list.
 * Rules: docs/product/team-board.md. Nothing here charges, refunds or tells
 * anyone.
 */
import { z } from "zod";

const id = z.string().uuid();

export const TEAM_LIST_MAX_TEAMS = 64;
export const TEAM_LIST_MAX_PLAYERS = 6;

export const teamBoardMoveInputSchema = z.object({
  divisionId: id,
  personId: id,
  fromTeamEntryId: id,
  toTeamEntryId: id,
  /** Dropped on a player: the two change places. */
  swapWithPersonId: id.optional(),
  /** An undo sends who captained each team before. */
  fromCaptainId: id.optional(),
  toCaptainId: id.optional(),
  reason: z.string().trim().min(3).max(500).optional(),
  idempotencyKey: id,
});

export const teamBoardMoveResultSchema = z.object({
  divisionId: id,
  teams: z
    .array(
      z.object({
        teamEntryId: id,
        name: z.string(),
        captainId: id,
        captainName: z.string(),
        captainChanged: z.boolean(),
        players: z.number().int().positive(),
      }),
    )
    .readonly(),
});

const name = z.string().trim().min(2).max(80);
const position = z.string().trim().min(1).max(40);

export const teamBoardRenameInputSchema = z.object({
  divisionId: id,
  teamEntryId: id,
  /** Null: the team goes by its players' names. */
  name: name.nullable(),
  /** The own name the organizer saw, so nobody's newer change is lost. */
  previousName: z.string().max(80).nullable(),
  idempotencyKey: id,
});

export const teamBoardRenameResultSchema = z.object({
  divisionId: id,
  teamEntryId: id,
  /** What the team is called now. */
  name: z.string(),
});

export const teamListPreviewInputSchema = z.object({
  divisionId: id,
  names: z
    .array(name)
    .min(1)
    .max(TEAM_LIST_MAX_TEAMS * TEAM_LIST_MAX_PLAYERS),
});

export const teamListMatchSchema = z.object({
  personId: id,
  displayName: z.string(),
  handle: z.string(),
  avatarUrl: z.string().optional(),
  /** In this club, or a public Duna profile with the same name. */
  connection: z.enum(["club", "duna"]),
  /** Already entered in this event: cannot be added again. */
  entered: z.boolean(),
});

export const teamListPreviewSchema = z.object({
  /** How many more teams the division has room for. */
  room: z.number().int().nonnegative(),
  /** Names already used by teams in the division. */
  teamNames: z.array(z.string()).readonly(),
  /** One entry per name asked about that has a match. */
  matches: z
    .array(
      z.object({
        name: z.string(),
        people: z.array(teamListMatchSchema).readonly(),
      }),
    )
    .readonly(),
});

export const teamListImportInputSchema = z.object({
  divisionId: id,
  teams: z
    .array(
      z.object({
        name,
        players: z
          .array(
            z.object({
              name,
              position: position.optional(),
              /** Someone Duna knows; left out: a new player in the club. */
              personId: id.optional(),
              /** Shares a name with another new player, and is someone else. */
              separate: z.literal(true).optional(),
            }),
          )
          .min(1)
          .max(TEAM_LIST_MAX_PLAYERS),
      }),
    )
    .min(1)
    .max(TEAM_LIST_MAX_TEAMS),
  payment: z.enum(["paid-outside", "free"]),
  confirmed: z.literal(true),
  idempotencyKey: id,
});

export const teamListImportResultSchema = z.object({
  divisionId: id,
  teams: z.number().int().nonnegative(),
  newPlayers: z.number().int().nonnegative(),
  existingPlayers: z.number().int().nonnegative(),
});

export type TeamBoardMoveInput = z.infer<typeof teamBoardMoveInputSchema>;
export type TeamBoardMoveResult = z.infer<typeof teamBoardMoveResultSchema>;
export type TeamBoardRenameInput = z.infer<typeof teamBoardRenameInputSchema>;
export type TeamBoardRenameResult = z.infer<typeof teamBoardRenameResultSchema>;
export type TeamListMatch = z.infer<typeof teamListMatchSchema>;
export type TeamListPreview = z.infer<typeof teamListPreviewSchema>;
export type TeamListImportInput = z.infer<typeof teamListImportInputSchema>;
export type TeamListImportResult = z.infer<typeof teamListImportResultSchema>;
