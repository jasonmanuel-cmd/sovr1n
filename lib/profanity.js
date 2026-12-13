// ============================================================
// lib/profanity.js — keep offensive words out of public names.
//
// Used for usernames and business names at sign-up and on profile
// edits (Dec 12 meeting). Checks the text after undoing common
// look-alike swaps (0 -> o, 1 -> i, @ -> a, $ -> s, ...) and removing
// spaces and punctuation, so "b.a.d w0rd" is caught like "badword".
//
// The list is deliberately short and strong: substrings that are
// almost never part of a legitimate business or user name. Words that
// are offensive only on their own are matched as whole words.
// ============================================================

// Matched anywhere inside the squashed name.
const EMBEDDED = [
  'fuck', 'fuk', 'fck', 'shit', 'bitch', 'cunt', 'whore', 'slut', 'nigg', 'niga',
  'faggot', 'fagot', 'retard', 'chink', 'spic', 'kike', 'wetback', 'beaner',
  'tranny', 'rapist', 'molest', 'pedo', 'nazi', 'hitler', 'kkk', 'cock', 'dick',
  'pussy', 'penis', 'vagina', 'dildo', 'porn', 'jizz', 'motherf',
  'asshole', 'bastard', 'twat', 'wank', 'bollock',
];

// Matched only as a whole word (so "Glass Works" and "Scunthorpe" pass).
const WHOLE_WORDS = ['ass', 'fag', 'fags', 'hoe', 'hoes', 'tit', 'tits', 'sex', 'anal', 'cum'];

// Real place or trade names that contain an embedded word above.
const ALLOWED = ['cocktail', 'cockburn', 'hancock', 'peacock', 'dickens', 'dickson', 'dickinson',
  'cumberland', 'cucumber', 'scunthorpe', 'shitake', 'shiitake', 'spice', 'spicy', 'hispanic',
  'auspic', 'conspic', 'despic', 'perspic', 'therapist', 'torpedo', 'pedometer', 'pedometre',
  'retardant', 'fukushima', 'niigata', 'nigata', 'hitchcock', 'babcock', 'woodcock', 'cockpit',
  'cockroach', 'shuttlecock', 'dickey'];

const LOOKALIKES = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '8': 'b', '9': 'g', '+': 't' };

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[0-9!|@$+]/g, ch => LOOKALIKES[ch] || ch);
}

function isProfane(text) {
  const plain = normalize(text);
  if (!plain.trim()) return false;
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  if (words.some(word => WHOLE_WORDS.includes(word))) return true;
  let squashed = plain.replace(/[^a-z]/g, '');
  for (const ok of ALLOWED) squashed = squashed.split(ok).join('');
  // Collapse repeated letters too ("fuuuck"), then check both forms.
  const collapsed = squashed.replace(/(.)\1+/g, '$1');
  return EMBEDDED.some(word => {
    if (squashed.includes(word)) return true;
    const short = word.replace(/(.)\1+/g, '$1');
    return short.length >= 3 && collapsed.includes(short);
  });
}

module.exports = { isProfane };
