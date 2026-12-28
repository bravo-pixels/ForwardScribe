import { SEARCH_RULES, type FieldRule, type FieldRules, type ListRule, type SearchContext, type TextRule } from './search-fields';

export const MIN_QUERY_LENGTH = 2;
const SNIPPET_LENGTH = 90;

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

export interface SearchResult {
  // Matches data-entry-id on the entry's page.
  entryId: string;
  title: string;
  group: string;
  isHigh: boolean;
  // The field that matched, unless the title says it all.
  field?: string;
  // Missing when the text has to stay hidden.
  snippet?: Snippet;
}

export interface SearchSection {
  path: string;
  name: string;
  results: SearchResult[];
}

// How well an entry matches. Lower is better.
const TITLE = 0;
const TEXT = 1;
// Only the name of a filled-in field or of the group: "wifi" finds a network called Maple.
const LABEL = 2;

interface Field {
  label: string;
  text: string;
  secret: boolean;
}

// One character at a time, so a position in the folded text can be traced back to the original.
const foldChar = (char: string) =>
  char.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');

const fold = (text: string) => foldChar(text);

// "(555) 555-0101" and "555.555.0101" both become "5555550101".
const joinDigits = (text: string) => text.replace(/(\d)[\s().\-/]+(?=\d)/g, '$1');

function isWordIn(word: string, text: string): boolean {
  const folded = fold(text);
  if (folded.includes(word)) return true;
  if (!/^[\d()+.\-/]+$/.test(word)) return false;
  const digits = word.replace(/\D/g, '');
  return digits.length >= 3 && joinDigits(folded).includes(digits);
}

export const splitQuery = (query: string): string[] =>
  query.trim().length < MIN_QUERY_LENGTH ? [] : fold(query).split(/\s+/).filter(Boolean);

function makeSnippet(text: string, words: string[]): Snippet {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  let folded = '';
  const origin: number[] = [];
  chars.forEach((char, i) => {
    const part = foldChar(char);
    folded += part;
    for (let n = 0; n < part.length; n++) origin.push(i);
  });

  const word = words.find((w) => folded.includes(w));
  const at = word ? folded.indexOf(word) : 0;
  const start = word ? origin[at] : 0;
  const end = word ? origin[at + word.length - 1] + 1 : 0;

  const from = chars.length <= SNIPPET_LENGTH ? 0 : Math.max(0, start - 30);
  const to = Math.min(chars.length, Math.max(end, from + SNIPPET_LENGTH));
  return {
    before: (from > 0 ? '…' : '') + chars.slice(from, start).join(''),
    match: chars.slice(start, end).join(''),
    after: chars.slice(end, to).join('') + (to < chars.length ? '…' : ''),
  };
}

function readFields(item: Record<string, unknown>, rules: FieldRules<any>, context: SearchContext): Field[] {
  const fields: Field[] = [];
  for (const [key, found] of Object.entries(rules)) {
    const rule = found as FieldRule<any, any>;
    const value = item[key];
    if (rule === null || value === undefined || value === null || value === '') continue;
    const { label, secret = false, text, when, each } = typeof rule === 'string' ? { label: rule } as Exclude<typeof rule, string> : rule;
    if (when && !when(item)) continue;

    const add = (value: string) => {
      if (value) fields.push({ label: context.t(label), text: value, secret });
    };
    if (each) {
      for (const child of value as Record<string, unknown>[]) {
        add(readFields(child, each, context).map((field) => field.text).join(', '));
      }
    } else {
      add(text ? text(value, context) : String(value));
    }
  }
  return fields;
}

interface Entry {
  entryId: string;
  title: string;
  group: string;
  isHigh: boolean;
  fields: Field[];
}

function matchEntry({ entryId, title, group, isHigh, fields }: Entry, words: string[], notesLabels: Set<string>) {
  const result: SearchResult = { entryId, title, group, isHigh };
  if (words.every((word) => isWordIn(word, title))) return { rank: TITLE, result };

  let rank = TEXT;
  for (const word of words) {
    if (isWordIn(word, title) || fields.some((field) => isWordIn(word, field.text))) continue;
    // Nearly everything has notes, so that word says nothing about an entry.
    const isLabel = [group, ...fields.map((field) => field.label).filter((label) => !notesLabels.has(label))].some((label) => isWordIn(word, label));
    if (!isLabel) return null;
    rank = LABEL;
  }

  // Shows the field that explains the match best: the one with the most words in its text, then
  // in its name. The title is already on screen, so it's left out.
  const score = (field: Field) =>
    words.filter((word) => isWordIn(word, field.text)).length * 100 + words.filter((word) => isWordIn(word, field.label)).length;
  const best = fields
    .filter((field) => field.text !== title)
    .reduce<Field | null>((top, field) => (score(field) > (top ? score(top) : 0) ? field : top), null);
  if (best) {
    result.field = best.label.replace(/:$/, '');
    if (!isHigh && !best.secret) result.snippet = makeSnippet(best.text, words);
  }
  return { rank, result };
}

// Finds the entries that contain every word, in any order. Scans the open binder each time:
// it's already in memory, and an index would be one more copy of it.
export function searchPlan(query: string, context: SearchContext): SearchSection[] {
  const words = splitQuery(query);
  if (words.length === 0) return [];

  const { plan, t } = context;
  const notesLabels = new Set(['contacts.notes', 'financial.fields.notes', 'willTestaments.notes', 'willTestaments.additionalNotes'].map((key) => t(key)));
  const sections: (SearchSection & { rank: number })[] = [];

  for (const [planKey, page] of Object.entries(SEARCH_RULES)) {
    if (!page) continue;
    const found: { rank: number; result: SearchResult }[] = [];
    const check = (entry: Entry) => {
      const match = matchEntry(entry, words, notesLabels);
      if (match) found.push(match);
    };
    const checkList = (items: any[] | undefined, rule: ListRule<any>) => {
      for (const item of items ?? []) {
        const group = t(rule.group);
        check({
          entryId: item.id,
          title: rule.title(item, context)?.trim() || group,
          group,
          isHigh: item.sensitivity === 'high',
          fields: readFields(item, rule.fields, context),
        });
      }
    };

    const data = plan[planKey as keyof typeof plan] as any;
    if ('fields' in page.content) {
      checkList(data, page.content as ListRule<any>);
    } else {
      for (const [key, rule] of Object.entries(page.content) as [string, ListRule<any> | TextRule][]) {
        const value = data?.[key];
        if ('fields' in rule) {
          checkList(value, rule);
        } else if (value) {
          check({
            entryId: `${planKey}.${key}`,
            title: t(rule.label),
            group: t(rule.group),
            isHigh: data[`${key}Sensitivity`] === 'high',
            fields: [{ label: t(rule.label), text: value, secret: rule.secret ?? false }],
          });
        }
      }
    }

    if (found.length > 0) {
      // Sorting is stable, so entries that match equally well stay in the order of their page.
      found.sort((a, b) => a.rank - b.rank);
      sections.push({ path: page.path, name: t(page.name), results: found.map(({ result }) => result), rank: found[0].rank });
    }
  }

  return sections.sort((a, b) => a.rank - b.rank).map(({ rank: _, ...section }) => section);
}

// Pages whose name has every word in it.
export function searchPages<T extends { label: string }>(query: string, pages: T[]): T[] {
  const words = splitQuery(query);
  return words.length === 0 ? [] : pages.filter((page) => words.every((word) => isWordIn(word, page.label)));
}
