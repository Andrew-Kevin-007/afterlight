import {lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {portableRelay} from './portable-build.mjs';
import {integrity} from '../web/sdk.mjs';
import {milestones} from '../web/timeline.mjs';
import {join, relative} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {web, routes, files, page, policy, vendor} from './site.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const headers = {
  'Content-Security-Policy': policy,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function parts(path) {
  const names = path.split('/');
  if (!names.every(name => /^@?[a-z0-9_][a-z0-9_.-]*$/i.test(name))) throw Error('Invalid build path');
  return names;
}

// Check each parent as well as the file. A symlinked directory can otherwise
// redirect an apparently public asset to a private location.
function source(url) {
  const name = relative(root, fileURLToPath(url)).replaceAll('\\', '/');
  let current = root;
  for (const part of parts(name)) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) throw Error('Linked build source: '+name);
  }
  if (!lstatSync(current).isFile()) throw Error('Expected a regular file: '+name);
  return current;
}

export function publicReport(text) {
  // JSON.parse may include raw input in its syntax error. Keep raw examples
  // and credential-like values out of deployment logs, even on bad input.
  const message = 'Expected a completed public testnet report without private key material';
  let report;
  try {
    report = JSON.parse(text);
  } catch {
    throw Error(message);
  }
  const canonical = JSON.stringify(report, null, 2);
  if (report?.network !== 'Test SDF Network ; September 2015' || report.status !== 'complete' ||
      /(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/.test(canonical) ||
      /"[^"]*(?:secret|seed|private)[^"]*"\s*:/i.test(canonical)) {
    throw Error(message);
  }
  try {
    if (milestones(report).length !== 7) throw Error(message);
  } catch {
    throw Error(message);
  }
  return canonical+'\n';
}

export function manifest() {
  const entries = new Map();
  function add(name, value) {
    parts(name);
    if (entries.has(name)) throw Error('Duplicate build path: '+name);
    entries.set(name, typeof value === 'string' ? Buffer.from(value.replaceAll('\r\n', '\n')) : value);
  }
  for (const template of ['console.html','live.html','shell.html','public.html','workspace.html']) source(new URL(template, web));
  for (const [path, file] of routes) {
    source(new URL(file, web));
    add(path === '/' ? 'index.html' : path.slice(1)+'/index.html', page(path, true));
  }
  for (const name of files) {
    const text = /\.(?:css|m?js|txt|svg|json|html)$/i.test(name);
    add(name, readFileSync(source(new URL(name, web)), text ? 'utf8' : null));
  }
  for (const [name, url] of vendor) add(name, readFileSync(source(url), 'utf8'));
  // Verify the published bytes here too. A release with a mismatched vendor
  // bundle would disable the wallet and rehearsal after the user consents.
  if ('sha384-'+createHash('sha384').update(entries.get('stellar-sdk.js')).digest('base64') !== integrity) {
    throw Error('Stellar SDK integrity mismatch');
  }
  add('afterlight-relay.txt',portableRelay(entries,source));
  add('report.json', publicReport(readFileSync(source(new URL('../out/example/report.json', web)), 'utf8')));
  // A top-level 404 prevents a missing API path from serving the home page.
  add('404.html', '<!doctype html><html lang="en"><meta charset="utf-8"><title>Page unavailable | Afterlight</title><h1>Page unavailable</h1><a href="/">Return to Afterlight</a></html>\n');
  add('_headers', '/*\n'+Object.entries(headers).map(([key,value]) => '  '+key+': '+value+'\n').join(''));
  return entries;
}

// Refuse unexpected content without deleting anything. A stale report or key
// left by a previous build must never ride along in a published directory.
function checkOutput(dir, entries, prefix='') {
  if (!lstatSync(dir).isDirectory()) throw Error('Unsafe build directory');
  for (const file of readdirSync(dir)) {
    const name = prefix+file;
    const path = join(dir, file);
    const stat = lstatSync(path);
    if (stat.isDirectory() && [...entries.keys()].some(key => key.startsWith(name+'/'))) {
      checkOutput(path, entries, name+'/');
    } else if (!stat.isFile() || stat.nlink !== 1 || !entries.has(name)) {
      throw Error('Unexpected or linked build output: '+name+'. Build in a clean checkout.');
    }
  }
}

export function buildSite(dir=fileURLToPath(new URL('dist/', web))) {
  const entries = manifest();
  if (!lstatSync(dir, {throwIfNoEntry:false})) mkdirSync(dir);
  checkOutput(dir, entries);
  for (const [name, data] of entries) {
    const segments = parts(name);
    segments.pop();
    if (segments.length) mkdirSync(join(dir, ...segments), {recursive:true});
    writeFileSync(join(dir, name), data);
  }
  checkOutput(dir, entries);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildSite();
  console.log('Static site ready in web/dist');
}
