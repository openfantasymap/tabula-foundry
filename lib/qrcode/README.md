# qrcode.js

The QR encoder of [node-qrcode](https://github.com/soldair/node-qrcode) 1.5.3 (`lib/core/qrcode.js`
and what it requires, with its dependencies dijkstrajs 1.0.3 and encode-utf8 1.0.3), bundled into
one ES module with esbuild and minified, unchanged: `create(text, { errorCorrectionLevel })` gives
the module matrix; `scripts/scribe.js` draws it as SVG. All three are MIT: node-qrcode's licence is
`LICENSE` (Copyright (c) 2012 Ryan Day); dijkstrajs (Copyright (C) 2008 Wyatt Baldwin, "Licensed
under the MIT license") and encode-utf8 (Linus Unnebäck, LinusU/encode-utf8, `"license": "MIT"`)
are under the same MIT terms.

Made with (in a checkout that has `qrcode@1.5.3` in node_modules):

    printf "export { create } from 'qrcode/lib/core/qrcode.js';\n" > e.js
    npx esbuild e.js --bundle --format=esm --platform=browser --minify --legal-comments=inline --outfile=qrcode.js
