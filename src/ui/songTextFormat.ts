// Regras de apresentação do texto dos louvores (marcadores de voz, instrumental e colunas).
// Aplicadas só na hora de desenhar: o texto guardado no banco não é alterado.

const VOICE_WORD = "(?:HOMENS|MULHERES|TODOS|TODAS|SERVAS|SENHORAS|VARÕES|VAROES|SOLO|[HMTSV])";
const VOICE_TOKEN = `\\(\\s*${VOICE_WORD}\\s*\\)|\\[\\s*[HMTSV]\\s*\\]`;
const VOICE_ONLY = new RegExp(`^(?:${VOICE_TOKEN})$`, "i");
const VOICE_PREFIX = new RegExp(`^(\\s*)(${VOICE_TOKEN})(?=\\S|\\s+\\S)(.*)$`, "i");
const REPEAT_ONLY = /^[\s(]*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)?\s*$/i;
const BARE_VOICE_LABEL = /^(HOMENS|MULHERES|SERVAS|SENHORAS|VARÕES|VAROES)$/i;
const ANGLE_VOICE = new RegExp(`<\\s*(${VOICE_WORD})\\s*>?`, "gi");

export function isVoiceMarkerSegment(segment: string) {
  return VOICE_ONLY.test(segment.trim());
}

export function isInstrumentalLine(line: string) {
  return /^INSTRUMENT(?:OS|AL|AIS)\s*[:.!]?$/i.test(line.trim());
}

function canonicalVoice(token: string) {
  return token.replace(/\s+/g, "").toLocaleUpperCase("pt-BR");
}

export function normalizeSongLine(rawLine: string) {
  let line = rawLine.replace(ANGLE_VOICE, (_match, word: string) => `(${word.toLocaleUpperCase("pt-BR")})`);
  const bare = BARE_VOICE_LABEL.exec(line.trim());
  if (bare) line = `(${bare[1].toLocaleUpperCase("pt-BR")})`;
  const prefix = VOICE_PREFIX.exec(line);
  if (prefix) {
    const rest = prefix[3].trim();
    // "(TODOS) (2X)" é rótulo + repetição: continua como está.
    if (rest && !REPEAT_ONLY.test(rest)) {
      const body = rest.charAt(0).toLocaleUpperCase("pt-BR") + rest.slice(1);
      line = `${body} ${canonicalVoice(prefix[2])}`;
    }
  }
  return line;
}

export function normalizeSongText(text: string) {
  const lines = text.split("\n").map(normalizeSongLine);
  const result: string[] = [];
  for (const line of lines) {
    const previous = result.length ? result[result.length - 1].trim() : "";
    if (VOICE_ONLY.test(line.trim()) && VOICE_ONLY.test(previous) && canonicalVoice(previous) === canonicalVoice(line.trim())) continue;
    result.push(line);
  }
  return result.join("\n");
}

export type SongColumnRow = { left: string; right: string | null };

const COLUMN_GAP = /^(.*?\S) {3,}(\S.*?)\s*$/;

export function songColumnRows(lines: string[]): SongColumnRow[] | null {
  const rows = lines.map((line) => {
    const match = COLUMN_GAP.exec(line);
    return match ? { left: match[1], right: match[2] } : { left: line, right: null };
  });
  const columnRows = rows.filter((row) => row.right !== null).length;
  return columnRows >= 2 ? rows : null;
}
