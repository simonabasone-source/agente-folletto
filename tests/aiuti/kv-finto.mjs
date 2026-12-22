// Archivio KV finto, con le operazioni usate dai backup (list e metadata compresi).
export function kvFinto() {
  const m = new Map();
  return {
    m,
    async get(k, tipo) {
      const v = m.get(k)?.v;
      if (v === undefined) return null;
      if (tipo === 'json') return JSON.parse(v);
      return tipo === 'arrayBuffer' ? v.slice(0) : v;
    },
    async put(k, v, opz) { m.set(k, { v, metadata: opz?.metadata }); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) {
      return { keys: [...m].filter(([k]) => k.startsWith(prefix)).map(([name, x]) => ({ name, metadata: x.metadata })), list_complete: true };
    },
  };
}
