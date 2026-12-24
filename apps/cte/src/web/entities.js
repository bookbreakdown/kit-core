/**
 * The website's stand-in for the `entities` package (metro.config.js, web only): markdown-it asks it to decode one entity
 * at a time, and a browser already knows them all, so its 30 KB of tables need not be sent.
 */
function decodeHTMLStrict(entity) {
  const box = document.createElement('textarea');
  box.innerHTML = entity;
  const text = box.value;
  // A browser also reads `&copyfoo;` as © and "foo;": an unknown name is left as it was written.
  return text.length > 2 && text.endsWith(';') ? entity : text;
}
module.exports = { decodeHTMLStrict, decodeHTML: decodeHTMLStrict };
