// Talks to a Web Worker that runs its own copy of the engine: send {cmd, arg}, get the answer back.
// onInfo (optional) receives the live search progress the worker posts while it thinks.
export function makeRpc(worker, onInfo = null) {
  let nextId = 1;
  const pending = new Map();
  worker.onmessage = (e) => {
    if (e.data.info) { if (onInfo) onInfo(e.data.info); return; }
    const resolve = pending.get(e.data.id);
    pending.delete(e.data.id);
    if (resolve) resolve(e.data.value);
  };
  return (cmd, arg) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    worker.postMessage({ id, cmd, arg });
  });
}
