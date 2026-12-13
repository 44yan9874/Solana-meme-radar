// Spots coin names and symbols that contain slurs or hate terms, so the
// dashboard can hide them by default (users can choose to show them).
//
// No word filter is perfect: it may miss a new disguised spelling or catch
// an innocent name. Add to the lists below as cases turn up.

// Matched anywhere once the text is cleaned up (lowercase, look-alike
// characters turned into letters, spaces and symbols removed).
const BLOCKED_PARTS = [
  "nigg",
  "nigr",
  "niglet",
  "nignog",
  "kike",
  "kyke",
  "chink",
  "wetback",
  "raghead",
  "towelhead",
  "sandnig",
  "faggot",
  "fagget",
  "tranny",
  "retard",
  "hitler",
  "heilh",
  "siegheil",
  "nazi",
  "swastika",
  "kkk",
  "1488",
  "holohoax",
  "gasthe",
];

// Matched as patterns, for words that are only hateful in combination.
const BLOCKED_PATTERNS = [
  /nig(deer|ga|ger|ra|let|nog|ger)/, // disguised forms like "nigdeer"
  /jew(dolph|gas|oven|rat|bag|hunt|killer)/,
  /(kill|gas|hang)(all)?(the)?(jews|blacks|gays)/,
];

// Words that contain a blocked part but are innocent.
const ALLOWED = ["nigeria", "nigerian", "nigiri", "snigger", "retardant"];

const LOOKALIKES: Record<string, string> = {
  "0": "o",
  "1": "i",
  "!": "i",
  "|": "i",
  "3": "e",
  "4": "a",
  "@": "a",
  "5": "s",
  $: "s",
  "7": "t",
  "+": "t",
  "8": "b",
  "9": "g",
};

function clean(text: string) {
  let s = text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  for (const word of ALLOWED) s = s.split(word).join(" ");
  // Keep digits for "1488"/"kkk" checks before swapping look-alikes.
  const raw = s.replace(/[^a-z0-9]/g, "");
  const swapped = [...s]
    .map((c) => LOOKALIKES[c] ?? c)
    .join("")
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1{2,}/g, "$1$1"); // "niiiigg" -> "niigg"
  return [raw, swapped];
}

export function isOffensiveName(...parts: (string | null | undefined)[]) {
  const text = parts.filter(Boolean).join(" ");
  if (!text) return false;
  for (const s of clean(text)) {
    if (BLOCKED_PARTS.some((part) => s.includes(part))) return true;
    if (BLOCKED_PATTERNS.some((pattern) => pattern.test(s))) return true;
  }
  return false;
}
