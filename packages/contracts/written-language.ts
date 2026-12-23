// Which of the two buyer languages a shopper's own words are in. It is browser source, not a function, because the Claude card and
// the web chat both run it inside a page script; writtenLanguage(text) returns 'vi', 'en' or null when the words do not tell
// ("tee", "jeans, polo" are used in both languages).
//
// Vietnamese: a letter only Vietnamese uses, or a common product word whose accents other languages share or that was typed
// without accents. English: no Vietnamese at all and a sentence of three words or more with an English function word.
export const writtenLanguageSource = String.raw`function writtenLanguage(text) {
  var value = String(text || '').normalize('NFC').toLowerCase();
  if (/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉĩịọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/.test(value)) return 'vi';
  var words = value.split(/[^\p{L}]+/u).filter(Boolean);
  var vi = ['áo', 'váy', 'giày', 'giầy', 'túi', 'ví', 'nón', 'kính', 'gió', 'dép', 'xám', 'tìm', 'tôi', 'mình', 'cái', 'màu', 'cho', 'không', 'ao', 'quan', 'giay', 'khoac', 'thun', 'tui'];
  if (words.some(function (word) { return vi.indexOf(word) >= 0; })) return 'vi';
  var en = ['the', 'for', 'with', 'show', 'find', 'want', 'need', 'looking', 'under', 'please', 'some', 'have', 'what', 'which', 'and', 'my'];
  return words.length >= 3 && words.some(function (word) { return en.indexOf(word) >= 0; }) ? 'en' : null;
}`;
