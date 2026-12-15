/**
 * Takes out what the model doesn't need (§11.8): WhatsApp sender names (the sent date stays, "tomorrow"
 * depends on it), email addresses, and phone numbers (+… or Cameroon's nine digits).
 */
export function redact(text: string): string {
  return text
    .replace(/^[‎‪]?\[?(\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?,? \d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?)\]?(?: -)? [^:\n]{1,60}: /gim, "[$1] ")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\+\d[\d .-]{7,}\d/g, "[phone]")
    .replace(/\b[26]\d{2}(?:[ .-]?\d{2}){3}\b|\b[26]\d{2}(?:[ .-]?\d{3}){2}\b|\b[26](?:[ .-]\d{2}){4}\b/g, "[phone]");
}
