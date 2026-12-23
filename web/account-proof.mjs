// One fresh, import-free Wasm instance per proof. Drop its heap and all inputs after use.
import {check, hex} from './account-keys.mjs';

export async function prove(wasm, seed, context) {
  check(seed.length === 32 && context.length === 32);
  const entropy = crypto.getRandomValues(new Uint8Array(64));
  let heap;
  try {
    const module = await WebAssembly.compile(wasm);
    check(WebAssembly.Module.imports(module).length === 0);
    const {exports:api} = await WebAssembly.instantiate(module, {});
    heap = api.memory;
    const input = new Uint8Array(heap.buffer, api.input(), 128);
    input.set(seed);
    input.set(context, 32);
    input.set(entropy, 64);
    const length = api.prove();
    check(length > 144 && length <= 131072);
    const proof = new Uint8Array(heap.buffer, api.output(), length).slice();
    check(hex(proof.subarray(104,136)) === hex(context));
    return proof;
  } finally {
    seed.fill(0);
    entropy.fill(0);
    if (heap) new Uint8Array(heap.buffer).fill(0);
  }
}

export function browserProof(seed, context) {
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL('./account-proof-worker.mjs',import.meta.url),{type:'module'});
    const stop = () => {clearTimeout(timer);worker.terminate();};
    const fail = () => {stop();reject(Error('This device could not finish the proof. Your account has not been recovered.'));};
    const timer = setTimeout(fail,150000);
    worker.onerror = fail;
    worker.onmessage = ({data}) => {
      if (!(data instanceof Uint8Array)) return fail();
      stop();
      resolve(data);
    };
    worker.postMessage({seed,context}, [seed.buffer]);
  });
}
