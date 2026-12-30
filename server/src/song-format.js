// Regras compartilhadas de formatação, limpeza e modelo de extras dos louvores.
// Espelha src/ui/songTextFormat.ts e src/ui/App.tsx para manter a prévia e o salvamento 100% fiéis ao Electron.

const VOICE_WORD = "(?:HOMENS|MULHERES|TODOS|TODAS|SERVAS|SENHORAS|VARÕES|VAROES|SOLO|[HMTSV])";
const VOICE_TOKEN = "\\(\\s*" + VOICE_WORD + "\\s*\\)|\\[\\s*[HMTSV]\\s*\\]";
const VOICE_ONLY = new RegExp("^(?:" + VOICE_TOKEN + ")$", "i");
const VOICE_PREFIX = new RegExp("^(\\s*)(" + VOICE_TOKEN + ")(?=\\S|\\s+\\S)(.*)$", "i");
const REPEAT_ONLY = /^[\s(]*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)?\s*$/i;
const INLINE_REPEAT_ONLY = /^\(\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)$/i;
const BARE_VOICE_LABEL = /^(HOMENS|MULHERES|SERVAS|SENHORAS|VARÕES|VAROES)$/i;
const VOICE_WORD_ONLY = new RegExp("^" + VOICE_WORD + "$", "i");
const ANGLE_VOICE = new RegExp("<\\s*(" + VOICE_WORD + ")\\s*>?", "gi");
const COLUMN_GAP = /^(.*?\S) {3,}(\S.*?)\s*$/;
const COLUMN_GAP_KEEP = /^(.*?\S)( {3,})(\S.*?)$/;
const SPECIAL_SPACE_RE = /[\u00A0\u2000-\u200B\uFEFF\t]/g;
const SEGMENT_SPLIT_RE = /(\[[HMTSV]\]|\([^()\r\n]+\))/gi;
const EXTRA_TOKEN_RE = /\[[HMTSV]\]|\([^()\r\n]+\)/gi;

export function isVoiceMarkerSegment(segment) {
  return VOICE_ONLY.test(String(segment || "").trim());
}

export function isInstrumentalLine(line) {
  return /^INSTRUMENT(?:OS|AL|AIS)\s*[:.!]?$/i.test(String(line || "").trim());
}

export function isChorusLabel(line) {
  return /^CORO(?:\s*\(?\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)?)?$/i.test(String(line || "").trim());
}

export function isRepeatMarker(text) {
  return /^\(?\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)?$/i.test(String(text || "").trim());
}

export function isInlineRepeatSegment(segment) {
  return INLINE_REPEAT_ONLY.test(String(segment || "").trim());
}

export function isFinalBlockToken(text) {
  return /^FINAL\s*:?$/i.test(String(text || "").trim());
}

export function isBisBlockToken(text) {
  return /^BIS$/i.test(String(text || "").trim());
}

function canonicalVoice(token) {
  return String(token || "").replace(/\s+/g, "").toLocaleUpperCase("pt-BR");
}

export function normalizeSongLine(rawLine) {
  let line = String(rawLine || "").replace(ANGLE_VOICE, (_match, word) => "(" + word.toLocaleUpperCase("pt-BR") + ")");
  const bare = BARE_VOICE_LABEL.exec(line.trim());
  if (bare) line = "(" + bare[1].toLocaleUpperCase("pt-BR") + ")";
  const prefix = VOICE_PREFIX.exec(line);
  if (prefix) {
    const rest = prefix[3].trim();
    if (rest && !REPEAT_ONLY.test(rest)) {
      const body = rest.charAt(0).toLocaleUpperCase("pt-BR") + rest.slice(1);
      line = body + " " + canonicalVoice(prefix[2]);
    }
  }
  return line;
}

export function normalizeSongText(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n").map(normalizeSongLine);
  const result = [];
  for (const line of lines) {
    const previous = result.length ? result[result.length - 1].trim() : "";
    if (VOICE_ONLY.test(line.trim()) && VOICE_ONLY.test(previous) && canonicalVoice(previous) === canonicalVoice(line.trim())) continue;
    result.push(line);
  }
  return result.join("\n");
}

export function songColumnRows(lines) {
  const rows = lines.map((line) => {
    const match = COLUMN_GAP.exec(line);
    return match ? { left: match[1], right: match[2] } : { left: line, right: null };
  });
  const columnRows = rows.filter((row) => row.right !== null).length;
  return columnRows >= 2 ? rows : null;
}

export function splitSongLineSegments(line) {
  return String(line || "").split(SEGMENT_SPLIT_RE);
}

export function cleanStanzaLine(rawLine, preserveColumnGap) {
  const normalized = String(rawLine || "").replace(SPECIAL_SPACE_RE, " ").replace(/^ +| +$/g, "");
  if (!normalized) return "";
  if (preserveColumnGap) {
    const match = COLUMN_GAP_KEEP.exec(normalized);
    if (match) {
      return match[1].replace(/ {2,}/g, " ") + match[2] + match[3].replace(/ {2,}/g, " ");
    }
  }
  return normalized.replace(/ {2,}/g, " ");
}

export function cleanStanzaText(rawText, options) {
  const opts = options || {};
  const normalized = String(rawText ?? "").replace(/\r\n?/g, "\n");
  const trimmedLines = normalized
    .split("\n")
    .map((line) => line.replace(SPECIAL_SPACE_RE, " ").replace(/^ +| +$/g, ""));
  const preserveCols = opts.preserveTwoColumns !== false && Boolean(songColumnRows(trimmedLines));
  const cleanedLines = trimmedLines.map((line) => cleanStanzaLine(line, preserveCols));
  return cleanedLines.join("\n").replace(/^\n+|\n+$/g, "");
}

export function classifyExtra(rawText, forcedKind) {
  const trimmed = String(rawText || "").replace(SPECIAL_SPACE_RE, " ").trim().replace(/ {2,}/g, " ");
  if (!trimmed) return { text: "", kind: forcedKind || "text" };
  const upper = trimmed.toLocaleUpperCase("pt-BR");

  if (forcedKind === "block" || isChorusLabel(upper) || isInstrumentalLine(upper) || isBisBlockToken(upper) || isFinalBlockToken(upper)) {
    if (isChorusLabel(upper) || isInstrumentalLine(upper) || isBisBlockToken(upper) || isFinalBlockToken(upper)) {
      return { text: upper, kind: "block" };
    }
    if (forcedKind === "block") {
      return { text: upper, kind: "block" };
    }
  }

  if (isRepeatMarker(upper)) {
    const inner = upper.replace(/^\(\s*|\s*\)$/g, "").replace(/(\d+)\s+X\b/g, "$1X").replace(/\bX\s+(\d+)/g, "X$1").replace(/ {2,}/g, " ");
    return { text: "(" + inner + ")", kind: "repeat" };
  }

  if (VOICE_ONLY.test(upper)) {
    const token = /^\[/.test(upper) ? upper.replace(/\s+/g, "") : "(" + upper.replace(/^\(\s*|\s*\)$/g, "").replace(/ {2,}/g, " ") + ")";
    return { text: token, kind: "voice" };
  }

  if (forcedKind === "voice" && VOICE_WORD_ONLY.test(upper)) {
    return { text: "(" + upper + ")", kind: "voice" };
  }

  if (forcedKind === "repeat") {
    const inner = upper.replace(/^\(\s*|\s*\)$/g, "").replace(/ {2,}/g, " ");
    return { text: "(" + inner + ")", kind: "repeat" };
  }

  // Texto livre: entra automaticamente entre parênteses como laranja (#ffad55), sem duplicar parênteses.
  if (/^\([^()]+\)$/.test(trimmed)) {
    return { text: trimmed, kind: "text" };
  }
  const stripped = trimmed.replace(/^\(+|\)+$/g, "").trim();
  return { text: stripped ? "(" + stripped + ")" : "", kind: "text" };
}

function classifyExistingToken(token) {
  const trimmed = String(token || "").trim();
  const upper = trimmed.toLocaleUpperCase("pt-BR");
  if (isChorusLabel(upper) || isInstrumentalLine(upper) || isBisBlockToken(upper) || isFinalBlockToken(upper)) {
    return { text: trimmed, kind: "block" };
  }
  if (VOICE_ONLY.test(upper)) {
    return { text: trimmed, kind: "voice" };
  }
  if (isRepeatMarker(upper)) {
    return { text: trimmed, kind: "repeat" };
  }
  return { text: trimmed, kind: "text" };
}

function extractOwnLineTokens(trimmed) {
  if (!trimmed) return null;
  if (isChorusLabel(trimmed) || isInstrumentalLine(trimmed) || isBisBlockToken(trimmed) || isFinalBlockToken(trimmed)) {
    return [classifyExistingToken(trimmed)];
  }
  if (BARE_VOICE_LABEL.test(trimmed)) {
    return [{ text: "(" + trimmed.toLocaleUpperCase("pt-BR") + ")", kind: "voice" }];
  }

  let rest = trimmed;
  const tokens = [];
  const finalLead = /^(FINAL\s*:?)(?:\s+(.*))?$/i.exec(rest);
  if (finalLead) {
    tokens.push({ text: finalLead[1].trim(), kind: "block" });
    rest = (finalLead[2] || "").trim();
    if (!rest) return tokens;
  }

  const re = new RegExp("(" + EXTRA_TOKEN_RE.source + ")([,.;:!?]*)", "gi");
  let lastIndex = 0;
  let match;
  let foundParen = false;
  while ((match = re.exec(rest)) !== null) {
    if (rest.slice(lastIndex, match.index).trim() !== "") return null;
    foundParen = true;
    const tok = classifyExistingToken(match[1]);
    tok.trailingPunct = match[2] || "";
    tokens.push(tok);
    lastIndex = match.index + match[0].length;
  }
  if (rest.slice(lastIndex).trim() !== "") return null;
  return foundParen ? tokens : null;
}

function extractInlineFromLine(rawLine, forcedEndTokens) {
  let working = String(rawLine || "").replace(SPECIAL_SPACE_RE, " ").trim();
  const inlineExtras = [];

  const finalPrefix = /^(FINAL\s*:)(?:\s+(.*))$/i.exec(working);
  if (finalPrefix) {
    inlineExtras.push({ text: finalPrefix[1].trim(), kind: "block", position: "start", afterWord: "", trailingPunct: "" });
    working = finalPrefix[2].trim();
  }

  const matches = [];
  const re = new RegExp(EXTRA_TOKEN_RE.source, "gi");
  let m;
  while ((m = re.exec(working)) !== null) {
    matches.push({ start: m.index, end: m.index + m[0].length, raw: m[0] });
  }

  if (matches.length) {
    const pieces = [];
    let cursor = 0;
    const nonSpaceBefore = (idx) => working.slice(0, idx).replace(EXTRA_TOKEN_RE, "").trim();
    const nonSpaceAfter = (idx) => working.slice(idx).replace(EXTRA_TOKEN_RE, "").trim();

    for (let i = 0; i < matches.length; i += 1) {
      const cur = matches[i];
      const beforeChunk = working.slice(cursor, cur.start);
      pieces.push(beforeChunk);

      const textBefore = nonSpaceBefore(cur.start);
      const textAfter = nonSpaceAfter(cur.end);
      const classified = classifyExistingToken(cur.raw);

      if (!textBefore && textAfter) {
        inlineExtras.push({ text: classified.text, kind: classified.kind, position: "start", afterWord: "", trailingPunct: "" });
        cursor = cur.end;
      } else if (textBefore && (!textAfter || /^[,.;:!?]+$/.test(textAfter))) {
        let trailingPunct = "";
        if (i === matches.length - 1 && textAfter && /^[,.;:!?]+$/.test(textAfter)) {
          trailingPunct = working.slice(cur.end).trim();
          cursor = working.length;
        } else {
          cursor = cur.end;
        }
        inlineExtras.push({ text: classified.text, kind: classified.kind, position: "end", afterWord: "", trailingPunct });
      } else if (textBefore && textAfter) {
        const plainBefore = pieces.join("").replace(/ {2,}/g, " ").trimEnd();
        const wordMatch = /([^\s,.;:!?]+)[,.;:!?]*$/.exec(plainBefore);
        const afterWord = wordMatch ? wordMatch[1] : "";
        inlineExtras.push({ text: classified.text, kind: classified.kind, position: "mid", afterWord, trailingPunct: "" });
        cursor = cur.end;
      } else {
        inlineExtras.push({ text: classified.text, kind: classified.kind, position: "end", afterWord: "", trailingPunct: "" });
        cursor = cur.end;
      }
    }
    pieces.push(working.slice(cursor));
    working = pieces.join("").replace(/\s+([,.;:!?])/g, "$1").replace(/ {2,}/g, " ").trim();
  }

  if (forcedEndTokens && forcedEndTokens.length) {
    for (const tok of forcedEndTokens) {
      inlineExtras.push({ text: tok.text, kind: tok.kind, position: "end", afterWord: "", trailingPunct: "" });
    }
  }

  return { lyric: working, extras: inlineExtras };
}

function parseRightColumnTokens(rightRaw) {
  const right = String(rightRaw || "").replace(SPECIAL_SPACE_RE, " ").trim().replace(/ {2,}/g, " ");
  if (!right) return [];
  const own = extractOwnLineTokens(right);
  if (own) return own;
  return [classifyExistingToken(right)];
}

let nextExtraSeq = 1;
export function createExtraId() {
  nextExtraSeq += 1;
  return "ex-" + nextExtraSeq;
}

export function parseStanzaToModel(rawText) {
  const rawOriginal = String(rawText ?? "").replace(/\r\n?/g, "\n");
  const cleanedOuter = rawOriginal.replace(/^\n+|\n+$/g, "");
  const lines = cleanedOuter ? cleanedOuter.split("\n") : [""];
  const trimmedLines = lines.map((l) => l.replace(SPECIAL_SPACE_RE, " ").replace(/^ +| +$/g, ""));
  const twoColumns = Boolean(songColumnRows(trimmedLines));

  const entries = [];
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = trimmedLines[i];

    if (twoColumns) {
      const colMatch = COLUMN_GAP.exec(trimmed);
      if (colMatch) {
        const rightTokens = parseRightColumnTokens(colMatch[2]);
        const parsed = extractInlineFromLine(colMatch[1], rightTokens);
        entries.push({ type: "lyric", lyric: parsed.lyric, extras: parsed.extras });
        continue;
      }
    }

    const ownTokens = extractOwnLineTokens(trimmed);
    if (ownTokens) {
      let blankBefore = false;
      if (entries.length > 0 && entries[entries.length - 1].type === "lyric" && !entries[entries.length - 1].lyric.trim() && entries[entries.length - 1].extras.length === 0) {
        entries.pop();
        blankBefore = true;
      }
      entries.push({ type: "own", tokens: ownTokens, blankBefore });
      continue;
    }

    const parsed = extractInlineFromLine(rawLine, null);
    entries.push({ type: "lyric", lyric: parsed.lyric, extras: parsed.extras });
  }

  const lyricLines = [];
  const entryLyricIndex = new Array(entries.length).fill(-1);
  for (let i = 0; i < entries.length; i += 1) {
    if (entries[i].type === "lyric") {
      lyricLines.push(entries[i].lyric);
      entryLyricIndex[i] = lyricLines.length; // 1-based
    }
  }

  const extras = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.type === "lyric") {
      const lineNum = entryLyricIndex[i];
      for (const ex of entry.extras) {
        extras.push({
          id: createExtraId(),
          text: ex.text,
          kind: ex.kind,
          line: lineNum,
          position: ex.position,
          afterWord: ex.afterWord || "",
          trailingPunct: ex.trailingPunct || "",
          sameLine: false,
        });
      }
    } else {
      let nextLyric = -1;
      for (let j = i + 1; j < entries.length; j += 1) {
        if (entryLyricIndex[j] > 0) { nextLyric = entryLyricIndex[j]; break; }
      }
      let prevLyric = -1;
      for (let j = i - 1; j >= 0; j -= 1) {
        if (entryLyricIndex[j] > 0) { prevLyric = entryLyricIndex[j]; break; }
      }
      const lineNum = nextLyric > 0 ? nextLyric : (prevLyric > 0 ? prevLyric : 1);
      const position = nextLyric > 0 ? "before" : (prevLyric > 0 ? "after" : "before");
      entry.tokens.forEach((tok, idx) => {
        extras.push({
          id: createExtraId(),
          text: tok.text,
          kind: tok.kind,
          line: lineNum,
          position,
          afterWord: "",
          trailingPunct: tok.trailingPunct || "",
          sameLine: idx > 0,
          blankBefore: idx === 0 ? Boolean(entry.blankBefore) : false,
        });
      });
    }
  }

  const hasOnlyEmptyLyrics = lyricLines.every((l) => !l.trim());
  const lyrics = hasOnlyEmptyLyrics && extras.length > 0 ? "" : lyricLines.join("\n").replace(/^\n+|\n+$/g, "");

  return {
    lyrics,
    extras,
    twoColumns,
    rawOriginal,
    dirty: false,
    centered: false,
  };
}

function insertAfterWord(line, afterWord, token) {
  if (!afterWord) return line + " " + token;
  const escaped = afterWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("(^|\\s)(" + escaped + ")([,.;:!?]*)(?=$|\\s)", "i");
  const match = re.exec(line);
  if (!match) return line + " " + token;
  const insertAt = match.index + match[1].length + match[2].length;
  return line.slice(0, insertAt) + " " + token + line.slice(insertAt);
}

function emitOwnLineExtras(list, out) {
  for (const ex of list) {
    if (!ex.text) continue;
    const tokenText = ex.text + (ex.trailingPunct || "");
    if (ex.sameLine && out.length > 0) {
      out[out.length - 1] = out[out.length - 1] + " " + tokenText;
    } else {
      if (ex.blankBefore && out.length > 0 && out[out.length - 1] !== "") out.push("");
      out.push(tokenText);
    }
  }
}

export function serializeStanzaModel(model, options) {
  const opts = options || {};
  if (!opts.forceSerialize && !model.dirty && typeof model.rawOriginal === "string") {
    return model.rawOriginal;
  }

  const rawLyrics = String(model.lyrics ?? "").replace(/\r\n?/g, "\n");
  const activeExtras = (model.extras || []).filter((ex) => ex && String(ex.text || "").trim());
  const hasLyrics = rawLyrics.trim().length > 0;

  if (!hasLyrics) {
    if (!activeExtras.length) return "";
    const out = [];
    emitOwnLineExtras(activeExtras, out);
    return out.join("\n").replace(/^\n+|\n+$/g, "");
  }

  const lyricLines = rawLyrics.split("\n").map((l) => cleanStanzaLine(l, false));
  const lineCount = lyricLines.length;
  const byLine = new Map();
  for (let i = 1; i <= lineCount; i += 1) {
    byLine.set(i, { before: [], start: [], mid: [], end: [], after: [] });
  }

  for (const ex of activeExtras) {
    const lineNum = Math.min(Math.max(1, Number(ex.line) || 1), lineCount);
    const pos = ["before", "start", "mid", "end", "after"].includes(ex.position) ? ex.position : "end";
    byLine.get(lineNum)[pos].push(ex);
  }

  const leftBodies = [];
  for (let i = 1; i <= lineCount; i += 1) {
    const group = byLine.get(i);
    let body = lyricLines[i - 1];
    for (const ex of group.mid) {
      body = insertAfterWord(body, ex.afterWord, ex.text);
    }
    if (group.start.length) {
      const prefix = group.start.map((e) => e.text).join(" ");
      body = body ? prefix + " " + body : prefix;
    }
    leftBodies.push(body);
  }

  let maxLeftLen = 0;
  if (model.twoColumns) {
    for (let i = 1; i <= lineCount; i += 1) {
      const group = byLine.get(i);
      if (group.end.length && leftBodies[i - 1].length > maxLeftLen) {
        maxLeftLen = leftBodies[i - 1].length;
      }
    }
  }

  const out = [];
  for (let i = 1; i <= lineCount; i += 1) {
    const group = byLine.get(i);
    emitOwnLineExtras(group.before, out);

    let line = leftBodies[i - 1];
    if (group.end.length) {
      const endText = group.end.map((e) => e.text + (e.trailingPunct || "")).join(" ");
      if (!line) {
        line = endText;
      } else if (model.twoColumns) {
        const pad = Math.max(4, maxLeftLen - line.length + 4);
        line = line + " ".repeat(pad) + endText;
      } else {
        line = line + " " + endText;
      }
    }
    out.push(line);

    emitOwnLineExtras(group.after, out);
  }

  return out.join("\n").replace(/^\n+|\n+$/g, "");
}

export function remapExtrasForLyricsEdit(extras, oldLyrics, newLyrics) {
  if (!extras || !extras.length) return extras || [];
  const oldLines = String(oldLyrics || "").replace(/\r\n?/g, "\n").split("\n");
  const newLines = String(newLyrics || "").replace(/\r\n?/g, "\n").split("\n");
  if (oldLines.length === newLines.length) return extras;

  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) prefix += 1;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const delta = newLines.length - oldLines.length;
  const maxLine = Math.max(1, newLines.length);

  return extras.map((ex) => {
    const line = Number(ex.line) || 1;
    let nextLine = line;
    if (line <= prefix) {
      nextLine = line;
    } else if (line > oldLines.length - suffix) {
      nextLine = line + delta;
    } else {
      nextLine = Math.min(Math.max(1, line), maxLine);
    }
    nextLine = Math.min(Math.max(1, nextLine), maxLine);
    return nextLine === line ? ex : Object.assign({}, ex, { line: nextLine });
  });
}

export function centerStanzaModel(model) {
  const cleanedLyrics = String(model.lyrics ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => cleanStanzaLine(line, false))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");

  return Object.assign({}, model, {
    lyrics: cleanedLyrics,
    twoColumns: false,
    centered: true,
    dirty: true,
  });
}

let nextRowSeq = 1;
export function createSublineId() {
  nextRowSeq += 1;
  return "row-" + nextRowSeq;
}

export function modelToSublines(model) {
  const m = model || { lyrics: "", extras: [] };
  const rawLyrics = String(m.lyrics ?? "").replace(/\r\n?/g, "\n");
  const activeExtras = (m.extras || []).filter((ex) => ex && String(ex.text || "").trim());
  const hasLyrics = rawLyrics.trim().length > 0;
  const rows = [];

  if (!hasLyrics) {
    if (!activeExtras.length) {
      return [{ id: createSublineId(), type: "lyric", text: "", extras: [] }];
    }
    for (const ex of activeExtras) {
      if (ex.sameLine && rows.length > 0 && rows[rows.length - 1].type === "block") {
        rows[rows.length - 1].text = rows[rows.length - 1].text + " " + ex.text + (ex.trailingPunct || "");
      } else {
        rows.push({
          id: createSublineId(),
          type: "block",
          text: ex.text + (ex.trailingPunct || ""),
          kind: ex.kind || "block",
          blankBefore: Boolean(ex.blankBefore),
        });
      }
    }
    return rows;
  }

  const lyricLines = rawLyrics.split("\n");
  const lineCount = lyricLines.length;
  const byLine = new Map();
  for (let i = 1; i <= lineCount; i += 1) {
    byLine.set(i, { before: [], inline: [], after: [] });
  }

  for (const ex of activeExtras) {
    const lineNum = Math.min(Math.max(1, Number(ex.line) || 1), lineCount);
    const pos = ["before", "start", "mid", "end", "after"].includes(ex.position) ? ex.position : "end";
    if (pos === "before") byLine.get(lineNum).before.push(ex);
    else if (pos === "after") byLine.get(lineNum).after.push(ex);
    else byLine.get(lineNum).inline.push(ex);
  }

  const pushBlocks = (list) => {
    for (const ex of list) {
      if (ex.sameLine && rows.length > 0 && rows[rows.length - 1].type === "block") {
        rows[rows.length - 1].text = rows[rows.length - 1].text + " " + ex.text + (ex.trailingPunct || "");
      } else {
        rows.push({
          id: createSublineId(),
          type: "block",
          text: ex.text + (ex.trailingPunct || ""),
          kind: ex.kind || "block",
          blankBefore: Boolean(ex.blankBefore),
        });
      }
    }
  };

  for (let i = 1; i <= lineCount; i += 1) {
    const group = byLine.get(i);
    pushBlocks(group.before);
    rows.push({
      id: createSublineId(),
      type: "lyric",
      text: lyricLines[i - 1],
      extras: group.inline.map((ex) => ({
        id: ex.id || createExtraId(),
        text: ex.text,
        kind: ex.kind || "text",
        position: ["start", "mid", "end"].includes(ex.position) ? ex.position : "end",
        afterWord: ex.afterWord || "",
        trailingPunct: ex.trailingPunct || "",
      })),
    });
    pushBlocks(group.after);
  }

  return rows;
}

export function sublinesToModel(rows, baseModel) {
  const base = baseModel || {};
  const rawList = Array.isArray(rows) ? rows.filter(Boolean) : [];

  const isEmptyLyricRow = (row) =>
    row.type === "lyric" &&
    !String(row.text || "").trim() &&
    !(row.extras || []).some((ex) => ex && String(ex.text || "").trim());

  let start = 0;
  let end = rawList.length;
  while (start < end && isEmptyLyricRow(rawList[start])) start += 1;
  while (end > start && isEmptyLyricRow(rawList[end - 1])) end -= 1;
  const list = rawList.slice(start, end);

  const lyricLines = [];
  const rowLyricIndex = new Array(list.length).fill(-1);

  for (let i = 0; i < list.length; i += 1) {
    const row = list[i];
    if (row.type === "lyric") {
      lyricLines.push(cleanStanzaLine(row.text || "", false));
      rowLyricIndex[i] = lyricLines.length;
    }
  }

  const extras = [];
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i];
    if (row.type === "lyric") {
      const lineNum = rowLyricIndex[i];
      for (const ex of row.extras || []) {
        const raw = String(ex.text || "").trim();
        if (!raw) continue;
        const classified = classifyExtra(raw, ex.kind);
        if (!classified.text) continue;
        extras.push({
          id: ex.id || createExtraId(),
          text: classified.text,
          kind: classified.kind,
          line: lineNum,
          position: ["start", "mid", "end"].includes(ex.position) ? ex.position : "end",
          afterWord: ex.position === "mid" ? String(ex.afterWord || "").trim() : "",
          trailingPunct: ex.trailingPunct || "",
          sameLine: false,
          blankBefore: false,
        });
      }
    } else if (row.type === "block") {
      const raw = String(row.text || "").trim();
      if (!raw) continue;
      let nextLyric = -1;
      for (let j = i + 1; j < list.length; j += 1) {
        if (rowLyricIndex[j] > 0) { nextLyric = rowLyricIndex[j]; break; }
      }
      let prevLyric = -1;
      for (let j = i - 1; j >= 0; j -= 1) {
        if (rowLyricIndex[j] > 0) { prevLyric = rowLyricIndex[j]; break; }
      }
      const lineNum = nextLyric > 0 ? nextLyric : (prevLyric > 0 ? prevLyric : 1);
      const position = nextLyric > 0 ? "before" : (prevLyric > 0 ? "after" : "before");
      const ownTokens = extractOwnLineTokens(raw);
      if (ownTokens && ownTokens.length) {
        ownTokens.forEach((tok, idx) => {
          extras.push({
            id: createExtraId(),
            text: tok.text,
            kind: tok.kind,
            line: lineNum,
            position,
            afterWord: "",
            trailingPunct: tok.trailingPunct || "",
            sameLine: idx > 0,
            blankBefore: idx === 0 ? Boolean(row.blankBefore) : false,
          });
        });
      } else {
        const classified = classifyExtra(raw, row.kind);
        if (!classified.text) continue;
        extras.push({
          id: createExtraId(),
          text: classified.text,
          kind: classified.kind,
          line: lineNum,
          position,
          afterWord: "",
          trailingPunct: "",
          sameLine: false,
          blankBefore: Boolean(row.blankBefore),
        });
      }
    }
  }

  const hasOnlyEmptyLyrics = lyricLines.every((l) => !l.trim());
  const lyrics = hasOnlyEmptyLyrics && extras.length > 0 ? "" : lyricLines.join("\n");

  return {
    lyrics,
    extras,
    twoColumns: Boolean(base.twoColumns),
    rawOriginal: base.rawOriginal ?? "",
    dirty: base.dirty !== undefined ? Boolean(base.dirty) : true,
    centered: Boolean(base.centered),
  };
}
