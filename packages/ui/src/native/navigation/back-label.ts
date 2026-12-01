/** What VoiceOver says for a back control: "Back to Event day". Pure. */
export function backLabel(to: string): string {
  const place = to.trim();
  return place ? `Back to ${place}` : "Back";
}
