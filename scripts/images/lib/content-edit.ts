/**
 * Sets or removes the `imageId` of one entry in content/<lang>/tasks.json or culture.json by
 * editing the text of the file: one line is inserted, changed or removed and every other byte is
 * left exactly as it was. Other agents may be rewording these files at the same moment, so we
 * never parse-and-reserialise them, and we re-read the file immediately before each write.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_DIR } from './config';

interface Prop {
  key: string;
  keyStart: number;
  valueStart: number;
  valueEnd: number;
  /** Index of the comma after the value, if there is one. */
  comma?: number;
}

interface Entry {
  start: number;
  end: number;
  props: Prop[];
}

/** Scan a JSON array of objects, recording where each object's own properties are. */
function scanEntries(text: string): Entry[] {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i]!)) i++;
  };
  const fail = (what: string): never => {
    throw new Error(`not the JSON we expected at offset ${i}: ${what}`);
  };
  const str = () => {
    if (text[i] !== '"') fail('a string should start here');
    i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) fail('unterminated string');
    i++;
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === '"') return str();
    if (c === '{') {
      i++;
      ws();
      if (text[i] === '}') return void i++;
      for (;;) {
        ws();
        str();
        ws();
        if (text[i] !== ':') fail('missing colon');
        i++;
        value();
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === '}') return void i++;
        else fail('missing comma or closing brace');
      }
    }
    if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') return void i++;
      for (;;) {
        value();
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === ']') return void i++;
        else fail('missing comma or closing bracket');
      }
    }
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
    if (!m) fail('unexpected token');
    i += m![0].length;
  };

  const entries: Entry[] = [];
  ws();
  if (text[i] !== '[') fail('the file should be an array');
  i++;
  ws();
  if (text[i] === ']') return entries;
  for (;;) {
    ws();
    if (text[i] !== '{') {
      value(); // not an object: skip it
    } else {
      const entry: Entry = { start: i, end: i, props: [] };
      i++;
      ws();
      if (text[i] === '}') i++;
      else {
        for (;;) {
          ws();
          const keyStart = i;
          str();
          const key = JSON.parse(text.slice(keyStart, i)) as string;
          ws();
          if (text[i] !== ':') fail('missing colon');
          i++;
          ws();
          const valueStart = i;
          value();
          const prop: Prop = { key, keyStart, valueStart, valueEnd: i };
          entry.props.push(prop);
          ws();
          if (text[i] === ',') {
            prop.comma = i;
            i++;
          } else if (text[i] === '}') {
            i++;
            break;
          } else fail('missing comma or closing brace');
        }
      }
      entry.end = i;
      entries.push(entry);
    }
    ws();
    if (text[i] === ',') i++;
    else if (text[i] === ']') break;
    else fail('missing comma or closing bracket');
  }
  return entries;
}

const stringValue = (text: string, p: Prop | undefined): string | undefined => {
  if (!p || text[p.valueStart] !== '"') return undefined;
  return JSON.parse(text.slice(p.valueStart, p.valueEnd)) as string;
};

/** The imageId currently set on each entry of a tasks/culture file. */
export function readImageIds(text: string): Map<string, string | undefined> {
  const out = new Map<string, string | undefined>();
  for (const e of scanEntries(text)) {
    const id = stringValue(text, e.props.find((p) => p.key === 'id'));
    if (id) out.set(id, stringValue(text, e.props.find((p) => p.key === 'imageId')));
  }
  return out;
}

/**
 * Returns `text` with the entry's imageId set to `imageId` (or removed when null).
 * Returns the very same string when nothing needs to change.
 */
export function setImageId(text: string, entryId: string, imageId: string | null): string {
  const entry = scanEntries(text).find((e) => stringValue(text, e.props.find((p) => p.key === 'id')) === entryId);
  if (!entry) throw new Error(`no entry with id "${entryId}"`);
  const idProp = entry.props.find((p) => p.key === 'id')!;
  const index = entry.props.findIndex((p) => p.key === 'imageId');
  const existing = index >= 0 ? entry.props[index] : undefined;
  const lineStart = (pos: number) => text.lastIndexOf('\n', pos - 1) + 1;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';

  if (imageId !== null) {
    const json = JSON.stringify(imageId);
    if (existing) {
      if (text.slice(existing.valueStart, existing.valueEnd) === json) return text;
      return text.slice(0, existing.valueStart) + json + text.slice(existing.valueEnd);
    }
    const lead = text.slice(lineStart(idProp.keyStart), idProp.keyStart);
    const indent = /^\s*$/.test(lead) ? lead : '';
    if (idProp.comma !== undefined) {
      const at = idProp.comma + 1;
      return `${text.slice(0, at)}${eol}${indent}"imageId": ${json},${text.slice(at)}`;
    }
    return `${text.slice(0, idProp.valueEnd)},${eol}${indent}"imageId": ${json}${text.slice(idProp.valueEnd)}`;
  }

  if (!existing) return text;
  if (existing.comma !== undefined) {
    // Remove the whole line when the property sits on a line of its own.
    const ls = lineStart(existing.keyStart);
    const ownLine = /^\s*$/.test(text.slice(ls, existing.keyStart));
    let end = existing.comma + 1;
    if (ownLine) {
      const nl = text.indexOf('\n', end);
      if (nl >= 0 && /^[ \t\r]*$/.test(text.slice(end, nl))) return text.slice(0, ls) + text.slice(nl + 1);
    }
    while (text[end] === ' ') end++;
    return text.slice(0, existing.keyStart) + text.slice(end);
  }
  // Last property of the object: take the comma of the property before it as well.
  const prev = entry.props[index - 1];
  const from = prev?.comma ?? existing.keyStart;
  return text.slice(0, from) + text.slice(existing.valueEnd);
}

export type ContentKind = 'tasks' | 'culture';

export function kindOf(entryId: string): ContentKind {
  if (entryId.startsWith('task:')) return 'tasks';
  if (entryId.startsWith('cult:')) return 'culture';
  throw new Error(`"${entryId}" is neither a task nor a culture note`);
}

export const contentFile = (lang: string, kind: ContentKind) => join(CONTENT_DIR, lang, `${kind}.json`);

export interface ContentEntry {
  id: string;
  kind: ContentKind;
  title: string;
  country: string;
  place: string;
  imageId?: string;
  sources: string[];
}

/** The tasks and culture notes of a language, reduced to what image curation needs. */
export function readEntries(lang: string): ContentEntry[] {
  const out: ContentEntry[] = [];
  for (const kind of ['culture', 'tasks'] as const) {
    const items = JSON.parse(readFileSync(contentFile(lang, kind), 'utf8')) as any[];
    for (const it of items) {
      const where = kind === 'tasks' ? it.setting : it.region;
      out.push({
        id: it.id,
        kind,
        title: it.title,
        country: where?.country ?? '',
        place: where?.place ?? '',
        ...(it.imageId ? { imageId: it.imageId } : {}),
        sources: Array.isArray(it.sources) ? it.sources : [],
      });
    }
  }
  return out;
}

/**
 * Set (or with null, remove) the imageId of one entry on disk. The file is read, edited and
 * written back in one go. Returns true if the file changed.
 */
export function writeImageId(lang: string, entryId: string, imageId: string | null): boolean {
  const file = contentFile(lang, kindOf(entryId));
  const before = readFileSync(file, 'utf8');
  const after = setImageId(before, entryId, imageId);
  if (after === before) return false;
  JSON.parse(after); // never write something that is not JSON
  writeFileSync(`${file}.imgtmp`, after);
  renameSync(`${file}.imgtmp`, file);
  return true;
}
