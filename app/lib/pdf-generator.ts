import type jsPDF from 'jspdf';
import type { LocationType, Plan, SensitivityLevel, ServiceStatus, SocialMediaDisposition } from '~/types';
import { localDateStamp } from './local-date';
import { createDocument, loadPdfFonts, toPrintable, type PdfFonts } from './pdf-fonts';
import { saveFileAs } from './save-file';

// The top-level Plan sections whose content carries export sensitivity. Every
// list entry and standalone free-text field inside one of these is excluded from
// the PDF when marked 'high', unless high-sensitivity content is included for
// that section.
export const EXPORT_SECTIONS = [
  'contacts',
  'access',
  'accounts',
  'documents',
  'willTestaments',
  'emergency',
  'financial',
  'physicalSecurity',
  'securityRecovery',
  'home',
  'notes',
] as const;

export type ExportSection = typeof EXPORT_SECTIONS[number];

// Per-section choice to include that section's high-sensitivity content in the
// PDF. A section missing from the map (or false) keeps it excluded — the default.
export type HighSensitivityInclusions = Partial<Record<ExportSection, boolean>>;

const STATUS_LABELS: Record<ServiceStatus, string> = { keep: 'Keep', cancel: 'Cancel', transfer: 'Transfer', review: 'Review' };
const DISPOSITION_LABELS: Record<SocialMediaDisposition, string> = {
  keep: 'Keep',
  close: 'Close',
  export_first: 'Export data first, then close',
  memorialize: 'Memorialize',
};
const LOCATION_TYPE_LABELS: Record<LocationType, string> = { physical: 'Physical', digital: 'Digital', both: 'Physical & digital' };

const isIncludedBy = (includeHigh: boolean, sensitivity?: SensitivityLevel) => sensitivity !== 'high' || includeHigh;

// Text the PDF's font has no characters for. It prints with a placeholder in their place.
export interface UnprintableText {
  characters: string[];
  // The text they're in, as the user entered it, in the order it prints.
  passages: string[];
}

// Resolves to whether the PDF was saved; false means the user canceled Save As, or chose not
// to save once confirmUnprintable told them what won't print.
export async function generatePDF(
  plan: Plan,
  inclusions: HighSensitivityInclusions,
  confirmUnprintable: (unprintable: UnprintableText) => Promise<boolean>
): Promise<boolean> {
  const { doc, unprintable } = buildPDF(plan, inclusions, await loadPdfFonts());
  if (unprintable.characters.length > 0 && !(await confirmUnprintable(unprintable))) return false;

  const timestamp = localDateStamp();
  const filename = `forwardscribe-${timestamp}.pdf`;

  return saveFileAs(filename, new Uint8Array(doc.output('arraybuffer')));
}

// Builds the document without saving it, so tests can inspect the rendered output.
export function buildPDF(
  plan: Plan,
  inclusions: HighSensitivityInclusions,
  fonts: PdfFonts | null
): { doc: jsPDF; unprintable: UnprintableText } {
  const { doc, font } = createDocument(fonts);
  doc.setFont(font.family, 'normal');
  const unprintableCharacters = new Set<string>();
  const unprintablePassages = new Set<string>();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - (margin * 2);
  let yPosition = margin;

  const includeHigh = (section: ExportSection) => inclusions[section] === true;
  const isIncluded = (section: ExportSection, sensitivity?: SensitivityLevel) => isIncludedBy(includeHigh(section), sensitivity);
  const visible = <T extends { sensitivity?: SensitivityLevel }>(section: ExportSection, items: T[] | undefined): T[] =>
    (items ?? []).filter(item => isIncluded(section, item.sensitivity));

  const checkPageBreak = (requiredSpace: number = 30) => {
    if (yPosition + requiredSpace > pageHeight - margin) {
      doc.addPage();
      yPosition = margin;
    }
  };

  // Wrapped text is written one line at a time, breaking pages as needed, so a
  // long free-text field can never run off the bottom of a page.
  const writeWrapped = (text: string, x: number, width: number, lineHeight: number = 5) => {
    const printable = toPrintable(text, font, (char) => {
      unprintableCharacters.add(char);
      unprintablePassages.add(text);
    });
    const lines: string[] = doc.splitTextToSize(printable, width);
    lines.forEach(line => {
      checkPageBreak(lineHeight);
      doc.text(line, x, yPosition);
      yPosition += lineHeight;
    });
  };

  // Tracks whether the current section printed anything, so an empty section
  // gets an explicit "nothing recorded" line rather than a bare heading.
  let sectionHasContent = false;

  const section = (title: string, body: () => void) => {
    yPosition += 10;
    checkPageBreak();
    doc.setFontSize(18);
    doc.setFont(font.family, 'normal');
    doc.text(title, margin, yPosition);
    yPosition += 10;
    doc.setFontSize(11);
    sectionHasContent = false;
    body();
    if (!sectionHasContent) {
      muted('Nothing recorded in this section.');
    }
  };

  const subheading = (title: string) => {
    checkPageBreak();
    sectionHasContent = true;
    doc.setFont(font.family, 'bold');
    doc.text(title, margin + 5, yPosition);
    yPosition += 6;
    doc.setFont(font.family, 'normal');
  };

  const entry = (title: string) => {
    checkPageBreak();
    sectionHasContent = true;
    doc.setFont(font.family, 'bold');
    writeWrapped(`• ${title}`, margin + 10, contentWidth - 10);
    doc.setFont(font.family, 'normal');
  };

  const detail = (label: string, value: string | number | undefined | null) => {
    if (value === undefined || value === null || value === '') return;
    writeWrapped(`${label}: ${value}`, margin + 15, contentWidth - 15);
  };

  const line = (text: string) => writeWrapped(text, margin + 15, contentWidth - 15);

  const paragraph = (text: string) => {
    writeWrapped(text, margin + 10, contentWidth - 10);
    yPosition += 3;
  };

  const muted = (text: string) => {
    checkPageBreak();
    doc.setTextColor(150);
    writeWrapped(text, margin + 5, contentWidth - 5);
    doc.setTextColor(0);
    yPosition += 3;
  };

  const omittedNote = (count: number) => {
    if (count > 0) {
      muted(`${count} high-sensitivity ${count === 1 ? 'entry' : 'entries'} not included in this printout.`);
    }
  };

  const list = <T extends { sensitivity?: SensitivityLevel }>(
    sectionKey: ExportSection,
    label: string,
    items: T[] | undefined,
    render: (item: T) => void,
  ) => {
    const all = items ?? [];
    if (all.length === 0) return;
    const shown = visible(sectionKey, all);
    subheading(label);
    shown.forEach(item => {
      render(item);
      yPosition += 3;
    });
    omittedNote(all.length - shown.length);
    yPosition += 3;
  };

  const standalone = (sectionKey: ExportSection, label: string, value: string | undefined, sensitivity: SensitivityLevel | undefined) => {
    if (!value) return;
    subheading(label);
    if (isIncluded(sectionKey, sensitivity)) {
      paragraph(value);
    } else {
      muted('High-sensitivity: not included in this printout.');
    }
  };

  const yes = (flag: boolean | undefined) => (flag ? 'Yes' : undefined);

  doc.setFontSize(24);
  doc.text('ForwardScribe', margin, yPosition);
  yPosition += 12;

  doc.setFontSize(16);
  writeWrapped(plan.title, margin, contentWidth, 7);
  yPosition += 3;

  doc.setFontSize(10);
  doc.setTextColor(100);
  writeWrapped(`Generated: ${new Date().toLocaleDateString()}`, margin, contentWidth);
  yPosition += 10;

  doc.setTextColor(0);
  doc.setFontSize(18);
  doc.text('First 24 Hours Runbook', margin, yPosition);
  yPosition += 10;

  doc.setFontSize(11);
  const first24Hours = getFirst24HoursChecklist(plan, includeHigh);
  if (first24Hours.length > 0) {
    first24Hours.forEach((item, i) => {
      checkPageBreak();
      doc.setFont(font.family, 'bold');
      doc.text(`${i + 1}. ${item.title}`, margin + 5, yPosition);
      yPosition += 6;
      doc.setFont(font.family, 'normal');
      writeWrapped(item.description, margin + 10, contentWidth - 10);
      yPosition += 5;
    });
  } else {
    doc.setTextColor(150);
    doc.text('No actions configured yet', margin + 5, yPosition);
    yPosition += 10;
    doc.setTextColor(0);
  }

  section('Contacts', () => {
    const sorted = [...(plan.contacts ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    list('contacts', 'People to contact:', sorted, contact => {
      entry(contact.relationship ? `${contact.name} (${contact.relationship})` : contact.name);
      detail('Phone', contact.phone);
      detail('Email', contact.email);
      if (contact.notifyBeforeSocial) line('Notify privately before any public announcement');
      detail('Notes', contact.notes);
    });
  });

  section('Access Information', () => {
    const access = plan.access;
    list('access', 'Primary Email Accounts:', access.primaryEmails, email => {
      entry(email.provider ? `${email.email} (${email.provider})` : email.email);
      detail('Notes', email.notes);
    });
    standalone('access', 'Password Manager:', access.passwordManagerNotes, access.passwordManagerNotesSensitivity);
    standalone('access', '2FA Recovery:', access.twoFANotes, access.twoFANotesSensitivity);
    list('access', 'Device Retention:', access.devices, device => {
      entry(device.type ? `${device.name} (${device.type})` : device.name);
      detail('Recipient', device.intendedRecipient);
      if (device.requiresDataWipe) line('Requires data wipe before disposal');
      detail('Disposal', device.disposalInstructions);
      detail('Notes', device.retentionNotes);
    });
    list('access', 'Network Infrastructure:', access.networkInfrastructure, network => {
      entry(network.routerModemModel || 'Network device');
      detail('WiFi', network.wifiNetworkName);
      detail('WiFi Credentials Location', network.wifiCredentialsLocation);
      detail('Admin Panel URL', network.adminPanelUrl);
      detail('Admin Credentials Location', network.adminCredentialsLocation);
      detail('Restart Procedures', network.restartProcedures);
      detail('Technical Support Contact', network.technicalSupportContact);
      detail('Notes', network.notes);
    });
    list('access', 'IoT & Smart Home Devices:', access.iotDevices, iot => {
      entry(iot.deviceType ? `${iot.name} (${iot.deviceType})` : iot.name);
      detail('Hub/Controller', iot.hubController);
      detail('Credentials Location', iot.credentialsLocation);
      detail('Disposition', iot.recipientDisposition);
      detail('Notes', iot.notes);
    });
  });

  section('Accounts', () => {
    const accounts = plan.accounts;
    list('accounts', 'Phone & Internet:', accounts.phoneInternet, phone => {
      entry(phone.type ? `${phone.provider} (${phone.type})` : phone.provider);
      detail('Status', STATUS_LABELS[phone.status]);
      detail('Before cancelling', phone.beforeCancelling);
      detail('Phone number', phone.phoneNumber);
      detail('Account number', phone.accountNumber);
      detail('Contact', phone.contactInfo);
      detail('Monthly fee', phone.monthlyFee);
      detail('Payment method', phone.paymentMethod);
      detail('Auto-pay', yes(phone.autoPayEnabled));
      detail('Notes', phone.notes);
    });
    list('accounts', 'Utilities & Household Services:', accounts.householdServices, service => {
      entry(service.type ? `${service.provider} (${service.type})` : service.provider);
      detail('Status', STATUS_LABELS[service.status]);
      detail('Account number', service.accountNumber);
      detail('Contact', service.contactInfo);
      detail('Service address', service.serviceAddress);
      detail('Typical monthly cost', service.monthlyFee);
      detail('Payment method', service.paymentMethod);
      detail('Auto-pay', yes(service.autoPayEnabled));
      detail('Notes', service.notes);
    });
    list('accounts', 'Subscriptions:', accounts.subscriptions, sub => {
      entry(sub.type ? `${sub.name} (${sub.type})` : sub.name);
      detail('Status', STATUS_LABELS[sub.status]);
      detail('Monthly fee', sub.monthlyFee);
      detail('Payment method', sub.paymentMethod);
      detail('Auto-pay', yes(sub.autoPayEnabled));
      detail('Contract ends', sub.contractEndDate);
      detail('Cancellation notice (days)', sub.cancellationNoticeDays || undefined);
      detail('Notes', sub.notes);
    });
    list('accounts', 'Cloud Services:', accounts.cloudServices, cloud => {
      entry(cloud.provider ? `${cloud.name} (${cloud.provider})` : cloud.name);
      detail('Status', STATUS_LABELS[cloud.status]);
      if (cloud.billingWarning) line('Billing risk: charges continue until cancelled');
      detail('Auto-pay', yes(cloud.autoPayEnabled));
      detail('Notes', cloud.notes);
    });
    list('accounts', 'Memberships & Rewards:', accounts.memberships, membership => {
      entry(membership.type ? `${membership.name} (${membership.type})` : membership.name);
      detail('Status', STATUS_LABELS[membership.status]);
      detail('Member number', membership.memberNumber);
      detail('Points or miles', membership.pointsBalance);
      detail('Expires or renews', membership.expirationDate);
      detail('Contact', membership.contactInfo);
      detail('Dues or fee', membership.fee);
      detail('Payment method', membership.paymentMethod);
      detail('Auto-pay', yes(membership.autoPayEnabled));
      detail('Notes', membership.notes);
    });
    list('accounts', 'Social Media Accounts:', accounts.socialMedia, social => {
      entry(`${social.platform}: ${social.username}`);
      detail('Wishes', DISPOSITION_LABELS[social.disposition]);
      detail('Status', social.status && STATUS_LABELS[social.status]);
      detail('Export instructions', social.exportInstructions);
      detail('Notes', social.notes);
    });
    list('accounts', 'Other Online Accounts:', accounts.onlineAccounts, account => {
      entry(account.type ? `${account.name} (${account.type})` : account.name);
      detail('Status', STATUS_LABELS[account.status]);
      detail('Website', account.website);
      detail('Username', account.username);
      detail('Notes', account.notes);
    });
    list('accounts', 'Domains:', accounts.domains, domain => {
      entry(domain.registrar ? `${domain.name} (${domain.registrar})` : domain.name);
      detail('Expires', domain.expirationDate);
      detail('Notes', domain.notes);
    });
    list('accounts', 'Hosting:', accounts.hosting, host => {
      entry(host.accountName ? `${host.provider}: ${host.accountName}` : host.provider);
      detail('Renews', host.renewalDate);
      detail('Notes', host.notes);
    });
  });

  section('Documents', () => {
    list('documents', 'Important Documents:', plan.documents, docItem => {
      entry(docItem.title);
      detail('Type', LOCATION_TYPE_LABELS[docItem.locationType]);
      detail('Location', docItem.location);
      detail('Details', docItem.details);
      detail('Notes', docItem.notes);
      // Digital-only per PLAN.md's Phase 10 decision: note that files are on record
      // in the app rather than embedding the binaries into the catastrophic-failure
      // fallback PDF.
      (docItem.attachments ?? []).forEach(attachment => {
        const sizeKb = Math.max(1, Math.round(attachment.size / 1024));
        line(`Attachment on file in ForwardScribe: ${attachment.filename} (${sizeKb} KB)`);
      });
    });
  });

  section('Will & Testaments', () => {
    const will = plan.willTestaments;
    // The key documents/people fields carry no sensitivity control of their own,
    // so they always print.
    const keyFields: [string, string][] = [
      ['Will location', will.willLocation],
      ['Trust location', will.trustLocation],
      ['Executor', will.executor],
      ['Executor contact', will.executorContact],
      ['Attorney', will.attorney],
      ['Attorney contact', will.attorneyContact],
      ['Accountant', will.accountant],
      ['Accountant contact', will.accountantContact],
    ];
    if (keyFields.some(([, value]) => value)) {
      subheading('Key Documents & People:');
      keyFields.forEach(([label, value]) => detail(label, value));
      yPosition += 5;
    }

    list('willTestaments', 'Estate Contacts:', will.estateContacts, estateContact => {
      entry(estateContact.relationship ? `${estateContact.name} (${estateContact.relationship})` : estateContact.name);
      detail('Phone', estateContact.phone);
      detail('Email', estateContact.email);
      detail('Address', estateContact.address);
      detail('Notes', estateContact.notes);
    });

    // A beneficiary is named as part of its asset's distribution, so the name
    // prints whenever the asset does, whatever the named contact's own sensitivity.
    const beneficiaryName = (contactId: string) =>
      will.estateContacts?.find(c => c.id === contactId)?.name
      ?? plan.contacts.find(c => c.id === contactId)?.name
      ?? 'Unknown contact';

    list('willTestaments', 'Assets:', will.assets, asset => {
      entry(asset.type ? `${asset.name} (${asset.type})` : asset.name);
      detail('Location', asset.location);
      detail('Estimated value', asset.estimatedValue);
      if (asset.inputMode === 'structured') {
        (asset.beneficiaries ?? []).forEach(ben => {
          line(`Beneficiary: ${beneficiaryName(ben.contactId)}${ben.percentage ? ` - ${ben.percentage}%` : ''}`);
          detail('  Items', ben.specificItems);
          detail('  Notes', ben.notes);
        });
      } else {
        detail('Distribution', asset.simpleDistribution);
      }
      detail('Notes', asset.notes);
    });

    standalone('willTestaments', 'Funeral Preferences:', will.funeralPreferences, will.funeralPreferencesSensitivity);
    standalone('willTestaments', 'Special Instructions:', will.specialInstructions, will.specialInstructionsSensitivity);
    standalone('willTestaments', 'General Notes:', will.generalNotes, will.generalNotesSensitivity);
  });

  section('Emergency Plan', () => {
    const emergency = plan.emergency;
    list('emergency', 'Meeting Locations:', emergency.meetingLocations, loc => {
      entry(loc.name);
      detail('Address', loc.address);
      detail('Notes', loc.notes);
    });
    standalone('emergency', 'Utility Shutoffs:', emergency.utilityShutoffNotes, emergency.utilityShutoffNotesSensitivity);
    list('emergency', 'Emergency Contacts:', emergency.emergencyContacts, contact => {
      entry(contact.relationship ? `${contact.name} (${contact.relationship})` : contact.name);
      detail('Phone', contact.phone);
      detail('Notes', contact.notes);
    });
    const grabList = [...(emergency.grabList ?? [])].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
    list('emergency', 'Grab List:', grabList, item => {
      entry(item.item);
      detail('Location', item.location);
      detail('Priority', item.priority);
    });
    standalone('emergency', 'General Notes:', emergency.generalNotes, emergency.generalNotesSensitivity);
  });

  section('Financial', () => {
    const financial = plan.financial;
    list('financial', 'Bank Accounts:', financial.bankAccounts, bank => {
      entry(bank.accountType ? `${bank.institution} (${bank.accountType})` : bank.institution);
      detail('Account number', bank.accountNumber);
      detail('Routing number', bank.routingNumber);
      detail('Contact', bank.contactInfo);
      detail('Notes', bank.notes);
    });
    list('financial', 'Investments:', financial.investments, inv => {
      entry(inv.type ? `${inv.institution} (${inv.type})` : inv.institution);
      detail('Account number', inv.accountNumber);
      detail('Estimated value', inv.estimatedValue);
      detail('Beneficiaries', inv.beneficiaries);
      detail('Notes', inv.notes);
    });
    list('financial', 'Retirement Accounts:', financial.retirementAccounts, ret => {
      entry(ret.type ? `${ret.institution} (${ret.type})` : ret.institution);
      detail('Account number', ret.accountNumber);
      detail('Estimated value', ret.estimatedValue);
      detail('Beneficiaries', ret.beneficiaries);
      detail('Notes', ret.notes);
    });
    list('financial', 'Insurance Policies:', financial.insurancePolicies, policy => {
      entry(policy.type ? `${policy.provider} (${policy.type})` : policy.provider);
      detail('Policy number', policy.policyNumber);
      detail('Coverage', policy.coverageAmount);
      detail('Beneficiaries', policy.beneficiaries);
      detail('Notes', policy.notes);
    });
    list('financial', 'Loans & Debts:', financial.loansDebts, loan => {
      entry(loan.type ? `${loan.lender} (${loan.type})` : loan.lender);
      detail('Account number', loan.accountNumber);
      detail('Balance', loan.balance);
      detail('Payment details', loan.paymentDetails);
      detail('Co-signers', loan.coSigners);
      detail('Notes', loan.notes);
    });
    list('financial', 'Credit Cards:', financial.creditCards, cc => {
      entry(cc.lastFourDigits ? `${cc.issuer} ending ${cc.lastFourDigits}` : cc.issuer);
      detail('Credit limit', cc.creditLimit);
      detail('Payment info', cc.paymentInfo);
      detail('Notes', cc.notes);
    });
    list('financial', 'Safe Deposit Boxes:', financial.safeDepositBoxes, box => {
      entry(box.boxNumber ? `${box.bankLocation} - Box ${box.boxNumber}` : box.bankLocation);
      detail('Key location', box.keyLocation);
      detail('Contents', box.contents);
      detail('Notes', box.notes);
    });
    list('financial', 'Tax Documents:', financial.taxDocuments, taxDoc => {
      entry(`Tax year ${taxDoc.year}`);
      detail('Location', taxDoc.location);
      detail('Preparer', taxDoc.preparerName);
      detail('Preparer contact', taxDoc.preparerContact);
      detail('Notes', taxDoc.notes);
    });
  });

  section('Financial Professionals', () => {
    const financial = plan.financial;
    list('financial', 'Financial Advisors:', financial.financialAdvisors, advisor => {
      entry(advisor.company ? `${advisor.name} - ${advisor.company}` : advisor.name);
      detail('Phone', advisor.phone);
      detail('Email', advisor.email);
      detail('Services', advisor.servicesProvided);
      detail('Notes', advisor.notes);
    });
    list('financial', 'Accountants:', financial.accountants, accountant => {
      entry(accountant.company ? `${accountant.name} - ${accountant.company}` : accountant.name);
      detail('Phone', accountant.phone);
      detail('Email', accountant.email);
      detail('Has access to tax history', yes(accountant.hasTaxHistoryAccess));
      detail('Years serviced', accountant.yearsServiced);
      detail('Services', accountant.servicesProvided);
      detail('Notes', accountant.notes);
    });
  });

  section('Residual Income Sources', () => {
    list('financial', 'Income Sources:', plan.financial.residualIncome, income => {
      entry(income.sourceName || 'Income source');
      detail('Platform/Publisher', income.platformPublisher);
      detail('Payment frequency', income.paymentFrequency);
      detail('Contact', income.contactInfo);
      detail('Access details', income.accessDetails);
      detail('Notes', income.notes);
    });
  });

  section('Cryptocurrency Holdings', () => {
    list('financial', 'Holdings:', plan.financial.cryptocurrency, crypto => {
      entry(crypto.currencyType || 'Cryptocurrency');
      detail('Exchange/Wallet', crypto.exchangeWalletProvider);
      detail('Access instructions', crypto.accessInstructions);
      detail('Trusted contact', crypto.trustedContact);
      detail('Notes', crypto.notes);
    });
  });

  section('Physical Security', () => {
    const physical = plan.physicalSecurity;
    list('physicalSecurity', 'Safes:', physical.safes, safe => {
      entry(safe.location || 'Safe');
      detail('Combination/Access', safe.combinationAccessMethod);
      detail('Contents', safe.contents);
      detail('Notes', safe.notes);
    });
    list('physicalSecurity', 'Cabinets:', physical.cabinets, cabinet => {
      entry(cabinet.location ? `${cabinet.type} - ${cabinet.location}` : cabinet.type);
      detail('Key location', cabinet.keyLocation);
      detail('Contents', cabinet.contents);
      detail('Notes', cabinet.notes);
    });
    list('physicalSecurity', 'Security Systems:', physical.securitySystems, system => {
      entry(system.systemType);
      detail('Provider', system.provider);
      detail('Code', system.code);
      detail('Reset instructions', system.resetInstructions);
      detail('Notes', system.notes);
    });
    list('physicalSecurity', 'Physical Keys:', physical.keys, key => {
      entry(key.keyType || 'Key');
      detail('Location', key.location);
      detail('Opens', key.opensWhat);
      detail('Notes', key.notes);
    });
  });

  section('Security Recovery Information', () => {
    const recovery = plan.securityRecovery;
    list('securityRecovery', 'Security Questions:', recovery.securityQuestions, sq => {
      entry(sq.question || 'Security question');
      detail('Answer', sq.answer);
      detail('Notes', sq.notes);
    });
    standalone('securityRecovery', 'Backup Codes:', recovery.backupCodes, recovery.backupCodesSensitivity);
    standalone('securityRecovery', 'Recovery Notes:', recovery.recoveryNotes, recovery.recoveryNotesSensitivity);
  });

  section('Home & Living Space', () => {
    list('home', 'Home Information:', plan.home, item => {
      entry(item.title);
      detail('Notes', item.notes);
    });
  });

  section('Notes', () => {
    const notes = [...(plan.notes ?? [])].sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
    list('notes', 'Notes:', notes, noteItem => {
      entry(noteItem.title);
      detail('Category', noteItem.category);
      if (noteItem.content) line(noteItem.content);
    });
  });

  return { doc, unprintable: { characters: [...unprintableCharacters], passages: [...unprintablePassages] } };
}

const countHigh = (items: { sensitivity?: SensitivityLevel }[] | undefined) =>
  (items ?? []).filter(item => item.sensitivity === 'high').length;
const countHighField = (value: string | undefined, sensitivity: SensitivityLevel | undefined) =>
  (value && sensitivity === 'high' ? 1 : 0);

// How many list entries and standalone fields in each section the PDF withholds
// by default — every list and standalone field buildPDF gates on sensitivity.
// A standalone field only counts when it has content, matching the renderer,
// which skips empty fields entirely.
export function countHighSensitivity(plan: Plan): Record<ExportSection, number> {
  const { access, accounts, willTestaments: will, emergency, financial, physicalSecurity, securityRecovery } = plan;
  return {
    contacts: countHigh(plan.contacts),
    access: countHigh(access.primaryEmails) + countHigh(access.devices) + countHigh(access.networkInfrastructure)
      + countHigh(access.iotDevices)
      + countHighField(access.passwordManagerNotes, access.passwordManagerNotesSensitivity)
      + countHighField(access.twoFANotes, access.twoFANotesSensitivity),
    accounts: countHigh(accounts.subscriptions) + countHigh(accounts.cloudServices) + countHigh(accounts.socialMedia)
      + countHigh(accounts.domains) + countHigh(accounts.hosting) + countHigh(accounts.phoneInternet)
      + countHigh(accounts.householdServices) + countHigh(accounts.memberships) + countHigh(accounts.onlineAccounts),
    documents: countHigh(plan.documents),
    willTestaments: countHigh(will.estateContacts) + countHigh(will.assets)
      + countHighField(will.funeralPreferences, will.funeralPreferencesSensitivity)
      + countHighField(will.specialInstructions, will.specialInstructionsSensitivity)
      + countHighField(will.generalNotes, will.generalNotesSensitivity),
    emergency: countHigh(emergency.meetingLocations) + countHigh(emergency.emergencyContacts) + countHigh(emergency.grabList)
      + countHighField(emergency.utilityShutoffNotes, emergency.utilityShutoffNotesSensitivity)
      + countHighField(emergency.generalNotes, emergency.generalNotesSensitivity),
    financial: countHigh(financial.bankAccounts) + countHigh(financial.investments) + countHigh(financial.retirementAccounts)
      + countHigh(financial.insurancePolicies) + countHigh(financial.loansDebts) + countHigh(financial.creditCards)
      + countHigh(financial.safeDepositBoxes) + countHigh(financial.financialAdvisors) + countHigh(financial.accountants)
      + countHigh(financial.residualIncome) + countHigh(financial.cryptocurrency) + countHigh(financial.taxDocuments),
    physicalSecurity: countHigh(physicalSecurity.safes) + countHigh(physicalSecurity.cabinets)
      + countHigh(physicalSecurity.securitySystems) + countHigh(physicalSecurity.keys),
    securityRecovery: countHigh(securityRecovery.securityQuestions)
      + countHighField(securityRecovery.backupCodes, securityRecovery.backupCodesSensitivity)
      + countHighField(securityRecovery.recoveryNotes, securityRecovery.recoveryNotesSensitivity),
    home: countHigh(plan.home),
    notes: countHigh(plan.notes),
  };
}

// Audit-log description of a PDF export's per-section choices, in the app's
// existing structured-detail shape: a one-line `details` summary plus one
// `changes` line per section that had high-sensitivity content to decide on.
export function describeExportChoices(
  counts: Record<ExportSection, number>,
  inclusions: HighSensitivityInclusions,
  sectionLabel: (section: ExportSection) => string,
): { details: string; changes: string[] } {
  const decided = EXPORT_SECTIONS.filter(section => counts[section] > 0);
  if (decided.length === 0) {
    return { details: 'Exported PDF document (no high-sensitivity content)', changes: [] };
  }
  const includedCount = decided.filter(section => inclusions[section] === true).length;
  return {
    details: `Exported PDF document (high-sensitivity content included for ${includedCount} of ${decided.length} sections)`,
    changes: decided.map(section => {
      const count = counts[section];
      const noun = count === 1 ? 'item' : 'items';
      return `${sectionLabel(section)}: ${count} high-sensitivity ${noun} ${inclusions[section] === true ? 'included' : 'excluded'}`;
    }),
  };
}

function getFirst24HoursChecklist(plan: Plan, includeHigh: (section: ExportSection) => boolean) {
  const checklist: { title: string; description: string }[] = [];
  const visible = <T extends { sensitivity?: SensitivityLevel }>(section: ExportSection, items: T[] | undefined): T[] =>
    (items ?? []).filter(item => isIncludedBy(includeHigh(section), item.sensitivity));

  const beforeSocialContacts = visible('contacts', plan.contacts).filter(c => c.notifyBeforeSocial);
  if (beforeSocialContacts.length > 0) {
    checklist.push({
      title: 'Notify Priority Contacts',
      description: `Contact these people privately: ${beforeSocialContacts.map(c => c.name).join(', ')}`,
    });
  }

  const primaryEmails = visible('access', plan.access.primaryEmails);
  if (primaryEmails.length > 0) {
    checklist.push({
      title: 'Secure Email Accounts',
      description: `Check for important messages in ${primaryEmails.length} primary email accounts`,
    });
  }

  if (plan.access.passwordManagerNotes && isIncludedBy(includeHigh('access'), plan.access.passwordManagerNotesSensitivity)) {
    checklist.push({
      title: 'Locate Password Manager',
      description: plan.access.passwordManagerNotes,
    });
  }

  const keepForNow = visible('accounts', plan.accounts.phoneInternet).filter(p => p.beforeCancelling?.trim());
  if (keepForNow.length > 0) {
    checklist.push({
      title: "Don't Cancel Phone or Internet Yet",
      description: keepForNow.map(p => `${p.provider}: ${p.beforeCancelling.trim()}`).join('\n'),
    });
  }

  if (visible('accounts', plan.accounts.cloudServices).some(s => s.billingWarning)) {
    checklist.push({
      title: 'Review Cloud Billing',
      description: 'Check cloud services to prevent unexpected charges',
    });
  }

  const meetingLocations = visible('emergency', plan.emergency.meetingLocations);
  if (meetingLocations.length > 0) {
    checklist.push({
      title: 'Family Meeting Point',
      description: `Gather at: ${meetingLocations[0].name}`,
    });
  }

  const documents = visible('documents', plan.documents);
  if (documents.length > 0) {
    checklist.push({
      title: 'Locate Important Documents',
      description: `${documents.length} documents catalogued with locations`,
    });
  }

  return checklist;
}
