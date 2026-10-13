// Catalog search matching. A term matches the start of a word of the normalized text (accents and case already removed), so
// "ao" finds "ao thun" but not the "ao" inside "tiem-ao-pho" (a seller code in a retailer variant id) or inside "cao" or "giao".
// Words are separated by whitespace; hyphenated ids stay one word, so an id is found by its beginning ("shirt-01").
export const searchTerms = (normalizedQuery: string) => normalizedQuery.split(/\s+/).filter(Boolean);
export const matchesSearch = (normalizedText: string, terms: readonly string[]) => {
  const words = normalizedText.split(/\s+/).filter(Boolean);
  return terms.every(term => words.some(word => word.startsWith(term)));
};
// The same rule for SQL: the stored text is searched with a leading space so that a pattern can anchor on the start of a word.
export const wordStartPattern = (term: string) => `% ${term.replace(/[\\%_]/g, '\\$&')}%`;
