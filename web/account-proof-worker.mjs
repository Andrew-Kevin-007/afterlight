import {prove} from './account-proof.mjs';
import {check, hex} from './account-keys.mjs';

self.onmessage = async ({data:{seed,context}}) => {
  try {
    const response = await fetch('/pokos_web.wasm', {credentials:'omit',redirect:'error'});
    check(response.ok);
    const wasm = await response.arrayBuffer();
    check(hex(new Uint8Array(await crypto.subtle.digest('SHA-256', wasm))) === '52446d4763af1c5be0a28e7c31c7844fc05d257fc5432465ff790678e7ea6a2c');
    const proof = await prove(wasm, seed, context);
    self.postMessage(proof,[proof.buffer]);
  } catch {
    self.postMessage(null);
  } finally {
    seed.fill(0);
    self.close();
  }
};
