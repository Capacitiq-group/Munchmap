/**
 * AI badge visibility (iteration 3 §4): when a restaurant's profile row has
 * ai_disclosure=true the customer app renders a public "AI" badge on the
 * profile header and on AI-generated media in the lightbox. False/missing =>
 * never rendered. Pure helper so header and lightbox stay in lockstep and
 * the behaviour stays testable.
 */
export function showAiBadge(aiDisclosure: unknown): boolean {
  return aiDisclosure === true;
}
