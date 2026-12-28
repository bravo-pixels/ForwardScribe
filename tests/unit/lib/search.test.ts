import { describe, it, expect } from 'vitest';
import en from '~/lib/i18n/locales/en.json';
import { generateDemoData } from '~/lib/demo-data';
import { searchPages, searchPlan, splitQuery, type SearchResult } from '~/lib/search';
import { SEARCH_RULES, type FieldRules } from '~/lib/search-fields';
import type { Membership, Plan } from '~/types';

// The real English labels. An unknown key throws, because the types can't check them.
const t = (key: string) => {
  const value = key.split('.').reduce<any>((node, part) => node?.[part], en);
  if (typeof value !== 'string') throw new Error(`No text for ${key}`);
  return value;
};

const demo = () => generateDemoData();
const search = (query: string, plan: Plan = demo()) => searchPlan(query, { plan, t });
const flat = (query: string, plan?: Plan): SearchResult[] => search(query, plan).flatMap((section) => section.results);
const titles = (query: string, plan?: Plan) => flat(query, plan).map((result) => result.title);
const snippetText = ({ snippet }: SearchResult) => (snippet ? snippet.before + snippet.match + snippet.after : undefined);

describe('what search covers', () => {
  it('has a label in en.json for every field', () => {
    const keys: string[] = [];
    const walk = (node: any) => {
      if (typeof node === 'string') return;
      for (const [key, value] of Object.entries(node ?? {})) {
        if (['label', 'group', 'name'].includes(key) && typeof value === 'string') keys.push(value);
        else if (key === 'fields' || key === 'each') {
          for (const rule of Object.values(value as object)) {
            if (typeof rule === 'string') keys.push(rule);
            else walk(rule);
          }
        } else if (typeof value === 'object') walk(value);
      }
    };
    walk(SEARCH_RULES);
    expect(keys.length).toBeGreaterThan(200);
    for (const key of keys) expect(() => t(key)).not.toThrow();
  });

  // Field names that aren't on any page, or that are only choices, dates and settings.
  const NOT_TEXT = new Set([
    'id', 'sensitivity', 'inputMode', 'locationType', 'existingContactId', 'contactId', 'color', 'dateCreated', 'dateModified',
    'mimeType', 'data', 'status', 'disposition', 'provider:securitySystems', 'type:estateContacts',
  ]);

  it('finds every piece of text in the demo binder, in the right entry', () => {
    const plan = demo();
    let checked = 0;
    const checkItem = (item: Record<string, any>, list: string, entryId: string) => {
      for (const [key, value] of Object.entries(item)) {
        if (NOT_TEXT.has(key) || NOT_TEXT.has(`${key}:${list}`) || key.endsWith('Sensitivity')) continue;
        if (Array.isArray(value)) {
          const isUnused = key === 'beneficiaries' && item.inputMode === 'simple';
          if (!isUnused) value.forEach((child) => checkItem(child, key, entryId));
        } else if (typeof value === 'string' && value.trim().length > 1) {
          if (key === 'simpleDistribution' && item.inputMode !== 'simple') continue;
          expect(flat(value, plan).map((result) => result.entryId), `${list}.${key}: ${value}`).toContain(entryId);
          checked++;
        }
      }
    };

    for (const [planKey, page] of Object.entries(SEARCH_RULES)) {
      if (!page) continue;
      const data = plan[planKey as keyof Plan] as any;
      if (Array.isArray(data)) {
        data.forEach((item) => checkItem(item, planKey, item.id));
        continue;
      }
      for (const [key, value] of Object.entries(data)) {
        if (Array.isArray(value)) value.forEach((item) => checkItem(item, key, item.id));
        else if (key !== 'sensitivity' && !key.endsWith('Sensitivity')) checkItem({ [key]: value }, planKey, `${planKey}.${key}`);
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('needs a decision for every field, or the type check fails', () => {
    // @ts-expect-error memberNumber and the rest are missing
    const incomplete: FieldRules<Membership> = { name: 'accounts.fields.name' };
    expect(incomplete).toBeDefined();
  });

  it('leaves out attachment contents, the audit log and drafts no page shows', () => {
    const plan = demo();
    plan.documents[0].attachments = [{ filename: 'deed scan.pdf', mimeType: 'application/pdf', size: 3, data: 'QUJDZZTOPDATA' }];
    plan.auditLogs = [{ id: 'a', action: 'x', details: 'zzauditentry', timestamp: '2026-01-01' }];
    plan.notificationPlan.privateMessageDraft = 'zzdraft';
    expect(titles('deed scan', plan)).toEqual([plan.documents[0].title]);
    expect(flat('QUJDZZTOPDATA', plan)).toEqual([]);
    expect(flat('zzauditentry', plan)).toEqual([]);
    expect(flat('zzdraft', plan)).toEqual([]);
  });

  it('works on a binder with missing lists and fields', () => {
    const plan = { contacts: [{ id: 'c', name: 'Ann' }], physicalSecurity: { safes: [] } } as unknown as Plan;
    expect(titles('ann', plan)).toEqual(['Ann']);
  });
});

describe('how search matches', () => {
  const withContact = (contact: Partial<Plan['contacts'][number]>) => {
    const plan = demo();
    plan.contacts = [{ id: 'zz', name: '', relationship: '', phone: '', email: '', notes: '', notifyBeforeSocial: false, order: 0, ...contact }];
    return plan;
  };
  const finds = (query: string, plan: Plan) => flat(query, plan).some((result) => result.entryId === 'zz');

  it('ignores capitals, accents, quote styles and word order', () => {
    const plan = withContact({ name: 'Zoë Núñez', notes: 'Ask about Dad’s boat' });
    for (const query of ['zoe', 'NUNEZ zoë', 'nun\u0303ez', "dad's boat", 'boat zoe']) expect(finds(query, plan), query).toBe(true);
    expect(finds('zoe car', plan)).toBe(false);
  });

  it('finds a phone number however it is written', () => {
    for (const phone of ['555-867-5309', '(555) 867-5309', '555.867.5309', '5558675309']) {
      const plan = withContact({ name: 'Jenny', phone });
      for (const query of ['5558675309', '867-5309', '(555) 867-5309', '8675309']) expect(finds(query, plan), `${query} in ${phone}`).toBe(true);
    }
  });

  it('needs two characters, and treats symbols as plain text', () => {
    expect(splitQuery(' a ')).toEqual([]);
    expect(flat('   ')).toEqual([]);
    expect(flat('.*')).toEqual([]);
    expect(finds('a+b (c', withContact({ name: 'x', notes: 'a+b (c' }))).toBe(true);
  });

  it('puts names first, then text, then field names', () => {
    const plan = demo();
    plan.contacts = [];
    plan.notes = ['Plain', 'Boat', 'Other'].map((title, i) => ({
      id: `n${i}`, title, content: i === 0 ? 'the boatzz key' : '', category: i === 2 ? 'boatzz' : '', dateCreated: '', dateModified: '', isPinned: false, color: '',
    }));
    plan.notes[1].title = 'Boatzz';
    expect(titles('boatzz', plan)).toEqual(['Boatzz', 'Plain', 'Other']);
  });

  it('finds an entry by the name of a field that is filled in', () => {
    const plan = demo();
    plan.access.networkInfrastructure = [{ id: 'net', wifiNetworkName: 'Maple', notes: '' }];
    const [result] = flat('wifi network', plan).filter(({ entryId }) => entryId === 'net');
    expect(result).toMatchObject({ title: 'Maple' });
  });

  it('names the linked person for a beneficiary', () => {
    const plan = demo();
    const asset = plan.willTestaments.assets[0];
    plan.contacts[0].name = 'Quillon Zz';
    Object.assign(asset, { inputMode: 'structured', beneficiaries: [{ id: 'b', contactId: plan.contacts[0].id, notes: '' }] });
    expect(flat('quillon', plan).map(({ entryId }) => entryId)).toEqual(expect.arrayContaining([plan.contacts[0].id, asset.id]));
  });

  it('finds pages by name', () => {
    const pages = [{ label: 'Will & Testaments' }, { label: 'Export' }];
    expect(searchPages('exp', pages)).toEqual([pages[1]]);
    expect(searchPages('e', pages)).toEqual([]);
  });
});

describe('what a result shows', () => {
  it('says which field matched, and marks the match in the original text', () => {
    const plan = demo();
    plan.accounts.phoneInternet[0].beforeCancelling = 'Keep until the Bänk stops texting codes';
    const result = flat('bank stops', plan).find(({ entryId }) => entryId === plan.accounts.phoneInternet[0].id)!;
    expect(result.field).toBe('Before Cancelling');
    expect(result.snippet).toEqual({ before: 'Keep until the ', match: 'Bänk', after: ' stops texting codes' });
  });

  it('cuts long text around the match', () => {
    const plan = demo();
    plan.notes[0].content = `${'before '.repeat(40)}needlezz ${'after '.repeat(40)}`;
    const text = snippetText(flat('needlezz', plan)[0])!;
    expect(text).toMatch(/^….*needlezz.*…$/);
    expect(text.length).toBeLessThan(100);
  });

  it('never shows text from a High Sensitivity entry, but still finds it', () => {
    const plan = demo();
    Object.assign(plan.notes[0], { title: 'Letter', content: 'hiddenzz text', sensitivity: 'high' });
    const [result] = flat('hiddenzz', plan);
    expect(result).toEqual({ entryId: plan.notes[0].id, title: 'Letter', group: 'Notes', isHigh: true, field: 'Content' });
  });

  it('never shows answers, codes and other secrets, even in a normal entry', () => {
    const plan = demo();
    plan.securityRecovery.securityQuestions = [{ id: 'q', question: 'First pet?', answer: 'secretzz', notes: '', sensitivity: 'normal' }];
    plan.securityRecovery.backupCodes = 'secretzz';
    plan.securityRecovery.backupCodesSensitivity = 'normal';
    plan.physicalSecurity.securitySystems = [{ id: 's', systemType: 'Alarm', code: 'secretzz', resetInstructions: '', notes: '' }];
    plan.physicalSecurity.safes = [{ id: 'f', location: 'Office', combinationAccessMethod: 'secretzz', contents: '', notes: '' }];
    plan.financial.cryptocurrency = [{ id: 'c', currencyType: 'BTC', accessInstructions: 'secretzz', notes: '' }];
    plan.financial.residualIncome = [{ id: 'r', sourceName: 'Book', accessDetails: 'secretzz', notes: '' }];

    const results = flat('secretzz', plan);
    expect(results.map(({ entryId }) => entryId).sort()).toEqual(['c', 'f', 'q', 'r', 's', 'securityRecovery.backupCodes']);
    expect(JSON.stringify(results)).not.toContain('secretzz');
  });
});
