// Explicit opt-in. This drives a real preview in a fresh profile, with no
// response fixtures, retries or automatic restart after ambiguous submissions.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

if (process.argv.length !== 3 || process.argv[2] !== '--testnet') {
  throw Error('Pass --testnet to send disposable Stellar Testnet transactions.');
}

// Run inside the page. Do not copy browser logs, untrusted status text,
// request bodies or DOM contents to stdout, even on assertion failure.
function watchPage() {
  let logged = false, exposed = false;
  for (const name of ['log','info','warn','error','debug','trace','table','dir','dirxml','group','groupCollapsed']) {
    console[name] = () => { logged = true; };
  }
  const key = /\bS[A-Z2-7]{55}\b|-----BEGIN [^<]*PRIVATE KEY-----|"(?:secret|privateKey|seed)"\s*:/i;
  const inspect = () => {
    const panel = document.getElementById('rescue');
    if (key.test(location.href) || (panel && key.test(panel.outerHTML))) exposed = true;
  };
  new MutationObserver(inspect).observe(document, {subtree:true, childList:true, attributes:true, characterData:true});
  window.checkRescue = () => {
    const panel = document.getElementById('rescue');
    const visible = id => Boolean(document.querySelector('#' + id + ':enabled')?.checkVisibility());
    return {
      logged, exposed, stored:Boolean(localStorage.length || sessionStorage.length),
      start:visible('beginRescue'), confirm:visible('continueRescue'),
      done:panel?.dataset.state === 'done', failed:panel?.dataset.state === 'failed',
      status:Boolean(document.getElementById('rescueStatus')?.textContent.trim()),
      count:document.querySelectorAll('#rescueEvents li').length,
    };
  };
}

function inspectReceipts() {
  const hashes = new Set();
  let refusals = 0;
  for (const item of document.querySelectorAll('#rescueEvents li')) {
    const links = item.querySelectorAll('a[href]');
    if (item.dataset.result === 'success' && links.length === 1) {
      const match = /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/([a-f0-9]{64})$/.exec(links[0].href);
      if (match) hashes.add(match[1]);
    } else if (item.dataset.result === 'rejected at submission' && !links.length && item.textContent.includes('tx_bad_auth')) {
      refusals++;
    }
  }
  return {hashes:[...hashes], refusals};
}

await withPreview(async (client, origin) => {
  const {send, js, errors} = client;
  await client.attach();
  // The site's CSP restricts requests. Block the public-network lookup too.
  await send('Network.setBlockedURLs', {urls:['https://horizon.stellar.org/*']});
  await send('Page.addScriptToEvaluateOnNewDocument', {source:'(' + watchPage.toString() + ')()'});
  await send('Page.navigate', {url:origin + '/demo#lifeboat'});
  let started = false, lastConfirmation = -1, lastCount = 0;
  const deadline = Date.now() + 390_000;
  while (Date.now() < deadline) {
    await delay(250);
    const state = await js('window.checkRescue?.()');
    if (!state) continue;
    assert.ok(!state.logged, 'Unexpected page console output');
    assert.ok(!state.exposed, 'Potential private material in the page');
    assert.ok(!state.stored, 'Unexpected browser storage');
    assert.ok(!errors.includes('script exception'), 'Unhandled browser exception');
    assert.ok(!state.failed, 'Lifeboat stopped after ' + state.count + ' receipts. No retry attempted.');
    if (state.count !== lastCount) {
      assert.ok(started && state.count > lastCount && state.count <= 12, 'Unexpected receipt count');
      lastCount = state.count;
      console.log('Lifeboat receipts:', lastCount);
    }
    if (state.done) {
      assert.ok(started && lastConfirmation >= 0 && state.status);
      assert.equal(state.count, 12);
      const {hashes, refusals} = await js('(' + inspectReceipts.toString() + ')()');
      assert.equal(hashes.length, 10, 'Expected ten distinct testnet transaction links');
      assert.equal(refusals, 2, 'Expected two authorization refusals without ledger links');
      console.log('Lifeboat completed with two tx_bad_auth refusals and ten testnet transactions.', hashes);
      return;
    }
    if (!started && state.start) {
      assert.ok(!state.confirm && state.count === 0);
      started = true;
      await js('document.getElementById("beginRescue").click()');
    } else if (started && state.confirm && state.count > lastConfirmation) {
      // Only one click at each receipt boundary, even if the button remains visible.
      lastConfirmation = state.count;
      await js('document.getElementById("continueRescue").click()');
    }
  }
  throw Error('Lifeboat timed out after ' + lastCount + ' receipts. No retry attempted.');
}, 420_000);
