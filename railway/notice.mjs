// Notice page served on $PORT while OpenMAIC can't run: a wrong or missing variable,
// a database that refuses the connection, too little memory, or a crash.
//
//   RAILWAY_NOTICE         the message (plain text, escaped here)
//   RAILWAY_NOTICE_STATUS  HTTP status for every path: 503 while waiting (so Railway's
//                          healthcheck keeps waiting), 200 for a problem the deployer
//                          has to fix (the deploy stays up and shows this page)
//
// Uses nothing but Node's http module, and is stopped before OpenMAIC starts.
import { createServer } from 'node:http';

const message = process.env.RAILWAY_NOTICE || 'OpenMAIC is starting.';
const status = Number(process.env.RAILWAY_NOTICE_STATUS) || 200;
const port = Number(process.env.PORT) || 3000;

const esc = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const paragraphs = message
  .split(/\n{2,}/)
  .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
  .join('\n');
const waiting = status >= 500;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${waiting ? '<meta http-equiv="refresh" content="10">' : ''}
<title>OpenMAIC: ${waiting ? 'starting' : 'needs attention'}</title>
<style>
body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f7fb;color:#1d2433}
main{max-width:40rem;margin:12vh auto;padding:2rem 2.25rem;background:#fff;border-radius:14px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:1.25rem;margin:0 0 1rem}
p{margin:.6rem 0}
small{color:#667085}
</style></head>
<body><main>
<h1>${waiting ? 'OpenMAIC is starting' : 'OpenMAIC needs attention'}</h1>
${paragraphs}
<p><small>${waiting ? 'This page refreshes by itself.' : 'Change the variable in the OpenMAIC service on Railway (Variables tab); Railway redeploys and this page goes away. The deploy logs say the same.'}</small></p>
</main></body></html>
`;

createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (path.startsWith('/api/')) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ success: false, status: waiting ? 'starting' : 'notice', error: message }));
    return;
  }
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : html);
}).listen(port, '0.0.0.0');

const stop = () => process.exit(0);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
