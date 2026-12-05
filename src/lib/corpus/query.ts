// Turns a free-text legal question ("murder ki saza IPC mein?", "anticipatory bail
// under CrPC") into what the bare-act search needs: the acts it names, the words
// worth searching for and the sections a well-known legal concept points at.
// Pure and safe for client and server (and unit tests).
import { significantTerms } from "@/lib/judgments/cite";
import { findActMentions, type ActId } from "./acts";

/* ---------------------------- Hinglish words ---------------------------- */

// Roman-script Hindi that advocates type in questions, mapped to the English word
// the bare acts use. Multi-word phrases come first.
const HINGLISH_PHRASES: [RegExp, string][] = [
  [/\b(agrim|agrím|agreem)\s+(jamanat|zamanat|jamaanat|zamaanat)\b/gi, "anticipatory bail"],
  [/\b(dhara|dhaara)\b/gi, "section"],
];

const HINGLISH_WORDS: Record<string, string> = {
  saza: "punishment",
  sazaa: "punishment",
  saja: "punishment",
  sajaa: "punishment",
  dand: "punishment",
  jamanat: "bail",
  zamanat: "bail",
  jamaanat: "bail",
  zamaanat: "bail",
  chori: "theft",
  chor: "theft",
  hatya: "murder",
  qatl: "murder",
  katl: "murder",
  khoon: "murder",
  dhokha: "cheating",
  dhoka: "cheating",
  dhokhadhadi: "cheating",
  dhokadhadi: "cheating",
  talaq: "divorce",
  talak: "divorce",
  dahej: "dowry",
  giraftari: "arrest",
  girftari: "arrest",
  griftari: "arrest",
  balatkar: "rape",
  apharan: "kidnapping",
  agwa: "kidnapping",
  manhani: "defamation",
  maanhani: "defamation",
  badnami: "defamation",
  gawah: "witness",
  gawaah: "witness",
  gavah: "witness",
  saboot: "evidence",
  sabut: "evidence",
  saakshya: "evidence",
  sakshya: "evidence",
  guzara: "maintenance",
  gujara: "maintenance",
  bharan: "maintenance",
  dhamki: "intimidation",
  marpeet: "hurt",
  maarpeet: "hurt",
  marpit: "hurt",
  aatmhatya: "suicide",
  atmahatya: "suicide",
  khudkushi: "suicide",
  vivah: "marriage",
  shaadi: "marriage",
  shadi: "marriage",
  patni: "wife",
  pati: "husband",
  bachche: "children",
  bachcha: "child",
  jaalsazi: "forgery",
  jalsazi: "forgery",
  ghuskar: "trespass",
};

// Hindi function words and question words, and English words that only frame a
// question. "punishable" and "offence(s)" appear in almost every penal section, so
// as search words they drown out the ones that matter.
const HINGLISH_FILLER = new Set(
  (
    "kya kyaa hai hain tha thi ho hota hoti hote hoga hogi ki ka ke ko mein me mai main se par pe aur ya " +
    "kaise kaisa kaisi kab kahan kahaan kyu kyun kyon kitni kitna kitne koi kuch sab bhi hi toh na nahi nahin " +
    "batao bataye bataiye bataen batayein samjhao samjhaiye samjhayein btao bta bata liye lie wala wali wale " +
    "kar karna karte kare karein kiya kiye gaya gayi raha rahi rahe sakta sakti sakte chahiye milti milta milegi " +
    "iski iska iske uski uska uske inki unki yeh ye woh wo jo jab agar mujhe hume hamein humein apna apni apne " +
    "under what which mean means meaning define definition about regarding related relating provision provisions " +
    "punishable offence offences equivalent corresponding counterpart file filed filing lodge lodged apply applied " +
    "get getting"
  ).split(" "),
);

/**
 * Hinglish to English and filler removed, so "IPC 420 kya hai" searches like
 * "IPC 420" and "murder ki saza" like "murder punishment".
 */
export function normaliseLegalQuery(text: string): string {
  let s = text;
  for (const [re, to] of HINGLISH_PHRASES) s = s.replace(re, to);
  return s
    .split(/(\s+)/)
    .map((tok) => {
      const word = tok.toLowerCase().replace(/[^a-z]/g, "");
      if (!word) return tok;
      if (HINGLISH_WORDS[word]) return HINGLISH_WORDS[word];
      if (HINGLISH_FILLER.has(word)) return " ";
      return tok;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/* ---------------------------- legal concepts ---------------------------- */

type ConceptRef = { actId: ActId; sectionNo: string };

// Well-known concepts whose sections do not use the everyday name ("anticipatory
// bail" is s. 438 CrPC, "Direction for grant of bail to person apprehending arrest").
// Written against the old codes; the new-code sections come from the official
// correspondence table at search time. More specific phrases first.
const CONCEPTS: { re: RegExp; refs: [ActId, string][] }[] = [
  { re: /\banticipatory\s+bail|pre[-\s]?arrest\s+bail/i, refs: [["CRPC", "438"]] },
  { re: /\b(default|statutory)\s+bail|\bremand\b|judicial\s+custody|police\s+custody/i, refs: [["CRPC", "167"]] },
  { re: /\b(regular|grant\s+of)\s+bail\b|\bbail\s+(application|plea)\b/i, refs: [["CRPC", "437"], ["CRPC", "439"]] },
  { re: /\bbail\b/i, refs: [["CRPC", "436"], ["CRPC", "437"], ["CRPC", "439"]] },
  { re: /\b156\s*\(\s*3\s*\)/i, refs: [["CRPC", "156"]] },
  { re: /\bzero\s+f\.?i\.?r\b|\bf\.?i\.?r\b|first\s+information\s+report/i, refs: [["CRPC", "154"]] },
  { re: /\bsummons?\b/i, refs: [["CRPC", "61"], ["CRPC", "204"]] },
  { re: /\bwarrant\b/i, refs: [["CRPC", "70"], ["CRPC", "73"]] },
  { re: /\bproclaimed\s+offender/i, refs: [["CRPC", "82"], ["CRPC", "83"]] },
  { re: /\bquash(ing|ed)?\b|inherent\s+powers?/i, refs: [["CRPC", "482"]] },
  { re: /\bcharge[-\s]?sheet|final\s+report|police\s+report/i, refs: [["CRPC", "173"]] },
  { re: /\b41\s?a\s+notice|notice\s+of\s+appearance/i, refs: [["CRPC", "41A"]] },
  { re: /\barrest\s+without\s+(a\s+)?warrant/i, refs: [["CRPC", "41"]] },
  { re: /\bcompound(ing|able)\b/i, refs: [["CRPC", "320"]] },
  { re: /\brevision(al)?\b/i, refs: [["CRPC", "397"], ["CRPC", "401"]] },
  { re: /\bprivate\s+complaint|complaint\s+(case|to\s+magistrate)/i, refs: [["CRPC", "200"]] },
  { re: /\bmaintenance\b|\balimony\b/i, refs: [["CRPC", "125"], ["HMA", "24"], ["HMA", "25"]] },
  { re: /\bcheque\s+(bounce|dishono[u]?r|return)|dishono[u]?r(ed)?\s+(of\s+)?cheque|\bbounced?\s+cheque/i, refs: [["NIA", "138"], ["NIA", "139"]] },
  { re: /\bdying\s+declaration/i, refs: [["IEA", "32"]] },
  { re: /\bconfession/i, refs: [["IEA", "24"], ["IEA", "25"], ["IEA", "26"]] },
  { re: /\bdiscovery\s+statement|recovery\s+(at|on)\s+the\s+instance|disclosure\s+statement/i, refs: [["IEA", "27"]] },
  { re: /\b65\s?b\b|electronic\s+(record|evidence)|certificate\s+for\s+electronic/i, refs: [["IEA", "65B"]] },
  { re: /\bhostile\s+witness/i, refs: [["IEA", "154"]] },
  { re: /\bburden\s+of\s+proof/i, refs: [["IEA", "101"]] },
  { re: /\bexpert\s+(opinion|evidence|witness)/i, refs: [["IEA", "45"]] },
  { re: /\battempt\s+to\s+murder|attempted\s+murder/i, refs: [["IPC", "307"]] },
  { re: /\bdowry\s+death/i, refs: [["IPC", "304B"], ["IEA", "113B"]] },
  { re: /\bdeath\s+(caused\s+)?by\s+negligence|rash\s+and\s+negligent|\bhit\s+and\s+run/i, refs: [["IPC", "304A"]] },
  { re: /\bculpable\s+homicide/i, refs: [["IPC", "299"], ["IPC", "304"]] },
  { re: /\bmurder\b/i, refs: [["IPC", "300"], ["IPC", "302"]] },
  { re: /\bcriminal\s+breach\s+of\s+trust|\bembezzle/i, refs: [["IPC", "405"], ["IPC", "406"]] },
  { re: /\bcheat(ing|ed)?\b|\bfraud\b/i, refs: [["IPC", "415"], ["IPC", "420"]] },
  { re: /\bcruelty\b|\b498\s?a\b|domestic\s+violence|harassment\s+for\s+dowry/i, refs: [["IPC", "498A"]] },
  { re: /\bdefam(ation|atory|ed)/i, refs: [["IPC", "499"], ["IPC", "500"]] },
  { re: /\bgang\s+rape/i, refs: [["IPC", "376D"]] },
  { re: /\brape\b/i, refs: [["IPC", "375"], ["IPC", "376"]] },
  { re: /\bacid\s+attack/i, refs: [["IPC", "326A"]] },
  { re: /\bstalk(ing|er)?\b/i, refs: [["IPC", "354D"]] },
  { re: /\bsexual\s+harassment/i, refs: [["IPC", "354A"]] },
  { re: /\bmolest(ation)?|outrag(e|ing)\s+(the\s+)?modesty/i, refs: [["IPC", "354"]] },
  { re: /\btheft\b|\bstealing\b|\bstolen\b/i, refs: [["IPC", "378"], ["IPC", "379"]] },
  { re: /\bextortion\b/i, refs: [["IPC", "383"], ["IPC", "384"]] },
  { re: /\bdacoity\b/i, refs: [["IPC", "391"], ["IPC", "395"]] },
  { re: /\brobbery\b/i, refs: [["IPC", "390"], ["IPC", "392"]] },
  { re: /\bkidnap(ping|ped)?\b/i, refs: [["IPC", "359"], ["IPC", "363"]] },
  { re: /\babduct(ion|ed)?\b/i, refs: [["IPC", "362"]] },
  { re: /\bcriminal\s+intimidation|\bthreaten(ing|ed)?\b/i, refs: [["IPC", "503"], ["IPC", "506"]] },
  { re: /\bgrievous\s+hurt/i, refs: [["IPC", "320"], ["IPC", "325"]] },
  { re: /\bhurt\b|\bassault\b/i, refs: [["IPC", "319"], ["IPC", "323"]] },
  { re: /\bcriminal\s+conspiracy|\bconspiracy\b/i, refs: [["IPC", "120A"], ["IPC", "120B"]] },
  { re: /\bcommon\s+intention/i, refs: [["IPC", "34"]] },
  { re: /\bcommon\s+object|unlawful\s+assembly/i, refs: [["IPC", "141"], ["IPC", "149"]] },
  { re: /\babetment\s+(of|to)\s+suicide|\bsuicide\b/i, refs: [["IPC", "306"], ["IEA", "113A"]] },
  { re: /\bsedition\b/i, refs: [["IPC", "124A"]] },
  { re: /\bforg(ery|ed)\b/i, refs: [["IPC", "463"], ["IPC", "465"]] },
  { re: /\btrespass\b/i, refs: [["IPC", "441"], ["IPC", "447"]] },
  { re: /\bmischief\b/i, refs: [["IPC", "425"], ["IPC", "426"]] },
  { re: /\briot(ing)?\b/i, refs: [["IPC", "146"], ["IPC", "147"]] },
  { re: /\bdisappearance\s+of\s+evidence|destroy(ing)?\s+evidence/i, refs: [["IPC", "201"]] },
  { re: /\bdivorce\s+by\s+mutual\s+consent|mutual\s+(consent\s+)?divorce/i, refs: [["HMA", "13B"]] },
  { re: /\bdivorce\b/i, refs: [["HMA", "13"]] },
  { re: /\brestitution\s+of\s+conjugal/i, refs: [["HMA", "9"]] },
  { re: /\bjudicial\s+separation/i, refs: [["HMA", "10"]] },
  { re: /\bchild\s+custody|custody\s+of\s+(the\s+)?child/i, refs: [["HMA", "26"]] },
  { re: /\brti\s+(application|request)|apply\s+for\s+information/i, refs: [["RTI", "6"]] },
  { re: /\b(first|second)\s+appeal\b.*\brti\b|\brti\b.*\bappeal/i, refs: [["RTI", "19"]] },
  { re: /\bconsumer\s+complaint/i, refs: [["CPA", "35"]] },
];

/** Sections that well-known concepts in the question point at (old-code numbering), in question order. */
export function conceptSections(text: string, max = 6): ConceptRef[] {
  const found: { at: number; refs: [ActId, string][] }[] = [];
  let rest = text;
  for (const c of CONCEPTS) {
    const m = rest.match(c.re);
    if (!m || m.index === undefined) continue;
    found.push({ at: m.index, refs: c.refs });
    // Blank the match so "gang rape" does not also count as "rape".
    rest = `${rest.slice(0, m.index)}${" ".repeat(m[0].length)}${rest.slice(m.index + m[0].length)}`;
  }
  const out: ConceptRef[] = [];
  for (const f of found.sort((a, b) => a.at - b.at)) {
    for (const [actId, sectionNo] of f.refs) {
      if (!out.some((r) => r.actId === actId && r.sectionNo === sectionNo)) out.push({ actId, sectionNo });
    }
  }
  return out.slice(0, max);
}

/* ------------------------------ the analysis ----------------------------- */

// PostgreSQL's English stop words: to_tsquery drops them, so a search word that is
// one could never match and would make "all words" impossible to satisfy.
const PG_ENGLISH_STOP = new Set(
  (
    "i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers herself " +
    "it its itself they them their theirs themselves what which who whom this that these those am is are was were be " +
    "been being have has had having do does did doing a an the and but if or because as until while of at by for with " +
    "about against between into through during before after above below to from up down in out on off over under again " +
    "further then once here there when where why how all any both each few more most other some such no nor not only " +
    "own same so than too very s t can will just don should now"
  ).split(" "),
);

export type StatuteQuery = {
  /** Acts the question names, in order ("IPC", "CRPC"). Empty when it names none. */
  acts: ActId[];
  /** Search words without act names, section numbers or filler (at most 8). */
  terms: string[];
  /** Sections the question's legal concepts point at (old-code numbering). */
  concepts: ConceptRef[];
};

/**
 * Splits a question into acts, search words and concept sections. Act names are
 * taken out of the words: section text almost never says "IPC" or "CrPC", so
 * searching for them found nothing.
 */
export function analyseStatuteQuery(question: string): StatuteQuery {
  const q = normaliseLegalQuery(question.slice(0, 1000));
  const mentions = findActMentions(q);
  const acts = [...new Set(mentions.map((m) => m.actId))];
  let rest = q;
  for (const m of [...mentions].reverse()) rest = `${rest.slice(0, m.start)} ${rest.slice(m.end)}`;
  // Section numbers ("302", "498A", "(1)(a)") are resolved as references, not searched as words.
  rest = rest.replace(/(?<![\w])\d{1,4}[A-Za-z]{0,3}(?:\s?\(\s?[0-9a-zA-Z]{1,5}\s?\))*(?![\w])/g, " ");
  const terms = significantTerms(rest, 8).filter((t) => !/^\d+$/.test(t) && !HINGLISH_FILLER.has(t) && !PG_ENGLISH_STOP.has(t));
  return { acts, terms, concepts: conceptSections(q) };
}
