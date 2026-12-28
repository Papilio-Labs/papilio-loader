// rom-name.ts — the file name a game is saved under on the SD card.
//
// FPGA-Companion reads ?name= with ESP-IDF's httpd_query_key_value(), which
// does not undo URL encoding, so "Super Mario Bros. (World).nes" sent as
// "Super+Mario+Bros.+%28World%29.nes" was saved under that encoded name
// (bench test, Dec 22 2026). The Loader therefore only sends names made of
// characters that need no encoding: letters, digits and . _ - ( ) ! ' ~.
// Anything else (spaces, brackets, commas, &, accents) becomes "_".

const UNSAFE = /[^A-Za-z0-9._\-()!'~]+/g;

/** The SD-card name for an uploaded file: safe in a URL query unencoded, extension kept. */
export function sdSafeFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot + 1) : "";
  const clean = (s: string) => s.replace(UNSAFE, "_").replace(/_+/g, "_").replace(/^[_.]+|[_.]+$/g, "");
  const safeStem = clean(stem).replace(/\.{2,}/g, ".") || "game";
  const safeExt = clean(ext).replace(/\./g, "");
  return safeExt ? `${safeStem}.${safeExt}` : safeStem;
}
