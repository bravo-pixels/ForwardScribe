import { describe, it, expect } from 'vitest';
import { migrateLegacyDocumentAttachment, withDefaultSensitivity, ensurePlanStructure, createEmptyPlan } from '~/lib/session-context';
import { generateDemoData } from '~/lib/demo-data';
import type { Document, Plan, SensitivityLevel } from '~/types';

function makeDoc(overrides: Partial<Document> = {}): Document {
  return {
    id: 'doc-1',
    title: 'Untitled',
    locationType: 'physical',
    location: '',
    details: '',
    notes: '',
    sensitivity: 'normal',
    ...overrides,
  };
}

describe('migrateLegacyDocumentAttachment', () => {
  it('lifts a legacy singular `attachment` field into the `attachments` array and drops the old key', () => {
    const legacy = { filename: 'deed.pdf', mimeType: 'application/pdf', size: 100, data: 'AAAA' };
    const doc = { ...makeDoc(), attachment: legacy } as unknown as Document;

    const migrated = migrateLegacyDocumentAttachment(doc);

    expect(migrated.attachments).toEqual([legacy]);
    expect((migrated as unknown as { attachment?: unknown }).attachment).toBeUndefined();
  });

  it('prepends the legacy attachment ahead of any already-migrated attachments rather than dropping either', () => {
    const legacy = { filename: 'old.pdf', mimeType: 'application/pdf', size: 100, data: 'AAAA' };
    const current = { filename: 'new.pdf', mimeType: 'application/pdf', size: 200, data: 'BBBB' };
    const doc = { ...makeDoc({ attachments: [current] }), attachment: legacy } as unknown as Document;

    const migrated = migrateLegacyDocumentAttachment(doc);

    expect(migrated.attachments).toEqual([current, legacy]);
  });

  it('leaves a document with no legacy attachment field unchanged', () => {
    const doc = makeDoc({ attachments: [{ filename: 'a.pdf', mimeType: 'application/pdf', size: 1, data: '' }] });

    expect(migrateLegacyDocumentAttachment(doc)).toBe(doc);
  });

  it('leaves a document with neither legacy nor current attachments unchanged', () => {
    const doc = makeDoc();
    expect(migrateLegacyDocumentAttachment(doc)).toBe(doc);
  });
});

describe('withDefaultSensitivity', () => {
  it('backfills a missing sensitivity as normal (included)', () => {
    const item: { id: string; sensitivity?: SensitivityLevel } = { id: '1' };
    expect(withDefaultSensitivity(item).sensitivity).toBe('normal');
  });

  it('does not clobber an existing high sensitivity', () => {
    const item: { id: string; sensitivity?: SensitivityLevel } = { id: '1', sensitivity: 'high' };
    expect(withDefaultSensitivity(item).sensitivity).toBe('high');
  });

  it('does not clobber an existing normal sensitivity', () => {
    const item: { id: string; sensitivity?: SensitivityLevel } = { id: '1', sensitivity: 'normal' };
    expect(withDefaultSensitivity(item).sensitivity).toBe('normal');
  });
});

// Builds a Plan where every array-item type touched by Sub-phase A has exactly one
// entry, with `sensitivity` either omitted entirely (simulating a pre-existing vault
// saved before this field existed) or explicitly set — used to verify
// ensurePlanStructure's per-item backfill without needing every other field on each
// entry to be realistic; only `sensitivity` is under test here.
function planWithArraySensitivity(sensitivity: SensitivityLevel | undefined): Plan {
  const base = createEmptyPlan('Test', false);
  const item = (id: string) => (sensitivity === undefined ? { id } : { id, sensitivity });

  return {
    ...base,
    contacts: [item('contact')] as unknown as Plan['contacts'],
    access: {
      ...base.access,
      primaryEmails: [item('email')] as unknown as Plan['access']['primaryEmails'],
      devices: [item('device')] as unknown as Plan['access']['devices'],
      networkInfrastructure: [item('network')] as unknown as Plan['access']['networkInfrastructure'],
      iotDevices: [item('iot')] as unknown as Plan['access']['iotDevices'],
    },
    accounts: {
      ...base.accounts,
      phoneInternet: [item('phoneInternet')] as unknown as Plan['accounts']['phoneInternet'],
      householdServices: [item('householdServices')] as unknown as Plan['accounts']['householdServices'],
      memberships: [item('memberships')] as unknown as Plan['accounts']['memberships'],
      onlineAccounts: [item('onlineAccounts')] as unknown as Plan['accounts']['onlineAccounts'],
      subscriptions: [item('sub')] as unknown as Plan['accounts']['subscriptions'],
      cloudServices: [item('cloud')] as unknown as Plan['accounts']['cloudServices'],
      domains: [item('domain')] as unknown as Plan['accounts']['domains'],
      hosting: [item('hosting')] as unknown as Plan['accounts']['hosting'],
      socialMedia: [item('social')] as unknown as Plan['accounts']['socialMedia'],
    },
    documents: [{ ...item('doc'), title: '', locationType: 'physical', location: '', details: '', notes: '' }] as unknown as Plan['documents'],
    physicalSecurity: {
      ...base.physicalSecurity,
      safes: [item('safe')] as unknown as Plan['physicalSecurity']['safes'],
      cabinets: [item('cabinet')] as unknown as Plan['physicalSecurity']['cabinets'],
      securitySystems: [item('system')] as unknown as Plan['physicalSecurity']['securitySystems'],
      keys: [item('key')] as unknown as Plan['physicalSecurity']['keys'],
    },
    emergency: {
      ...base.emergency,
      meetingLocations: [item('meeting')] as unknown as Plan['emergency']['meetingLocations'],
      emergencyContacts: [item('econtact')] as unknown as Plan['emergency']['emergencyContacts'],
      grabList: [item('grab')] as unknown as Plan['emergency']['grabList'],
    },
    securityRecovery: {
      ...base.securityRecovery,
      securityQuestions: [item('question')] as unknown as Plan['securityRecovery']['securityQuestions'],
    },
    willTestaments: {
      ...base.willTestaments,
      estateContacts: [item('estate')] as unknown as Plan['willTestaments']['estateContacts'],
      assets: [item('asset')] as unknown as Plan['willTestaments']['assets'],
    },
    financial: {
      ...base.financial,
      bankAccounts: [item('bank')] as unknown as Plan['financial']['bankAccounts'],
      investments: [item('invest')] as unknown as Plan['financial']['investments'],
      retirementAccounts: [item('retire')] as unknown as Plan['financial']['retirementAccounts'],
      insurancePolicies: [item('insurance')] as unknown as Plan['financial']['insurancePolicies'],
      loansDebts: [item('loan')] as unknown as Plan['financial']['loansDebts'],
      creditCards: [item('card')] as unknown as Plan['financial']['creditCards'],
      safeDepositBoxes: [item('sdb')] as unknown as Plan['financial']['safeDepositBoxes'],
      financialAdvisors: [item('advisor')] as unknown as Plan['financial']['financialAdvisors'],
      accountants: [item('accountant')] as unknown as Plan['financial']['accountants'],
      residualIncome: [item('residual')] as unknown as Plan['financial']['residualIncome'],
      cryptocurrency: [item('crypto')] as unknown as Plan['financial']['cryptocurrency'],
      taxDocuments: [item('tax')] as unknown as Plan['financial']['taxDocuments'],
    },
    notes: [item('note')] as unknown as Plan['notes'],
    home: [item('home')] as unknown as Plan['home'],
  };
}

// [readable path, extractor returning the array's first (only) entry's sensitivity]
const ARRAY_PATHS: [string, (p: Plan) => SensitivityLevel | undefined][] = [
  ['contacts', (p) => p.contacts[0].sensitivity],
  ['access.primaryEmails', (p) => p.access.primaryEmails[0].sensitivity],
  ['access.devices', (p) => p.access.devices[0].sensitivity],
  ['access.networkInfrastructure', (p) => p.access.networkInfrastructure[0].sensitivity],
  ['access.iotDevices', (p) => p.access.iotDevices[0].sensitivity],
  ['accounts.phoneInternet', (p) => p.accounts.phoneInternet[0].sensitivity],
  ['accounts.householdServices', (p) => p.accounts.householdServices[0].sensitivity],
  ['accounts.memberships', (p) => p.accounts.memberships[0].sensitivity],
  ['accounts.onlineAccounts', (p) => p.accounts.onlineAccounts[0].sensitivity],
  ['accounts.subscriptions', (p) => p.accounts.subscriptions[0].sensitivity],
  ['accounts.cloudServices', (p) => p.accounts.cloudServices[0].sensitivity],
  ['accounts.domains', (p) => p.accounts.domains[0].sensitivity],
  ['accounts.hosting', (p) => p.accounts.hosting[0].sensitivity],
  ['accounts.socialMedia', (p) => p.accounts.socialMedia[0].sensitivity],
  ['documents', (p) => p.documents[0].sensitivity],
  ['physicalSecurity.safes', (p) => p.physicalSecurity.safes[0].sensitivity],
  ['physicalSecurity.cabinets', (p) => p.physicalSecurity.cabinets[0].sensitivity],
  ['physicalSecurity.securitySystems', (p) => p.physicalSecurity.securitySystems[0].sensitivity],
  ['physicalSecurity.keys', (p) => (p.physicalSecurity.keys ?? [])[0].sensitivity],
  ['emergency.meetingLocations', (p) => p.emergency.meetingLocations[0].sensitivity],
  ['emergency.emergencyContacts', (p) => p.emergency.emergencyContacts[0].sensitivity],
  ['emergency.grabList', (p) => p.emergency.grabList[0].sensitivity],
  ['securityRecovery.securityQuestions', (p) => p.securityRecovery.securityQuestions[0].sensitivity],
  ['willTestaments.estateContacts', (p) => p.willTestaments.estateContacts[0].sensitivity],
  ['willTestaments.assets', (p) => p.willTestaments.assets[0].sensitivity],
  ['financial.bankAccounts', (p) => p.financial.bankAccounts[0].sensitivity],
  ['financial.investments', (p) => p.financial.investments[0].sensitivity],
  ['financial.retirementAccounts', (p) => p.financial.retirementAccounts[0].sensitivity],
  ['financial.insurancePolicies', (p) => p.financial.insurancePolicies[0].sensitivity],
  ['financial.loansDebts', (p) => p.financial.loansDebts[0].sensitivity],
  ['financial.creditCards', (p) => p.financial.creditCards[0].sensitivity],
  ['financial.safeDepositBoxes', (p) => p.financial.safeDepositBoxes[0].sensitivity],
  ['financial.financialAdvisors', (p) => p.financial.financialAdvisors[0].sensitivity],
  ['financial.accountants', (p) => p.financial.accountants[0].sensitivity],
  ['financial.residualIncome', (p) => p.financial.residualIncome[0].sensitivity],
  ['financial.cryptocurrency', (p) => p.financial.cryptocurrency[0].sensitivity],
  ['financial.taxDocuments', (p) => p.financial.taxDocuments[0].sensitivity],
  ['notes', (p) => p.notes[0].sensitivity],
  ['home', (p) => p.home[0].sensitivity],
];

describe('ensurePlanStructure sensitivity backfill (array items)', () => {
  it.each(ARRAY_PATHS)('backfills a missing sensitivity as normal for %s', (_path, getSensitivity) => {
    const legacy = planWithArraySensitivity(undefined);
    const result = ensurePlanStructure(legacy);
    expect(getSensitivity(result)).toBe('normal');
  });

  it.each(ARRAY_PATHS)('does not clobber an existing high sensitivity for %s', (_path, getSensitivity) => {
    const marked = planWithArraySensitivity('high');
    const result = ensurePlanStructure(marked);
    expect(getSensitivity(result)).toBe('high');
  });
});

describe('ensurePlanStructure regression: Document.sensitivity (the bug that motivated withDefaultSensitivity)', () => {
  it('backfills a document with sensitivity explicitly undefined as normal, rather than leaving it excluded from both normal- and high-sensitivity filters', () => {
    const legacy: Plan = {
      ...createEmptyPlan('Test', false),
      documents: [{ ...makeDoc(), sensitivity: undefined }] as unknown as Plan['documents'],
    };

    const result = ensurePlanStructure(legacy);

    expect(result.documents[0].sensitivity).toBe('normal');
  });

  it('does not clobber a document already marked high', () => {
    const plan: Plan = {
      ...createEmptyPlan('Test', false),
      documents: [makeDoc({ sensitivity: 'high' })],
    };

    const result = ensurePlanStructure(plan);

    expect(result.documents[0].sensitivity).toBe('high');
  });
});

// Builds a Plan exercising the nine standalone `<field>Sensitivity` fields (for
// section-level free-text fields, not array items). `undefined` omits the field
// entirely (simulating a pre-existing vault saved before it existed); `null` sets it
// explicitly to null (simulating corrupted/hand-edited data, not reachable through any
// of this app's own type-checked write paths); a real SensitivityLevel sets it as given.
function planWithStandaloneFieldSensitivity(sensitivity: SensitivityLevel | undefined | null): Plan {
  const base = createEmptyPlan('Test', false);
  const maybe = (...fields: string[]) =>
    sensitivity === undefined ? {} : Object.fromEntries(fields.map((f) => [f, sensitivity]));

  return {
    ...base,
    access: {
      primaryEmails: base.access.primaryEmails,
      devices: base.access.devices,
      networkInfrastructure: base.access.networkInfrastructure,
      iotDevices: base.access.iotDevices,
      passwordManagerNotes: base.access.passwordManagerNotes,
      twoFANotes: base.access.twoFANotes,
      ...maybe('passwordManagerNotesSensitivity', 'twoFANotesSensitivity'),
    } as unknown as Plan['access'],
    emergency: {
      meetingLocations: base.emergency.meetingLocations,
      emergencyContacts: base.emergency.emergencyContacts,
      grabList: base.emergency.grabList,
      utilityShutoffNotes: base.emergency.utilityShutoffNotes,
      generalNotes: base.emergency.generalNotes,
      ...maybe('utilityShutoffNotesSensitivity', 'generalNotesSensitivity'),
    } as unknown as Plan['emergency'],
    willTestaments: {
      sensitivity: base.willTestaments.sensitivity,
      willLocation: base.willTestaments.willLocation,
      trustLocation: base.willTestaments.trustLocation,
      executor: base.willTestaments.executor,
      executorContact: base.willTestaments.executorContact,
      attorney: base.willTestaments.attorney,
      attorneyContact: base.willTestaments.attorneyContact,
      accountant: base.willTestaments.accountant,
      accountantContact: base.willTestaments.accountantContact,
      estateContacts: base.willTestaments.estateContacts,
      assets: base.willTestaments.assets,
      funeralPreferences: base.willTestaments.funeralPreferences,
      specialInstructions: base.willTestaments.specialInstructions,
      generalNotes: base.willTestaments.generalNotes,
      ...maybe('funeralPreferencesSensitivity', 'specialInstructionsSensitivity', 'generalNotesSensitivity'),
    } as unknown as Plan['willTestaments'],
    securityRecovery: {
      securityQuestions: base.securityRecovery.securityQuestions,
      backupCodes: base.securityRecovery.backupCodes,
      recoveryNotes: base.securityRecovery.recoveryNotes,
      ...maybe('backupCodesSensitivity', 'recoveryNotesSensitivity'),
    } as unknown as Plan['securityRecovery'],
  };
}

const STANDALONE_FIELD_PATHS: [string, (p: Plan) => SensitivityLevel | undefined][] = [
  ['access.passwordManagerNotesSensitivity', (p) => p.access.passwordManagerNotesSensitivity],
  ['access.twoFANotesSensitivity', (p) => p.access.twoFANotesSensitivity],
  ['emergency.utilityShutoffNotesSensitivity', (p) => p.emergency.utilityShutoffNotesSensitivity],
  ['emergency.generalNotesSensitivity', (p) => p.emergency.generalNotesSensitivity],
  ['willTestaments.funeralPreferencesSensitivity', (p) => p.willTestaments.funeralPreferencesSensitivity],
  ['willTestaments.specialInstructionsSensitivity', (p) => p.willTestaments.specialInstructionsSensitivity],
  ['willTestaments.generalNotesSensitivity', (p) => p.willTestaments.generalNotesSensitivity],
  ['securityRecovery.backupCodesSensitivity', (p) => p.securityRecovery.backupCodesSensitivity],
  ['securityRecovery.recoveryNotesSensitivity', (p) => p.securityRecovery.recoveryNotesSensitivity],
];

describe('ensurePlanStructure sensitivity backfill (standalone free-text fields)', () => {
  it.each(STANDALONE_FIELD_PATHS)('backfills a missing %s as normal', (_path, getSensitivity) => {
    const legacy = planWithStandaloneFieldSensitivity(undefined);
    const result = ensurePlanStructure(legacy);
    expect(getSensitivity(result)).toBe('normal');
  });

  it.each(STANDALONE_FIELD_PATHS)('does not clobber an existing high value for %s', (_path, getSensitivity) => {
    const marked = planWithStandaloneFieldSensitivity('high');
    const result = ensurePlanStructure(marked);
    expect(getSensitivity(result)).toBe('high');
  });

  // The spread-merge (`...defaults.section, ...plan.section`) these 9 fields ride on
  // only resolves an absent key — an explicit `null` would otherwise pass through
  // unconverted, unlike the array-item path's `withDefaultSensitivity`, which uses
  // `?? 'normal'` and catches both. Each of the 4 section blocks now has an explicit
  // `?? 'normal'` override for these 9 fields specifically, closing that gap.
  it.each(STANDALONE_FIELD_PATHS)('resolves an explicit null to normal for %s', (_path, getSensitivity) => {
    const corrupted = planWithStandaloneFieldSensitivity(null);
    const result = ensurePlanStructure(corrupted);
    expect(getSensitivity(result)).toBe('normal');
  });
});

describe('vaults saved before the household account groups existed', () => {
  it('gets empty lists for the new groups and keeps the old ones', () => {
    const old = planWithArraySensitivity('normal');
    for (const key of ['phoneInternet', 'householdServices', 'memberships', 'onlineAccounts'] as const) {
      delete (old.accounts as Partial<Plan['accounts']>)[key];
    }
    const result = ensurePlanStructure(old);
    expect(result.accounts.phoneInternet).toEqual([]);
    expect(result.accounts.householdServices).toEqual([]);
    expect(result.accounts.memberships).toEqual([]);
    expect(result.accounts.onlineAccounts).toEqual([]);
    expect(result.accounts.subscriptions).toHaveLength(1);
  });
});

describe('createDemoPlan regression: demo data must not bypass sensitivity backfill', () => {
  it('every array-item entry in demo data resolves to a defined sensitivity after ensurePlanStructure, not undefined', () => {
    // demo-data.ts deliberately never sets `sensitivity` on the 34 array-item types
    // added in this sub-phase (only Document and the WillTestaments section-level
    // field set it) — this test exercises the exact path createDemoPlan takes
    // (ensurePlanStructure(generateDemoData())) to confirm every one of those entries
    // still ends up with a real value rather than staying undefined.
    const result = ensurePlanStructure(generateDemoData());

    const allEntries = [
      ...result.contacts,
      ...result.access.primaryEmails,
      ...result.access.devices,
      ...result.access.networkInfrastructure,
      ...result.access.iotDevices,
      ...result.accounts.phoneInternet,
      ...result.accounts.householdServices,
      ...result.accounts.memberships,
      ...result.accounts.onlineAccounts,
      ...result.accounts.subscriptions,
      ...result.accounts.cloudServices,
      ...result.accounts.domains,
      ...result.accounts.hosting,
      ...result.accounts.socialMedia,
      ...result.documents,
      ...result.physicalSecurity.safes,
      ...result.physicalSecurity.cabinets,
      ...result.physicalSecurity.securitySystems,
      ...(result.physicalSecurity.keys ?? []),
      ...result.emergency.meetingLocations,
      ...result.emergency.emergencyContacts,
      ...result.emergency.grabList,
      ...result.securityRecovery.securityQuestions,
      ...result.willTestaments.estateContacts,
      ...result.willTestaments.assets,
      ...result.financial.bankAccounts,
      ...result.financial.investments,
      ...result.financial.retirementAccounts,
      ...result.financial.insurancePolicies,
      ...result.financial.loansDebts,
      ...result.financial.creditCards,
      ...result.financial.safeDepositBoxes,
      ...result.financial.financialAdvisors,
      ...result.financial.accountants,
      ...result.financial.residualIncome,
      ...result.financial.cryptocurrency,
      ...result.financial.taxDocuments,
      ...result.notes,
      ...result.home,
    ];

    expect(allEntries.length).toBeGreaterThan(0);
    for (const entry of allEntries) {
      expect(entry.sensitivity === 'normal' || entry.sensitivity === 'high').toBe(true);
    }
  });

  it('preserves demo data\'s pre-set high sensitivity on Documents and Will & Testaments rather than clobbering it', () => {
    const result = ensurePlanStructure(generateDemoData());

    expect(result.documents.some((d) => d.sensitivity === 'high')).toBe(true);
    expect(result.willTestaments.sensitivity).toBe('high');
  });
});
