// Fake Kickstart ROMs for the tests: a made-up body with a version word and a
// last word that makes the checksum right. The sum is done here with BigInt,
// on purpose not the way src/system-roms.ts does it, so a mistake there can't
// hide behind the same mistake here.
export function fakeKickstart(size: number, major = 40, rev = 63, seed = 7): Uint8Array {
  const d = new Uint8Array(size);
  for (let i = 0; i < size - 4; i++) d[i] = (i * 31 + (i >> 8) * 17 + seed) & 0xff;
  const v = new DataView(d.buffer);
  v.setUint16(12, major);
  v.setUint16(14, rev);
  let total = 0n;
  for (let i = 0; i < size - 4; i += 4) total += BigInt(v.getUint32(i));
  while (total > 0xffffffffn) total = (total & 0xffffffffn) + (total >> 32n);
  v.setUint32(size - 4, Number(0xffffffffn - total));
  return d;
}
