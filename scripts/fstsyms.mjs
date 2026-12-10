// Estrae la tabella dei simboli (il vocabolario) incorporata in un file OpenFst.
export function extractWordsFromFst(buf, tableName) {
  const name = Buffer.from(tableName);
  let p = buf.indexOf(name);
  if (p < 0) throw new Error(`Tabella ${tableName} non trovata`);
  p += name.length;
  p += 8; // available_key
  const size = Number(buf.readBigInt64LE(p)); p += 8;
  const words = [];
  for (let i = 0; i < size; i++) {
    const len = buf.readInt32LE(p); p += 4;
    words.push(buf.toString('utf8', p, p + len)); p += len;
    p += 8; // chiave
  }
  return words;
}
