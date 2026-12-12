// Build-time patch of the upstream source (run in the Dockerfile's source stage).
//
// Upstream's middleware refuses /api/* without the access code but lets every page
// request through, because the page itself asks for the code. That also lets a
// Server Action (a POST to a page path) through. Here only GET and HEAD reach a page
// without the code; any other method gets the same 401 as the API.
//
// Fails the build when upstream changes the anchor line, so the patch is never
// silently dropped on an upgrade.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(process.argv[2] ?? '.', 'middleware.ts');
const anchor = '  // Page requests → let through, frontend shows modal\n';
const src = readFileSync(file, 'utf8');
if (src.split(anchor).length !== 2) {
  console.error(`patch-source: anchor not found exactly once in ${file}; update railway/patch-source.mjs`);
  process.exit(1);
}
const gate =
  "  // Railway template: pages take GET/HEAD only without the access code.\n" +
  "  if (request.method !== 'GET' && request.method !== 'HEAD') {\n" +
  '    return NextResponse.json(\n' +
  "      { success: false, errorCode: 'INVALID_REQUEST', error: 'Access code required' },\n" +
  '      { status: 401 },\n' +
  '    );\n' +
  '  }\n';
writeFileSync(file, src.replace(anchor, gate + anchor));
console.log('patch-source: middleware refuses non-GET page requests without the access code');
