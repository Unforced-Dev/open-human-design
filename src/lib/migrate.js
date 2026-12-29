/**
 * Saved people → Open Birth Chart, as a file or a direct link.
 *
 * Both carry Open Birth Chart's own people-backup shape (its `/people` page reads it), so there is one
 * format and one importer: the preview, duplicate check and error rows live there, not here. Nothing is
 * filtered out here either; a record it can't read shows up in its preview instead of vanishing.
 *
 * The link puts the people after `#`, which browsers never send to a server.
 */

export const OBC_ORIGIN = 'https://openbirthchart.com';
/** Longer links get cut by some browsers and apps; above this the file is the way. */
const MAX_URL_LENGTH = 16000;

/** One saved profile (natalengine storage shape) → Open Birth Chart's backup row. */
function toObcPerson(p) {
  const loc = p.location || {};
  return {
    name: p.name || 'Unnamed',
    date: p.birthDate,
    // An unknown time is stored here as 12:00 plus a flag: never pass that on as a real noon birth.
    time: p.timeUnknown || !p.birthTime ? { certainty: 'unknown' } : { certainty: 'exact', time: p.birthTime },
    place: loc.name ?? null,
    lat: loc.lat ?? null,
    lon: loc.lon ?? null,
    iana: loc.iana ?? null,
    utcOffset: loc.timezone ?? null
  };
}

/**
 * People saved here plus the account's. For someone in both, the later edit; but a copy here that lost its
 * place or UTC offset (an earlier sync dropped offsets typed by hand) takes the account's. A deletion in the
 * account counts as an edit: it takes the person out unless they were edited here after it.
 */
export function mergePeople(here, account) {
  const byId = new Map(here.map(p => [p.id, p]));
  for (const theirs of account) {
    const ours = byId.get(theirs.id);
    const later = !ours || (theirs.updatedAt || '') > (ours.updatedAt || '');
    if (theirs.deletedAt) { if (later) byId.delete(theirs.id); }
    else if (later) byId.set(theirs.id, theirs);
    else if (!ours.location) byId.set(theirs.id, { ...ours, location: theirs.location });
  }
  return [...byId.values()];
}

export function buildExport(profiles, now = new Date()) {
  return {
    version: 1,
    source: 'openhumandesign.com',
    exportedAt: now.toISOString(),
    people: profiles.map(toObcPerson)
  };
}

export function exportFilename(now = new Date()) {
  return `open-human-design-people-${now.toISOString().slice(0, 10)}.json`;
}

/** The direct link, or null when there is nobody to bring or too many people to fit. */
export function buildHandoffUrl(profiles) {
  if (!profiles.length) return null;
  const url = `${OBC_ORIGIN}/people#import=${encodeURIComponent(JSON.stringify({ people: profiles.map(toObcPerson) }))}`;
  return url.length > MAX_URL_LENGTH ? null : url;
}
