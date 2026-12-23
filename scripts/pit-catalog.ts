// Public static catalogue. Only approved geometry; never accept captures or candidates.
import {createHash} from 'node:crypto';
export function buildPitCatalogue(snapshot: any) {
  const fail = () => {
    throw new Error('Catalogue des stands invalide');
  };
  if (
    !snapshot ||
    snapshot.format !== 1 ||
    !Number.isSafeInteger(snapshot.revision) ||
    snapshot.revision < 1 ||
    typeof snapshot.allKnownValidated !== 'boolean' ||
    !Array.isArray(snapshot.circuits) ||
    snapshot.circuits.length > 1000 ||
    (snapshot.allKnownValidated && !snapshot.circuits.length)
  )
    fail();
  const keys = new Set();
  const roundEven = (n: number) => {
    const f = Math.floor(n);
    return n - f === 0.5 ? f + (f % 2) : Math.round(n);
  };
  const circuits = snapshot.circuits.map((g: any) => {
    if (
      !g ||
      g.validated !== true ||
      typeof g.track !== 'string' ||
      !g.track.trim() ||
      g.track !== g.track.trim() ||
      g.track.length > 200 ||
      typeof g.revision !== 'string' ||
      !g.revision.trim() ||
      g.revision.length > 100
    )
      fail();
    const {length, entry, span, slipIn, slipOut} = g;
    if (
      ![length, entry, span, slipIn, slipOut].every(Number.isFinite) ||
      length <= 100 ||
      length > 50000 ||
      entry < 0 ||
      entry >= length ||
      span <= 5 ||
      span >= length / 2 ||
      slipIn <= 0 ||
      slipOut <= 0 ||
      span + slipIn + slipOut >= length / 2
    )
      fail();
    const key = g.track + '|' + roundEven(length);
    if (keys.has(key)) fail();
    keys.add(key);
    return {track: g.track, length, revision: g.revision, entry, span, slipIn, slipOut, validated: true};
  });
  const body = JSON.stringify({format: 1, revision: snapshot.revision, allKnownValidated: snapshot.allKnownValidated, circuits}) + '\n';
  const size = Buffer.byteLength(body);
  if (size > 1024 * 1024) fail();
  const sha256 = createHash('sha256').update(body).digest('hex');
  return {
    body,
    manifest: {format: 1, revision: snapshot.revision, size, sha256, count: circuits.length, allKnownValidated: snapshot.allKnownValidated}
  };
}
