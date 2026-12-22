// Explicit opt-in only. Runs the actual page in a fresh browser profile.
// Do not record request bodies, keys or raw browser logs.
import {strict as assert} from 'node:assert';
import {setTimeout as delay} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

if (process.argv.length !== 3 || process.argv[2] !== '--testnet') {
  throw Error('Pass --testnet to send disposable Stellar Testnet transactions.');
}
await withPreview(async (client, origin) => {
  const {send, js} = client;
  const until = async expression => {
    for (let attempt = 0; attempt < 500; attempt++) {
      if (await js(expression)) return;
      await delay(200);
    }
    throw Error('Testnet step timed out.');
  };
  await client.attach();
  // The ordinary browser suite blocks all HTTPS. Here the app's own CSP and
  // its fixed testnet endpoints apply, without replacing any network response.
  await send('Network.setBlockedURLs', {urls:[]});
  await send('Page.navigate', {url:origin + '/demo#challenge'});
  await until('document.querySelector("#advance:enabled") && !document.getElementById("choice").hidden');
  await js('document.getElementById("amount").value = "2.75"');
  await js('document.getElementById("amount").dispatchEvent(new Event("input"))');
  assert.equal(await js('document.getElementById("planned").textContent'), '2.75');
  for (let i = 1; i <= 5; i++) {
    await js('document.getElementById("advance").click()');
    await until('!document.getElementById("advance").disabled');
    const status = await js('document.getElementById("status").textContent');
    console.log(status);
    assert.equal(await js('document.querySelectorAll("#events li").length'), i);
    assert.equal(await js('document.querySelectorAll("#attempts .paid").length'), i === 5 ? 2 : Number(i >= 2));
    assert.equal(await js('document.querySelectorAll("#attempts .denied").length'), Number(i >= 4));
    assert.equal(await js('document.querySelector("#decision").checkVisibility()'), i === 4);
    if (i === 3) assert.match(status, /hashes match/);
    if (i === 4) assert.match(await js('document.querySelector("#decision").textContent'), /tx_bad_auth/);
  }
  assert.ok(await js('document.querySelector(".direction #verify")?.checkVisibility()'));
  assert.ok(await js('document.querySelector(".direction #save")?.checkVisibility()'));
  assert.equal(await js('document.getElementById("nextMode").target'), '_blank');
  await js('document.getElementById("verify").click()');
  await until('!document.getElementById("verify").disabled');
  assert.match(await js('document.getElementById("checked").textContent'), /^4 handover records matched/);
  // Read the public export directly from the download link, avoiding the
  // browser's downloads folder. This does not change the transaction code.
  await js(`const originalClick = HTMLAnchorElement.prototype.click;
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      window.receiptBlob = blob;
      return create(blob);
    };
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) window.receiptURL = this.href;
      else originalClick.call(this);
    };
    document.getElementById('save').click();
    URL.createObjectURL = create;
    HTMLAnchorElement.prototype.click = originalClick`);
  assert.equal(await js('window.receiptURL?.startsWith("blob:")'), true);
  const receipt = await js('window.receiptBlob.text().then(JSON.parse)');
  assert.equal(receipt.complete, true);
  assert.equal(receipt.amount, '2.75');
  assert.equal(receipt.transactions[2].hash, receipt.handoverHash);
  assert.equal(receipt.transactions[3].code, 'tx_bad_auth');
  assert.doesNotMatch(JSON.stringify(receipt), /\bS[A-Z2-7]{55}\b|secret|private|seed/i);
  assert.equal(await js('document.getElementById("nextMode").hash'), '#lifeboat');
  await send('Page.navigate', {url:origin + '/dashboard#verifyReceipt'});
  await until('document.querySelector("#receiptForm")?.onsubmit != null');
  await js(`(() => {
    const data = new DataTransfer();
    data.items.add(new File([${JSON.stringify(JSON.stringify(receipt))}], 'handover.json'));
    document.querySelector('#receiptFile').files = data.files;
    document.querySelector('#receiptForm').requestSubmit();
  })()`);
  await until('!document.getElementById("receiptFile").disabled');
  assert.equal(await js('document.querySelector("#receiptResult code")?.textContent'), receipt.account);
  assert.equal(await js('document.querySelector("#receiptResult strong")?.textContent'), 'Both 2.75 XLM payments match.');
  console.log('Downloaded receipt verified in a fresh page.');
  console.log(receipt.account, receipt.transactions.map(t => t.hash || t.code));
}, 300000);
