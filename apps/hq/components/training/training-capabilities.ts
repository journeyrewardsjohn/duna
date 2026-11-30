/**
 * Training's capability switches (H-DRILL): a control is offered only when
 * the procedure it needs exists in the API router, so nothing leads to a
 * dead end and each control turns on by itself when its procedure lands.
 * Pure: the server reads the router's procedure paths and passes them in
 * (`training-data.ts`). The guard test (`training-capabilities.test.ts`)
 * fails if a switch is on while no action calls its procedure.
 *
 * A switch says the procedure exists. Whether its kill switch is on and its
 * outside service is set up (Duna's AI, for describing a drill) is a
 * separate, honest state on screen.
 */
export const TRAINING_CAPABILITY_PROCEDURES = {
  /** "Describe a drill": Duna proposes a scene; nothing is saved. */
  describeDrill: "operator.trainingDrills.describe",
  /** "Write the coaching notes" from the drawing; nothing is saved. */
  interpretDrill: "operator.trainingDrills.interpret",
  /** Archive and restore a drill. */
  archiveDrill: "operator.trainingDrills.archive",
} as const;

export type TrainingCapability = keyof typeof TRAINING_CAPABILITY_PROCEDURES;
export type TrainingCapabilities = Readonly<
  Record<TrainingCapability, boolean>
>;

/** Which capabilities are on, given every procedure path the API serves. */
export function capabilitiesFrom(
  procedurePaths: Iterable<string>,
): TrainingCapabilities {
  const paths = new Set(procedurePaths);
  return Object.fromEntries(
    Object.entries(TRAINING_CAPABILITY_PROCEDURES).map(([key, path]) => [
      key,
      paths.has(path),
    ]),
  ) as unknown as TrainingCapabilities;
}
