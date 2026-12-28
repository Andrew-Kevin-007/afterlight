import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {linkSync, lstatSync, mkdirSync, mkdtempDisposableSync, readdirSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, sep} from 'node:path';
import {buildSite, publicReport} from './build-site.mjs';
import {files, routes, vendor, policy} from './site.mjs';

function temporary(t) {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'afterlight-test-'));
  t.after(() => dir.remove());
  return dir.path;
}

function hashes(out) {
  const digest = {};
  for (const name of readdirSync(out, {recursive:true})) {
    if (lstatSync(join(out,name)).isFile()) {
      digest[name.split(sep).join('/')] = createHash('sha256').update(readFileSync(join(out,name))).digest('hex');
    }
  }
  return digest;
}

test('hosted builds contain exactly the expected public files and reproduce byte for byte', t => {
  const out = temporary(t);
  buildSite(out);
  const first = hashes(out);
  const pages = [...routes.keys()].map(path => path==='/' ? 'index.html' : path.slice(1)+'/index.html');
  const expected = [...files,...vendor.keys(),...pages,'afterlight-relay.txt','report.json','404.html','_headers'].sort();
  assert.deepEqual(Object.keys(first).sort(), expected);
  const config = JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url)));
  assert.equal(config.outputDirectory,'web/dist');
  const rules = config.headers.find(rule => rule.source==='/(.*)').headers;
  assert.equal(rules.find(h=>h.key==='Content-Security-Policy').value,policy);
  assert.equal(readFileSync(join(out,'_headers'),'utf8'), '/*\n'+rules.map(h=>'  '+h.key+': '+h.value+'\n').join(''));
  buildSite(out);
  assert.deepEqual(hashes(out),first);
});

test('unexpected nested content prevents every write and is preserved', t => {
  const out = temporary(t);
  const sentinel = join(out,'index.html');
  const stale = join(out,'dashboard','.env');
  mkdirSync(join(out,'dashboard'));
  writeFileSync(sentinel,'existing');
  writeFileSync(stale,'private');
  assert.throws(()=>buildSite(out),/Unexpected or linked/);
  assert.equal(readFileSync(sentinel,'utf8'),'existing');
  assert.equal(readFileSync(stale,'utf8'),'private');
});

test('linked files and directory junctions are refused before writing', t => {
  const root = temporary(t);
  const out = join(root,'dest');
  const other = join(root,'other');
  mkdirSync(out);
  mkdirSync(other);
  const sentinel = join(other,'index.html');
  writeFileSync(sentinel,'existing');
  symlinkSync(other,join(out,'dashboard'),process.platform==='win32'?'junction':'dir');
  assert.throws(()=>buildSite(out),/Unexpected or linked/);
  assert.throws(()=>buildSite(join(out,'dashboard')),/Unsafe build directory/);
  const second = join(root,'second');
  mkdirSync(second);
  linkSync(sentinel,join(second,'index.html'));
  assert.throws(()=>buildSite(second),/Unexpected or linked/);
  assert.equal(readFileSync(sentinel,'utf8'),'existing');
});

test('the bundled example rejects private material and wrong networks without echoing values',()=>{
  const sample = JSON.parse(readFileSync(new URL('../out/example/report.json',import.meta.url)));
  assert.throws(()=>publicReport('{"memo": private}'),/^Error: Expected a completed public testnet report without private key material$/);
  for (const change of [{network:'other'},{secret:'private'},{memo:'S'+'A'.repeat(55)},{status:'interrupted'},{transactions:[]},{after:sample.before}]) {
    assert.throws(()=>publicReport(JSON.stringify({...sample,...change})),/^Error: Expected a completed public testnet report without private key material$/);
  }
});
