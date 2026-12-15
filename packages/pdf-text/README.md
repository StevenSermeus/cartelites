# Receipt Unicode text

Shared, synchronous PDF text renderer for Node and React Native. Existing Latin text
uses the receipt's Helvetica fonts. Other characters use embedded Type 3 glyph
outlines from Noto Sans SC, supplemented with missing Japanese code points from
Noto Sans JP. Each document includes only the glyphs it uses; ToUnicode maps keep
names searchable and copyable. No installed CJK fonts or network access are needed.

The full source font is loaded lazily only when a document contains non-Latin text.
It is bundled as compressed WOFF data for offline/mobile generation. Regenerate
`font-data.js` with `generate-font.py` and the Google Fonts SC/JP variable TTFs.
Source URLs and SHA-256 hashes are recorded in the generator and generated file.
Fonts are SIL OFL licensed; see `OFL.txt`. No signed or archived PDFs are rewritten.

`wrapPdfText` counts non-Latin code points as two Latin-width units and never cuts
surrogate pairs. An unsupported glyph raises an explicit error rather than silently
replacing the customer's name with a question mark.

Symbols missing from the CJK font use an additional lazily parsed Noto Sans Symbols 2 /
Noto Emoji / Noto Sans fallback. Glyph outlines use their own font units and retain original
Unicode mappings. Emoji are monochrome single-codepoint glyphs; joined/color emoji
sequences are not shaped. No question-mark substitutions are made.

Regenerate `fallback-font-data.js` with `generate-fallback-font.py` and the upstream
`NotoSansSymbols2-Regular.ttf`, `NotoEmoji[wght].ttf`, and `NotoSans[wdth,wght].ttf` from Google Fonts.
Their SHA-256 hashes are recorded in the generated file; licenses are in
`SYMBOLS-OFL.txt`, `EMOJI-OFL.txt`, and `SANS-OFL.txt`.
