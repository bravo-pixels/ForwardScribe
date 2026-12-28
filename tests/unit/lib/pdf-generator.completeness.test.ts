import { describe, it, expect } from 'vitest';
import { countHighSensitivity, EXPORT_SECTIONS, type ExportSection, type HighSensitivityInclusions } from '~/lib/pdf-generator';
import type {
  Plan, SensitivityLevel, Contact, PrimaryEmail, Device, NetworkInfrastructure, IoTDevice, AccessInfo,
  PhoneInternetAccount, HouseholdService, Membership, OnlineAccount, Subscription, CloudService, SocialMediaAccount, Domain, HostingAccount, AccountsInfo, Document,
  DocumentAttachment, MeetingLocation, EmergencyContact, GrabListItem, EmergencyInfo, EstateContact,
  Asset, Beneficiary, WillTestamentsInfo, BankAccount, Investment, RetirementAccount, InsurancePolicy,
  LoanDebt, CreditCard, SafeDepositBox, FinancialAdvisor, Accountant, ResidualIncome, CryptoCurrency,
  TaxDocument, FinancialInfo, Note, HomeItem, Safe, Cabinet, SecuritySystem, Key, PhysicalSecurityInfo,
  SecurityQuestion, SecurityRecoveryInfo,
} from '~/types';
import { buildPDF, pdfText } from './pdf-test-utils';

// Schema-completeness harness for the catastrophic-failure-fallback PDF.
//
// The fixture below populates every field of every Plan type. Every object is
// typed `Required<T>`, so adding a field to any type in app/types/index.ts fails
// typecheck here until the fixture covers it — and once it does, the walker at
// the bottom demands the PDF actually render it.
//
// Every free-text value is a unique token: `#N_…#` for content that must always
// print, `#H_…#` for content marked high-sensitivity (which must be absent by
// default and present when explicitly included). The closing `#` keeps one token
// from matching as a prefix of another. Numbers follow the same scheme by range:
// 7xxxx normal, 9xxxx high.
//
// High-sensitivity entries are deliberately placed FIRST in every list, so a
// renderer that grabs "the first entry" (e.g. the First 24 Hours checklist's
// meeting point) without filtering is caught.

type Prefix = 'N' | 'H';
const tok = (p: Prefix, name: string) => `#${p}_${name}#`;
const lvl = (p: Prefix): SensitivityLevel => (p === 'H' ? 'high' : 'normal');
const num = (p: Prefix, n: number) => (p === 'H' ? 90000 : 70000) + n;

const contact = (p: Prefix, i: number, notify: boolean): Required<Contact> => ({
  id: `contact-${p}${i}`, name: tok(p, `contact${i}_name`), relationship: tok(p, `contact${i}_relationship`),
  phone: tok(p, `contact${i}_phone`), email: tok(p, `contact${i}_email`), notes: tok(p, `contact${i}_notes`),
  notifyBeforeSocial: notify, order: i, sensitivity: lvl(p),
});

const primaryEmail = (p: Prefix): Required<PrimaryEmail> => ({
  id: `email-${p}`, email: tok(p, 'email_email'), provider: tok(p, 'email_provider'), notes: tok(p, 'email_notes'), sensitivity: lvl(p),
});
const device = (p: Prefix): Required<Device> => ({
  id: `device-${p}`, type: tok(p, 'device_type'), name: tok(p, 'device_name'), retentionNotes: tok(p, 'device_retentionNotes'),
  intendedRecipient: tok(p, 'device_intendedRecipient'), disposalInstructions: tok(p, 'device_disposalInstructions'),
  requiresDataWipe: true, sensitivity: lvl(p),
});
const network = (p: Prefix): Required<NetworkInfrastructure> => ({
  id: `network-${p}`, routerModemModel: tok(p, 'network_routerModemModel'), wifiNetworkName: tok(p, 'network_wifiNetworkName'),
  wifiCredentialsLocation: tok(p, 'network_wifiCredentialsLocation'), adminPanelUrl: tok(p, 'network_adminPanelUrl'),
  adminCredentialsLocation: tok(p, 'network_adminCredentialsLocation'), restartProcedures: tok(p, 'network_restartProcedures'),
  technicalSupportContact: tok(p, 'network_technicalSupportContact'), notes: tok(p, 'network_notes'), sensitivity: lvl(p),
});
const iot = (p: Prefix): Required<IoTDevice> => ({
  id: `iot-${p}`, deviceType: tok(p, 'iot_deviceType'), name: tok(p, 'iot_name'), hubController: tok(p, 'iot_hubController'),
  credentialsLocation: tok(p, 'iot_credentialsLocation'), recipientDisposition: tok(p, 'iot_recipientDisposition'),
  notes: tok(p, 'iot_notes'), sensitivity: lvl(p),
});

const subscription = (p: Prefix): Required<Subscription> => ({
  id: `sub-${p}`, name: tok(p, 'sub_name'), type: tok(p, 'sub_type'), status: 'cancel', notes: tok(p, 'sub_notes'),
  autoPayEnabled: true, contractEndDate: tok(p, 'sub_contractEndDate'), cancellationNoticeDays: num(p, 2),
  paymentMethod: tok(p, 'sub_paymentMethod'), monthlyFee: tok(p, 'sub_monthlyFee'), sensitivity: lvl(p),
});
const cloud = (p: Prefix, billingWarning: boolean): Required<CloudService> => ({
  id: `cloud-${p}`, name: tok(p, 'cloud_name'), provider: tok(p, 'cloud_provider'), status: 'review', billingWarning,
  notes: tok(p, 'cloud_notes'), autoPayEnabled: true, sensitivity: lvl(p),
});
const domain = (p: Prefix): Required<Domain> => ({
  id: `domain-${p}`, name: tok(p, 'domain_name'), registrar: tok(p, 'domain_registrar'),
  expirationDate: tok(p, 'domain_expirationDate'), notes: tok(p, 'domain_notes'), sensitivity: lvl(p),
});
const hosting = (p: Prefix): Required<HostingAccount> => ({
  id: `hosting-${p}`, provider: tok(p, 'hosting_provider'), accountName: tok(p, 'hosting_accountName'),
  renewalDate: tok(p, 'hosting_renewalDate'), notes: tok(p, 'hosting_notes'), sensitivity: lvl(p),
});
const social = (p: Prefix): Required<SocialMediaAccount> => ({
  id: `social-${p}`, platform: tok(p, 'social_platform'), username: tok(p, 'social_username'), status: 'keep',
  disposition: 'export_first', exportInstructions: tok(p, 'social_exportInstructions'), notes: tok(p, 'social_notes'), sensitivity: lvl(p),
});

const phoneInternet = (p: Prefix): Required<PhoneInternetAccount> => ({
  id: `phone-${p}`, status: 'transfer', sensitivity: lvl(p), autoPayEnabled: true,
  provider: tok(p, 'phone_provider'),
  type: tok(p, 'phone_type'),
  phoneNumber: tok(p, 'phone_phoneNumber'),
  accountNumber: tok(p, 'phone_accountNumber'),
  contactInfo: tok(p, 'phone_contactInfo'),
  beforeCancelling: tok(p, 'phone_beforeCancelling'),
  monthlyFee: tok(p, 'phone_monthlyFee'),
  paymentMethod: tok(p, 'phone_paymentMethod'),
  notes: tok(p, 'phone_notes'),
});
const household = (p: Prefix): Required<HouseholdService> => ({
  id: `household-${p}`, status: 'transfer', sensitivity: lvl(p), autoPayEnabled: true,
  provider: tok(p, 'household_provider'),
  type: tok(p, 'household_type'),
  accountNumber: tok(p, 'household_accountNumber'),
  contactInfo: tok(p, 'household_contactInfo'),
  serviceAddress: tok(p, 'household_serviceAddress'),
  monthlyFee: tok(p, 'household_monthlyFee'),
  paymentMethod: tok(p, 'household_paymentMethod'),
  notes: tok(p, 'household_notes'),
});
const membership = (p: Prefix): Required<Membership> => ({
  id: `membership-${p}`, status: 'transfer', sensitivity: lvl(p), autoPayEnabled: true,
  name: tok(p, 'membership_name'),
  type: tok(p, 'membership_type'),
  memberNumber: tok(p, 'membership_memberNumber'),
  pointsBalance: tok(p, 'membership_pointsBalance'),
  expirationDate: tok(p, 'membership_expirationDate'),
  contactInfo: tok(p, 'membership_contactInfo'),
  fee: tok(p, 'membership_fee'),
  paymentMethod: tok(p, 'membership_paymentMethod'),
  notes: tok(p, 'membership_notes'),
});
const online = (p: Prefix): Required<OnlineAccount> => ({
  id: `online-${p}`, status: 'transfer', sensitivity: lvl(p),
  name: tok(p, 'online_name'),
  type: tok(p, 'online_type'),
  website: tok(p, 'online_website'),
  username: tok(p, 'online_username'),
  notes: tok(p, 'online_notes'),
});

const attachment = (p: Prefix): Required<DocumentAttachment> => ({
  filename: tok(p, 'doc_attachment_filename'), mimeType: 'application/pdf', size: 2048, data: 'AAAA',
});
const document = (p: Prefix): Required<Document> => ({
  id: `doc-${p}`, title: tok(p, 'doc_title'), locationType: 'both', location: tok(p, 'doc_location'),
  details: tok(p, 'doc_details'), notes: tok(p, 'doc_notes'), sensitivity: lvl(p), attachments: [attachment(p)],
});

const meeting = (p: Prefix): Required<MeetingLocation> => ({
  id: `meet-${p}`, name: tok(p, 'meet_name'), address: tok(p, 'meet_address'), notes: tok(p, 'meet_notes'), sensitivity: lvl(p),
});
const emergencyContact = (p: Prefix): Required<EmergencyContact> => ({
  id: `ec-${p}`, name: tok(p, 'emergencyContact_name'), relationship: tok(p, 'emergencyContact_relationship'),
  phone: tok(p, 'emergencyContact_phone'), notes: tok(p, 'emergencyContact_notes'), sensitivity: lvl(p),
});
const grab = (p: Prefix): Required<GrabListItem> => ({
  id: `grab-${p}`, item: tok(p, 'grab_item'), location: tok(p, 'grab_location'), priority: num(p, 1), sensitivity: lvl(p),
});

const estateContact = (p: Prefix): Required<EstateContact> => ({
  id: `estate-${p}`, type: 'new', existingContactId: '', name: tok(p, 'estate_name'), relationship: tok(p, 'estate_relationship'),
  phone: tok(p, 'estate_phone'), email: tok(p, 'estate_email'), address: tok(p, 'estate_address'), notes: tok(p, 'estate_notes'),
  sensitivity: lvl(p),
});
const beneficiary = (p: Prefix, contactId: string): Required<Beneficiary> => ({
  id: `ben-${p}-${contactId}`, contactId, percentage: num(p, 3), specificItems: tok(p, `ben_${contactId}_specificItems`),
  notes: tok(p, `ben_${contactId}_notes`),
});
// Assets render their distribution by inputMode (matching the UI), so each asset
// only populates the fields its own mode shows.
const structuredAsset = (p: Prefix, beneficiaries: Required<Beneficiary>[]): Required<Asset> => ({
  id: `asset-structured-${p}`, name: tok(p, 'assetS_name'), type: tok(p, 'assetS_type'), inputMode: 'structured',
  simpleDistribution: '', beneficiaries, location: tok(p, 'assetS_location'), estimatedValue: tok(p, 'assetS_estimatedValue'),
  notes: tok(p, 'assetS_notes'), sensitivity: lvl(p),
});
const simpleAsset = (p: Prefix): Required<Asset> => ({
  id: `asset-simple-${p}`, name: tok(p, 'assetP_name'), type: tok(p, 'assetP_type'), inputMode: 'simple',
  simpleDistribution: tok(p, 'assetP_simpleDistribution'), beneficiaries: [], location: tok(p, 'assetP_location'),
  estimatedValue: tok(p, 'assetP_estimatedValue'), notes: tok(p, 'assetP_notes'), sensitivity: lvl(p),
});

const bank = (p: Prefix): Required<BankAccount> => ({
  id: `bank-${p}`, institution: tok(p, 'bank_institution'), accountType: tok(p, 'bank_accountType'),
  accountNumber: tok(p, 'bank_accountNumber'), routingNumber: tok(p, 'bank_routingNumber'),
  contactInfo: tok(p, 'bank_contactInfo'), notes: tok(p, 'bank_notes'), sensitivity: lvl(p),
});
const investment = (p: Prefix): Required<Investment> => ({
  id: `inv-${p}`, type: tok(p, 'inv_type'), institution: tok(p, 'inv_institution'), accountNumber: tok(p, 'inv_accountNumber'),
  estimatedValue: tok(p, 'inv_estimatedValue'), beneficiaries: tok(p, 'inv_beneficiaries'), notes: tok(p, 'inv_notes'), sensitivity: lvl(p),
});
const retirement = (p: Prefix): Required<RetirementAccount> => ({
  id: `ret-${p}`, type: tok(p, 'ret_type'), institution: tok(p, 'ret_institution'), accountNumber: tok(p, 'ret_accountNumber'),
  estimatedValue: tok(p, 'ret_estimatedValue'), beneficiaries: tok(p, 'ret_beneficiaries'), notes: tok(p, 'ret_notes'), sensitivity: lvl(p),
});
const insurance = (p: Prefix): Required<InsurancePolicy> => ({
  id: `ins-${p}`, type: tok(p, 'ins_type'), provider: tok(p, 'ins_provider'), policyNumber: tok(p, 'ins_policyNumber'),
  coverageAmount: tok(p, 'ins_coverageAmount'), beneficiaries: tok(p, 'ins_beneficiaries'), notes: tok(p, 'ins_notes'), sensitivity: lvl(p),
});
const loan = (p: Prefix): Required<LoanDebt> => ({
  id: `loan-${p}`, type: tok(p, 'loan_type'), lender: tok(p, 'loan_lender'), accountNumber: tok(p, 'loan_accountNumber'),
  balance: tok(p, 'loan_balance'), paymentDetails: tok(p, 'loan_paymentDetails'), coSigners: tok(p, 'loan_coSigners'),
  notes: tok(p, 'loan_notes'), sensitivity: lvl(p),
});
const card = (p: Prefix): Required<CreditCard> => ({
  id: `card-${p}`, issuer: tok(p, 'card_issuer'), lastFourDigits: tok(p, 'card_lastFourDigits'), creditLimit: tok(p, 'card_creditLimit'),
  paymentInfo: tok(p, 'card_paymentInfo'), notes: tok(p, 'card_notes'), sensitivity: lvl(p),
});
const safeDeposit = (p: Prefix): Required<SafeDepositBox> => ({
  id: `sdb-${p}`, bankLocation: tok(p, 'sdb_bankLocation'), boxNumber: tok(p, 'sdb_boxNumber'), keyLocation: tok(p, 'sdb_keyLocation'),
  contents: tok(p, 'sdb_contents'), notes: tok(p, 'sdb_notes'), sensitivity: lvl(p),
});
const advisor = (p: Prefix): Required<FinancialAdvisor> => ({
  id: `adv-${p}`, name: tok(p, 'adv_name'), company: tok(p, 'adv_company'), phone: tok(p, 'adv_phone'), email: tok(p, 'adv_email'),
  servicesProvided: tok(p, 'adv_servicesProvided'), notes: tok(p, 'adv_notes'), sensitivity: lvl(p),
});
const accountant = (p: Prefix): Required<Accountant> => ({
  id: `acct-${p}`, name: tok(p, 'acct_name'), company: tok(p, 'acct_company'), phone: tok(p, 'acct_phone'), email: tok(p, 'acct_email'),
  hasTaxHistoryAccess: true, yearsServiced: tok(p, 'acct_yearsServiced'), servicesProvided: tok(p, 'acct_servicesProvided'),
  notes: tok(p, 'acct_notes'), sensitivity: lvl(p),
});
const residual = (p: Prefix): Required<ResidualIncome> => ({
  id: `res-${p}`, sourceName: tok(p, 'res_sourceName'), platformPublisher: tok(p, 'res_platformPublisher'),
  paymentFrequency: tok(p, 'res_paymentFrequency'), contactInfo: tok(p, 'res_contactInfo'), accessDetails: tok(p, 'res_accessDetails'),
  notes: tok(p, 'res_notes'), sensitivity: lvl(p),
});
const crypto_ = (p: Prefix): Required<CryptoCurrency> => ({
  id: `crypto-${p}`, currencyType: tok(p, 'crypto_currencyType'),
  exchangeWalletProvider: tok(p, 'crypto_exchangeWalletProvider'), accessInstructions: tok(p, 'crypto_accessInstructions'),
  trustedContact: tok(p, 'crypto_trustedContact'), notes: tok(p, 'crypto_notes'), sensitivity: lvl(p),
});
const tax = (p: Prefix): Required<TaxDocument> => ({
  id: `tax-${p}`, year: tok(p, 'tax_year'), location: tok(p, 'tax_location'), preparerName: tok(p, 'tax_preparerName'),
  preparerContact: tok(p, 'tax_preparerContact'), notes: tok(p, 'tax_notes'), sensitivity: lvl(p),
});

const note = (p: Prefix): Required<Note> => ({
  id: `note-${p}`, title: tok(p, 'note_title'), content: tok(p, 'note_content'), category: tok(p, 'note_category'),
  dateCreated: '2026-01-01', dateModified: '2026-01-02', isPinned: p === 'H', color: 'yellow', sensitivity: lvl(p),
});
const homeItem = (p: Prefix): Required<HomeItem> => ({
  id: `home-${p}`, title: tok(p, 'home_title'), notes: tok(p, 'home_notes'), dateCreated: '2026-01-01', dateModified: '2026-01-02', sensitivity: lvl(p),
});

const safe = (p: Prefix): Required<Safe> => ({
  id: `safe-${p}`, location: tok(p, 'safe_location'), combinationAccessMethod: tok(p, 'safe_combinationAccessMethod'),
  contents: tok(p, 'safe_contents'), notes: tok(p, 'safe_notes'), sensitivity: lvl(p),
});
const cabinet = (p: Prefix): Required<Cabinet> => ({
  id: `cab-${p}`, type: tok(p, 'cab_type'), location: tok(p, 'cab_location'), keyLocation: tok(p, 'cab_keyLocation'),
  contents: tok(p, 'cab_contents'), notes: tok(p, 'cab_notes'), sensitivity: lvl(p),
});
const securitySystem = (p: Prefix): Required<SecuritySystem> => ({
  id: `sys-${p}`, systemType: tok(p, 'sys_systemType'), provider: tok(p, 'sys_provider'), code: tok(p, 'sys_code'),
  resetInstructions: tok(p, 'sys_resetInstructions'), notes: tok(p, 'sys_notes'), sensitivity: lvl(p),
});
const key = (p: Prefix): Required<Key> => ({
  id: `key-${p}`, keyType: tok(p, 'key_keyType'),
  location: tok(p, 'key_location'), opensWhat: tok(p, 'key_opensWhat'),
  notes: tok(p, 'key_notes'), sensitivity: lvl(p),
});
const securityQuestion = (p: Prefix): Required<SecurityQuestion> => ({
  id: `sq-${p}`, question: tok(p, 'sq_question'), answer: tok(p, 'sq_answer'), notes: tok(p, 'sq_notes'), sensitivity: lvl(p),
});

// `standalone` sets the sensitivity of the section-level free-text fields (which
// have one value each, so the two directions need two fixture variants).
function buildFullPlan(standalone: Prefix): Required<Plan> {
  const s = standalone;
  const normalEstate = estateContact('N');
  const highEstate = estateContact('H');
  const normalContact = contact('N', 1, false);

  const access: Required<AccessInfo> = {
    primaryEmails: [primaryEmail('H'), primaryEmail('N')],
    passwordManagerNotes: tok(s, 'passwordManagerNotes'), passwordManagerNotesSensitivity: lvl(s),
    twoFANotes: tok(s, 'twoFANotes'), twoFANotesSensitivity: lvl(s),
    devices: [device('H'), device('N')],
    networkInfrastructure: [network('H'), network('N')],
    iotDevices: [iot('H'), iot('N')],
  };
  const accounts: Required<AccountsInfo> = {
    phoneInternet: [phoneInternet('H'), phoneInternet('N')],
    householdServices: [household('H'), household('N')],
    memberships: [membership('H'), membership('N')],
    onlineAccounts: [online('H'), online('N')],
    subscriptions: [subscription('H'), subscription('N')],
    // The normal cloud service is deliberately NOT flagged billingWarning: the old
    // PDF only printed flagged ones.
    cloudServices: [cloud('H', true), cloud('N', false)],
    domains: [domain('H'), domain('N')],
    hosting: [hosting('H'), hosting('N')],
    socialMedia: [social('H'), social('N')],
  };
  const emergency: Required<EmergencyInfo> = {
    meetingLocations: [meeting('H'), meeting('N')],
    utilityShutoffNotes: tok(s, 'utilityShutoffNotes'), utilityShutoffNotesSensitivity: lvl(s),
    emergencyContacts: [emergencyContact('H'), emergencyContact('N')],
    grabList: [grab('H'), grab('N')],
    generalNotes: tok(s, 'emergency_generalNotes'), generalNotesSensitivity: lvl(s),
  };
  const willTestaments: Required<WillTestamentsInfo> = {
    sensitivity: 'normal',
    // Key documents/people have no per-field sensitivity control — always printed.
    willLocation: tok('N', 'will_willLocation'), trustLocation: tok('N', 'will_trustLocation'),
    executor: tok('N', 'will_executor'), executorContact: tok('N', 'will_executorContact'),
    attorney: tok('N', 'will_attorney'), attorneyContact: tok('N', 'will_attorneyContact'),
    accountant: tok('N', 'will_accountant'), accountantContact: tok('N', 'will_accountantContact'),
    estateContacts: [highEstate, normalEstate],
    assets: [
      structuredAsset('H', [beneficiary('H', highEstate.id)]),
      structuredAsset('N', [beneficiary('N', normalEstate.id), beneficiary('N', normalContact.id)]),
      simpleAsset('N'),
    ],
    funeralPreferences: tok(s, 'will_funeralPreferences'), funeralPreferencesSensitivity: lvl(s),
    specialInstructions: tok(s, 'will_specialInstructions'), specialInstructionsSensitivity: lvl(s),
    generalNotes: tok(s, 'will_generalNotes'), generalNotesSensitivity: lvl(s),
  };
  const financial: Required<FinancialInfo> = {
    bankAccounts: [bank('H'), bank('N')],
    investments: [investment('H'), investment('N')],
    retirementAccounts: [retirement('H'), retirement('N')],
    insurancePolicies: [insurance('H'), insurance('N')],
    loansDebts: [loan('H'), loan('N')],
    creditCards: [card('H'), card('N')],
    safeDepositBoxes: [safeDeposit('H'), safeDeposit('N')],
    financialAdvisors: [advisor('H'), advisor('N')],
    accountants: [accountant('H'), accountant('N')],
    residualIncome: [residual('H'), residual('N')],
    cryptocurrency: [crypto_('H'), crypto_('N')],
    taxDocuments: [tax('H'), tax('N')],
  };
  const physicalSecurity: Required<PhysicalSecurityInfo> = {
    safes: [safe('H'), safe('N')],
    cabinets: [cabinet('H'), cabinet('N')],
    securitySystems: [securitySystem('H'), securitySystem('N')],
    keys: [key('H'), key('N')],
  };
  const securityRecovery: Required<SecurityRecoveryInfo> = {
    securityQuestions: [securityQuestion('H'), securityQuestion('N')],
    backupCodes: tok(s, 'backupCodes'), backupCodesSensitivity: lvl(s),
    recoveryNotes: tok(s, 'recoveryNotes'), recoveryNotesSensitivity: lvl(s),
  };

  return {
    id: 'plan-1',
    title: tok('N', 'plan_title'),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    isEncrypted: true,
    preferences: { showEncryptionWarning: true, autoLockMinutes: 15, auditLogRetention: 'all' },
    // The normal contact is deliberately NOT flagged notifyBeforeSocial: the old
    // PDF only printed flagged ones.
    contacts: [contact('H', 0, true), normalContact, contact('N', 2, true)],
    notificationPlan: { orderedContactIds: [], socialMediaDrafts: [], privateMessageDraft: '' },
    access, accounts,
    documents: [document('H'), document('N')],
    physicalSecurity, emergency, securityRecovery, willTestaments, financial,
    notes: [note('H'), note('N')],
    home: [homeItem('H'), homeItem('N')],
    auditLogs: [],
    lastPdfExport: '2026-01-03T00:00:00.000Z',
  };
}

// Keys that are structural, bookkeeping, or enum/boolean values rather than
// free text a reader needs. Enums and booleans are asserted separately below as
// human-readable labels. `notificationPlan` has no UI anywhere in the app (only
// demo data populates it), so there is nothing a user could have entered.
const SKIPPED_KEYS = new Set([
  'id', 'createdAt', 'updatedAt', 'isEncrypted', 'preferences', 'auditLogs', 'notificationPlan', 'lastPdfExport',
  'dateCreated', 'dateModified', 'color', 'order', 'sensitivity', 'existingContactId', 'contactId', 'inputMode',
  'mimeType', 'data', 'size', 'status', 'disposition', 'locationType',
]);

interface Leaf { path: string; value: string; high: boolean }

function collectLeaves(value: unknown, path: string, out: Leaf[]) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => collectLeaves(v, `${path}[${i}]`, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (SKIPPED_KEYS.has(k) || k.endsWith('Sensitivity')) continue;
      // EstateContact.type is an enum ('new' | 'existing'); other `type` fields are free text.
      if (k === 'type' && /estateContacts\[\d+\]$/.test(path)) continue;
      collectLeaves(v, path ? `${path}.${k}` : k, out);
    }
  } else if (typeof value === 'string' && value !== '') {
    out.push({ path, value, high: value.startsWith('#H_') });
  } else if (typeof value === 'number') {
    out.push({ path, value: String(value), high: value >= 90000 });
  }
}

const INCLUDE_ALL: HighSensitivityInclusions = Object.fromEntries(EXPORT_SECTIONS.map(section => [section, true]));

// `contacts[0].name` -> 'contacts'; `financial.bankAccounts[0].notes` -> 'financial'.
const sectionOf = (path: string) => path.split(/[.[]/)[0] as ExportSection;
// The entry (or standalone field) a leaf belongs to: everything up to the first
// list index, e.g. `willTestaments.assets[0].beneficiaries[0].notes` -> `willTestaments.assets[0]`.
const rootOf = (path: string) => path.match(/^[^[]*\[\d+\]/)?.[0] ?? path;

function leavesOf(plan: Plan): Leaf[] {
  const out: Leaf[] = [];
  collectLeaves(plan, '', out);
  return out;
}

describe.each([
  ['normal', 'N' as Prefix],
  ['high', 'H' as Prefix],
])('PDF schema completeness (standalone fields %s-sensitivity)', (_label, standalone) => {
  const plan = buildFullPlan(standalone);
  const leaves = leavesOf(plan);

  it('fixture sanity: exercises both normal and high content', () => {
    expect(leaves.filter(l => !l.high).length).toBeGreaterThan(100);
    expect(leaves.filter(l => l.high).length).toBeGreaterThan(100);
  });

  it('by default, renders every normal-sensitivity field', () => {
    const text = pdfText(buildPDF(plan));
    const missing = leaves.filter(l => !l.high && !text.includes(l.value)).map(l => l.path);
    expect(missing).toEqual([]);
  });

  it('by default, renders no high-sensitivity field anywhere (including the First 24 Hours checklist)', () => {
    const text = pdfText(buildPDF(plan));
    const leaked = leaves.filter(l => l.high && text.includes(l.value)).map(l => l.path);
    expect(leaked).toEqual([]);
  });

  it('when high-sensitivity content is included, renders every field', () => {
    const text = pdfText(buildPDF(plan, INCLUDE_ALL));
    const missing = leaves.filter(l => !text.includes(l.value)).map(l => l.path);
    expect(missing).toEqual([]);
  });

  it('every high-sensitivity leaf belongs to a known export section', () => {
    const unknown = leaves.filter(l => l.high && !(EXPORT_SECTIONS as readonly string[]).includes(sectionOf(l.path)));
    expect(unknown.map(l => l.path)).toEqual([]);
  });

  it.each(EXPORT_SECTIONS.map(section => [section]))(
    'including only %s reveals exactly that section\'s high-sensitivity content',
    (section) => {
      const text = pdfText(buildPDF(plan, { [section]: true }));
      const wrong = leaves
        .filter(l => l.high)
        .filter(l => text.includes(l.value) !== (sectionOf(l.path) === section))
        .map(l => `${text.includes(l.value) ? 'leaked' : 'missing'}: ${l.path}`);
      expect(wrong).toEqual([]);
      const missingNormal = leaves.filter(l => !l.high && !text.includes(l.value)).map(l => l.path);
      expect(missingNormal).toEqual([]);
    },
  );

  it('countHighSensitivity matches the number of high entries/fields per section in the fixture', () => {
    const expected = Object.fromEntries(EXPORT_SECTIONS.map(section => [section, 0])) as Record<ExportSection, number>;
    for (const root of new Set(leaves.filter(l => l.high).map(l => rootOf(l.path)))) {
      expected[sectionOf(root)] += 1;
    }
    expect(countHighSensitivity(plan)).toEqual(expected);
    for (const section of EXPORT_SECTIONS) expect(expected[section]).toBeGreaterThan(0);
  });
});

describe('PDF enum and boolean fields render as readable labels', () => {
  const text = pdfText(buildPDF(buildFullPlan('N'), INCLUDE_ALL));

  it.each([
    ['Contact.notifyBeforeSocial', 'Notify privately before any public announcement'],
    ['Device.requiresDataWipe', 'Requires data wipe before disposal'],
    ['Subscription.status', 'Status: Cancel'],
    ['ServiceStatus transfer', 'Status: Transfer'],
    ['CloudService.status', 'Status: Review'],
    ['SocialMediaAccount.status', 'Status: Keep'],
    ['Subscription/CloudService.autoPayEnabled', 'Auto-pay: Yes'],
    ['CloudService.billingWarning', 'Billing risk: charges continue until cancelled'],
    ['SocialMediaAccount.disposition', 'Wishes: Export data first, then close'],
    ['Document.locationType', 'Type: Physical & digital'],
    ['Accountant.hasTaxHistoryAccess', 'Has access to tax history: Yes'],
  ])('%s', (_field, label) => {
    expect(text).toContain(label);
  });
});
