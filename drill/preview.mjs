import {createServer} from 'node:http';
import {lstatSync, readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {web, routes, files, vendor} from './site.mjs';
import {headers} from './build-site.mjs';

const root = new URL('dist/', web);
const mime = {
  html:'text/html', css:'text/css', js:'text/javascript', mjs:'text/javascript',
  json:'application/json', svg:'image/svg+xml', txt:'text/plain', webp:'image/webp', woff2:'font/woff2',
};
const paths = new Map([...files, ...vendor.keys(), 'report.json'].map(name => ['/'+name, name]));
for (const route of routes.keys()) {
  const name = route === '/' ? 'index.html' : route.slice(1)+'/index.html';
  paths.set(route, name);
  if (route !== '/') paths.set(route+'/', name);
}

// Exercise the static build locally without exposing a filesystem or any
// native launch endpoints. Both clean and trailing-slash URLs are supported.
export function preview() {
  const server = createServer((req,res) => {
    res.setHeaders(new Map(Object.entries(headers)));
    res.setHeader('Cache-Control', 'no-store');
    if (req.headers.host !== '127.0.0.1:'+server.address().port) return res.writeHead(403).end();
    if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end();
    const name = paths.get(req.url.split('?')[0]);
    const asset = new URL(name ?? '404.html', root);
    try {
      const info = lstatSync(asset);
      if (!lstatSync(root).isDirectory() || !lstatSync(new URL('./',asset)).isDirectory() ||
          !info.isFile() || info.nlink !== 1) throw Error('Unexpected output');
      const body = readFileSync(asset);
      res.writeHead(name ? 200 : 404, {'Content-Type':mime[asset.pathname.split('.').pop()]});
      res.end(body);
    } catch {
      res.writeHead(503).end('Rebuild the static site.');
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  preview().listen(4191,'127.0.0.1',()=>console.log('Static preview at http://127.0.0.1:4191'));
}
