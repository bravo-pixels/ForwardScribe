import { describe, it, expect } from 'vitest';
import { createEmptyPlan } from '~/lib/session-context';
import { generateDemoData } from '~/lib/demo-data';
import { buildPDF, pdfText } from './pdf-test-utils';

describe('PDF physical keys (keys/physicalKeys regression)', () => {
  // The live Physical Security UI has always read/written `keys`; the PDF used to
  // read a dead `physicalKeys` field only demo data populated, so every real user's
  // keys were silently missing from the printed fallback.
  it('renders keys saved by the live UI under physicalSecurity.keys', () => {
    const plan = createEmptyPlan('Test', false);
    plan.physicalSecurity.keys = [
      { id: 'k1', keyType: 'Garage side door', location: 'Hook inside pantry', opensWhat: 'Workshop', notes: 'Sticky lock', sensitivity: 'normal' },
    ];
    const text = pdfText(buildPDF(plan));
    expect(text).toContain('Garage side door');
    expect(text).toContain('Hook inside pantry');
    expect(text).toContain('Workshop');
    expect(text).toContain('Sticky lock');
  });

  it('demo data populates the live `keys` field, and its keys reach the PDF', () => {
    const demo = generateDemoData();
    expect(demo.physicalSecurity.keys?.length).toBeGreaterThan(0);
    expect((demo.physicalSecurity as unknown as Record<string, unknown>).physicalKeys).toBeUndefined();
    const text = pdfText(buildPDF(demo));
    expect(text).toContain(demo.physicalSecurity.keys![0].keyType!);
  });
});

describe('PDF demo data', () => {
  // Demo data used to populate older field names (crypto `holdings`, safe
  // `accessMethod`, security-question `answerHint`, …) that no UI ever wrote; those
  // were removed from the types. Guards that the demo entries now use fields the
  // PDF actually prints, so none of their content silently disappears.
  it('prints every value in the demo crypto, residual income, safe, key and security-question entries', () => {
    const demo = generateDemoData();
    const text = pdfText(buildPDF(demo));
    const entries = [
      ...demo.financial.cryptocurrency, ...demo.financial.residualIncome, ...demo.physicalSecurity.safes,
      ...(demo.physicalSecurity.keys ?? []), ...demo.securityRecovery.securityQuestions,
    ];
    const missing = entries.flatMap(entry =>
      Object.entries(entry)
        .filter(([field, value]) => field !== 'id' && typeof value === 'string' && value !== '')
        // Long values wrap across lines; the first 30 characters always print together.
        .filter(([, value]) => !text.includes((value as string).slice(0, 30)))
        .map(([field, value]) => `${field}: ${value}`));
    expect(missing).toEqual([]);
  });
});

describe('PDF curation filters retired (Phase 11 decision 5)', () => {
  it('renders every contact, not only those flagged notifyBeforeSocial', () => {
    const plan = createEmptyPlan('Test', false);
    plan.contacts = [
      { id: 'c1', name: 'Flagged Fiona', relationship: '', phone: '', email: '', notes: '', notifyBeforeSocial: true, order: 0, sensitivity: 'normal' },
      { id: 'c2', name: 'Unflagged Uma', relationship: '', phone: '', email: '', notes: '', notifyBeforeSocial: false, order: 1, sensitivity: 'normal' },
    ];
    const text = pdfText(buildPDF(plan));
    expect(text).toContain('Flagged Fiona');
    expect(text).toContain('Unflagged Uma');
  });

  it('renders every cloud service, not only those flagged billingWarning', () => {
    const plan = createEmptyPlan('Test', false);
    plan.accounts.cloudServices = [
      { id: 'cs1', name: 'Risky Cloud', provider: '', status: 'cancel', billingWarning: true, notes: '', sensitivity: 'normal' },
      { id: 'cs2', name: 'Calm Cloud', provider: '', status: 'keep', billingWarning: false, notes: '', sensitivity: 'normal' },
    ];
    const text = pdfText(buildPDF(plan));
    expect(text).toContain('Risky Cloud');
    expect(text).toContain('Calm Cloud');
  });
});

describe('PDF First 24 Hours: phone and internet warning', () => {
  const TITLE = "Don't Cancel Phone or Internet Yet";
  // Everything before the first section, which is where the checklist prints.
  const checklistText = (...args: Parameters<typeof buildPDF>) => {
    const text = pdfText(buildPDF(...args));
    return text.slice(0, text.indexOf('Contacts'));
  };
  const planWithPhones = () => {
    const plan = createEmptyPlan('Test', false);
    plan.accounts.phoneInternet = [
      { id: 'p1', provider: 'Test Mobile', type: '', phoneNumber: '', accountNumber: '', contactInfo: '', status: 'transfer', beforeCancelling: 'Move bank codes first', monthlyFee: '', paymentMethod: '', notes: '', sensitivity: 'normal' },
      { id: 'p2', provider: 'Secret Mobile', type: '', phoneNumber: '', accountNumber: '', contactInfo: '', status: 'transfer', beforeCancelling: 'Hidden reason', monthlyFee: '', paymentMethod: '', notes: '', sensitivity: 'high' },
      { id: 'p3', provider: 'Plain Internet', type: '', phoneNumber: '', accountNumber: '', contactInfo: '', status: 'transfer', beforeCancelling: '  ', monthlyFee: '', paymentMethod: '', notes: '', sensitivity: 'normal' },
    ];
    return plan;
  };

  it('lists each note, leaving out high-sensitivity entries and entries without a note', () => {
    const text = checklistText(planWithPhones());
    expect(text).toContain(TITLE);
    expect(text).toContain('Test Mobile: Move bank codes first');
    expect(text).not.toContain('Secret Mobile');
    expect(text).not.toContain('Plain Internet');
  });

  it('includes a high-sensitivity note when Accounts is included', () => {
    expect(checklistText(planWithPhones(), { accounts: true })).toContain('Secret Mobile: Hidden reason');
  });

  it('is absent when no visible entry has a note', () => {
    const plan = planWithPhones();
    plan.accounts.phoneInternet = plan.accounts.phoneInternet.slice(1);
    expect(checklistText(plan)).not.toContain(TITLE);
  });
});

describe('PDF exclusion notices', () => {
  it('says how many list entries a section left out, without printing them', () => {
    const plan = createEmptyPlan('Test', false);
    plan.financial.bankAccounts = [
      { id: 'b1', institution: 'Open Bank', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'normal' },
      { id: 'b2', institution: 'Hidden Bank A', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'high' },
      { id: 'b3', institution: 'Hidden Bank B', accountType: '', accountNumber: '', routingNumber: '', contactInfo: '', notes: '', sensitivity: 'high' },
    ];
    const text = pdfText(buildPDF(plan));
    expect(text).toContain('Open Bank');
    expect(text).not.toContain('Hidden Bank');
    expect(text).toContain('2 high-sensitivity entries not included in this printout.');
  });

  it('marks a withheld standalone field as withheld rather than silently dropping it', () => {
    const plan = createEmptyPlan('Test', false);
    plan.securityRecovery.backupCodes = 'CODE-1111 CODE-2222';
    plan.securityRecovery.backupCodesSensitivity = 'high';
    const text = pdfText(buildPDF(plan));
    expect(text).toContain('Backup Codes:');
    expect(text).toContain('High-sensitivity: not included in this printout.');
    expect(text).not.toContain('CODE-1111');
  });

  it('prints an explicit placeholder for a section with nothing recorded', () => {
    const text = pdfText(buildPDF(createEmptyPlan('Test', false)));
    expect(text).toContain('Will & Testaments');
    expect(text).toContain('Nothing recorded in this section.');
  });
});

describe('PDF Will & Testaments beneficiaries', () => {
  // A beneficiary is part of its asset's distribution instructions, so the name
  // prints whenever the asset does — even if the named estate contact's own entry
  // (phone, email, address, notes) is high-sensitivity and withheld.
  it('names a beneficiary of a printed asset even when their estate contact entry is withheld', () => {
    const plan = createEmptyPlan('Test', false);
    plan.willTestaments.estateContacts = [
      { id: 'e1', type: 'new', name: 'Private Pat', relationship: '', phone: '555-SECRET', email: '', address: '', notes: '', sensitivity: 'high' },
    ];
    plan.willTestaments.assets = [
      { id: 'a1', name: 'Lake Cabin', type: '', inputMode: 'structured', simpleDistribution: '', location: '', estimatedValue: '', notes: '', sensitivity: 'normal',
        beneficiaries: [{ id: 'b1', contactId: 'e1', percentage: 50, specificItems: '', notes: '' }] },
    ];
    const text = pdfText(buildPDF(plan));
    expect(text).toContain('Lake Cabin');
    expect(text).toContain('Beneficiary: Private Pat - 50%');
    expect(text).not.toContain('555-SECRET');
  });
});

describe('PDF pagination', () => {
  it('flows a very long free-text field across pages instead of running off the bottom', () => {
    const plan = createEmptyPlan('Test', false);
    const longText = Array.from({ length: 150 }, (_, i) => `Line ${i} of the notes`).join('\n');
    plan.notes = [{ id: 'n1', title: 'Long note', content: longText, category: '', dateCreated: '', dateModified: '', isPinned: false, color: '', sensitivity: 'normal' }];
    const pdf = buildPDF(plan);
    const { doc } = pdf;
    const text = pdfText(pdf);
    expect(text).toContain('Line 0 of the notes');
    expect(text).toContain('Line 149 of the notes');
    // Every text line must sit inside its page. jsPDF writes each line's position
    // as `x y Td` in points measured up from the page bottom, so a line that ran
    // off the bottom (the old behavior for long blocks) would have y <= 0. The
    // lowest legal line sits one 5mm line above the 20mm bottom margin.
    const ys = [...doc.output().matchAll(/([\d.]+) (-?[\d.]+) Td/g)].map(m => Number(m[2]));
    const mmToPt = 72 / 25.4;
    expect(ys.length).toBeGreaterThan(150);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual((20 - 5) * mmToPt);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  });
});
