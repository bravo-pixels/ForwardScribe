import type {
  AccessInfo, AccountsInfo, AccountStatus, Beneficiary, DocumentAttachment, EmergencyInfo, FinancialInfo,
  PhysicalSecurityInfo, Plan, SecurityRecoveryInfo, ServiceStatus, SocialMediaDisposition, WillTestamentsInfo,
} from '~/types';

// What search looks at, for every field in the binder. The types below need an answer for each
// one, so a field added to app/types fails the type check until someone decides: a label makes
// it searchable, and null leaves it out.

export type Translate = (key: string, variables?: Record<string, string | number>) => string;

export interface SearchContext {
  plan: Plan;
  t: Translate;
}

type IsSensitivity<K> = K extends 'sensitivity' | `${string}Sensitivity` ? never : K;
type ItemOf<L> = NonNullable<L> extends (infer I)[] ? I : never;

interface DetailedRule<T, V> {
  // Key of the label shown next to a match, in en.json.
  label: string;
  // Can be found, but the text is never shown in the results.
  secret?: true;
  // For values that aren't stored the way they're shown.
  text?: (value: NonNullable<V>, context: SearchContext) => string;
  // Leaves the field out where the page doesn't use it.
  when?: (item: T) => boolean;
  // For a list inside an entry.
  each?: FieldRules<ItemOf<V>>;
}

export type FieldRule<T, V> = null | string | DetailedRule<T, V>;
export type FieldRules<T> = { [K in Exclude<IsSensitivity<keyof T>, 'id'>]-?: FieldRule<T, T[K]> };

export interface ListRule<I> {
  group: string;
  // The heading the entry has on its page.
  title: (item: I, context: SearchContext) => string | undefined;
  fields: FieldRules<I>;
}

export interface TextRule {
  group: string;
  label: string;
  secret?: true;
}

type SectionRules<S> = {
  [K in IsSensitivity<keyof S>]-?: NonNullable<S[K]> extends (infer I)[] ? ListRule<I> : TextRule;
};

interface PageRule<S> {
  path: string;
  name: string;
  content: S extends (infer I)[] ? ListRule<I> : SectionRules<S>;
}

type PlanRules = { [K in keyof Plan]-?: PageRule<NonNullable<Plan[K]>> | null };

const NOTES = 'contacts.notes';

const STATUS_LABELS: Record<ServiceStatus, string> = {
  keep: 'accounts.fields.statusKeep',
  cancel: 'accounts.fields.statusCancel',
  transfer: 'accounts.fields.statusTransfer',
  review: 'accounts.fields.statusReview',
};
const DISPOSITION_LABELS: Record<SocialMediaDisposition, string> = {
  keep: 'accounts.fields.dispositionKeep',
  close: 'accounts.fields.dispositionClose',
  export_first: 'accounts.fields.dispositionExport',
  memorialize: 'accounts.fields.dispositionMemorialize',
};

const status = {
  label: 'accounts.fields.status',
  text: (value: ServiceStatus | AccountStatus, { t }: SearchContext) => t(STATUS_LABELS[value]),
};
// A ticked checkbox is found by its label.
const checkbox = (label: string) => ({ label, text: (value: boolean, { t }: SearchContext) => (value ? t(label) : '') });

const accounts: SectionRules<AccountsInfo> = {
  phoneInternet: {
    group: 'accounts.phoneInternet',
    title: (item) => item.provider,
    fields: {
      provider: 'accounts.fields.provider',
      type: 'accounts.fields.type',
      phoneNumber: 'accounts.fields.phoneNumber',
      accountNumber: 'accounts.fields.accountNumber',
      contactInfo: 'accounts.fields.contactInfo',
      status,
      beforeCancelling: 'accounts.fields.beforeCancelling',
      monthlyFee: 'accounts.fields.monthlyFee',
      paymentMethod: 'accounts.fields.paymentMethod',
      autoPayEnabled: checkbox('accounts.fields.autoPayEnabled'),
      notes: NOTES,
    },
  },
  householdServices: {
    group: 'accounts.householdServices',
    title: (item) => item.provider,
    fields: {
      provider: 'accounts.fields.provider',
      type: 'accounts.fields.type',
      accountNumber: 'accounts.fields.accountNumber',
      contactInfo: 'accounts.fields.contactInfo',
      serviceAddress: 'accounts.fields.serviceAddress',
      status,
      monthlyFee: 'accounts.fields.typicalMonthlyCost',
      paymentMethod: 'accounts.fields.paymentMethod',
      autoPayEnabled: checkbox('accounts.fields.autoPayEnabled'),
      notes: NOTES,
    },
  },
  memberships: {
    group: 'accounts.memberships',
    title: (item) => item.name,
    fields: {
      name: 'accounts.fields.name',
      type: 'accounts.fields.type',
      memberNumber: 'accounts.fields.memberNumber',
      pointsBalance: 'accounts.fields.pointsBalance',
      expirationDate: 'accounts.fields.expiresOrRenews',
      contactInfo: 'accounts.fields.contactInfo',
      status,
      fee: 'accounts.fields.fee',
      paymentMethod: 'accounts.fields.paymentMethod',
      autoPayEnabled: checkbox('accounts.fields.autoPayEnabled'),
      notes: NOTES,
    },
  },
  onlineAccounts: {
    group: 'accounts.onlineAccounts',
    title: (item) => item.name,
    fields: {
      name: 'accounts.fields.name',
      type: 'accounts.fields.type',
      website: 'accounts.fields.website',
      username: 'accounts.fields.accountUsername',
      status,
      notes: NOTES,
    },
  },
  subscriptions: {
    group: 'accounts.subscriptions',
    title: (item) => item.name,
    fields: {
      name: 'accounts.fields.name',
      type: 'accounts.fields.type',
      status,
      notes: NOTES,
      autoPayEnabled: checkbox('accounts.fields.autoPayEnabled'),
      contractEndDate: 'accounts.fields.contractEndDate',
      cancellationNoticeDays: 'accounts.fields.cancellationNoticeDays',
      paymentMethod: 'accounts.fields.paymentMethod',
      monthlyFee: 'accounts.fields.monthlyFee',
    },
  },
  cloudServices: {
    group: 'accounts.cloudServices',
    title: (item) => item.name,
    fields: {
      name: 'accounts.fields.name',
      provider: 'accounts.fields.provider',
      status,
      billingWarning: checkbox('accounts.fields.highBillRisk'),
      notes: NOTES,
      autoPayEnabled: checkbox('accounts.fields.autoPayEnabled'),
    },
  },
  domains: {
    group: 'accounts.domains',
    title: (item) => item.name,
    fields: {
      name: 'accounts.fields.domainName',
      registrar: 'accounts.fields.registrar',
      expirationDate: 'accounts.fields.expires',
      notes: NOTES,
    },
  },
  hosting: {
    group: 'accounts.hosting',
    title: (item) => item.provider,
    fields: {
      provider: 'accounts.fields.provider',
      accountName: 'accounts.fields.accountName',
      renewalDate: 'accounts.fields.renews',
      notes: NOTES,
    },
  },
  socialMedia: {
    group: 'accounts.socialMedia',
    title: (item) => item.platform,
    fields: {
      platform: 'accounts.fields.platform',
      username: 'accounts.fields.username',
      // Not on the page: only the disposition is.
      status: null,
      disposition: { label: 'accounts.fields.disposition', text: (value, { t }) => t(DISPOSITION_LABELS[value]) },
      exportInstructions: 'accounts.fields.exportInstructions',
      notes: NOTES,
    },
  },
};

const access: SectionRules<AccessInfo> = {
  primaryEmails: {
    group: 'access.primaryEmails',
    title: (item) => item.email,
    fields: { email: 'access.fields.emailAddress', provider: 'access.fields.provider', notes: NOTES },
  },
  passwordManagerNotes: { group: 'access.passwordManager', label: 'access.locationAndAccessInstructions' },
  twoFANotes: { group: 'access.twoFA', label: 'access.recoveryInformation' },
  devices: {
    group: 'access.deviceRetention',
    title: (item) => item.name,
    fields: {
      type: 'access.fields.type',
      name: 'access.fields.deviceName',
      retentionNotes: 'access.fields.retentionNotes',
      intendedRecipient: 'access.fields.intendedRecipient',
      disposalInstructions: 'access.fields.disposalInstructions',
      requiresDataWipe: checkbox('access.requiresDataWipe'),
    },
  },
  networkInfrastructure: {
    group: 'access.networkInfrastructure',
    title: (item) => item.routerModemModel || item.wifiNetworkName,
    fields: {
      routerModemModel: 'access.fields.routerModemModel',
      wifiNetworkName: 'access.fields.wifiNetworkName',
      wifiCredentialsLocation: 'access.fields.wifiCredentialsLocation',
      adminPanelUrl: 'access.fields.adminPanelUrl',
      adminCredentialsLocation: 'access.fields.adminCredentialsLocation',
      restartProcedures: 'access.fields.restartProcedures',
      technicalSupportContact: 'access.fields.technicalSupportContact',
      notes: NOTES,
    },
  },
  iotDevices: {
    group: 'access.iotDevices',
    title: (item) => item.name,
    fields: {
      deviceType: 'access.fields.deviceType',
      name: 'access.fields.deviceName',
      hubController: 'access.fields.hubController',
      credentialsLocation: 'access.fields.credentialsLocation',
      recipientDisposition: 'access.fields.recipientDisposition',
      notes: NOTES,
    },
  },
};

const physicalSecurity: SectionRules<PhysicalSecurityInfo> = {
  safes: {
    group: 'physicalSecurity.safes',
    title: (item) => item.location,
    fields: {
      location: 'physicalSecurity.fields.location',
      combinationAccessMethod: { label: 'physicalSecurity.fields.combinationAccessMethod', secret: true },
      contents: 'physicalSecurity.fields.contents',
      notes: NOTES,
    },
  },
  cabinets: {
    group: 'physicalSecurity.cabinets',
    title: (item) => item.type,
    fields: {
      type: 'physicalSecurity.fields.type',
      location: 'physicalSecurity.fields.location',
      keyLocation: 'physicalSecurity.fields.keyLocation',
      contents: 'physicalSecurity.fields.cabinetContents',
      notes: NOTES,
    },
  },
  securitySystems: {
    group: 'physicalSecurity.securitySystems',
    title: (item) => item.systemType,
    fields: {
      systemType: 'physicalSecurity.fields.systemType',
      // Has no field in the form.
      provider: null,
      code: { label: 'physicalSecurity.fields.code', secret: true },
      resetInstructions: 'physicalSecurity.fields.resetInstructions',
      notes: NOTES,
    },
  },
  keys: {
    group: 'physicalSecurity.keys',
    title: (item) => item.keyType,
    fields: {
      keyType: 'physicalSecurity.fields.keyType',
      location: 'physicalSecurity.fields.keyLocationField',
      opensWhat: 'physicalSecurity.fields.opensWhat',
      notes: NOTES,
    },
  },
};

const securityRecovery: SectionRules<SecurityRecoveryInfo> = {
  securityQuestions: {
    group: 'securityRecovery.securityQuestions',
    title: (item) => item.question,
    fields: {
      question: 'securityRecovery.fields.securityQuestion',
      answer: { label: 'securityRecovery.fields.answer', secret: true },
      notes: NOTES,
    },
  },
  backupCodes: { group: 'securityRecovery.backupCodes', label: 'securityRecovery.backupCodesLabel', secret: true },
  recoveryNotes: { group: 'securityRecovery.recoveryNotes', label: 'securityRecovery.recoveryNotesLabel' },
};

const emergency: SectionRules<EmergencyInfo> = {
  meetingLocations: {
    group: 'emergency.meetingLocations',
    title: (item) => item.name,
    fields: { name: 'emergency.fields.locationName', address: 'emergency.fields.address', notes: NOTES },
  },
  utilityShutoffNotes: { group: 'emergency.utilityShutoffs', label: 'emergency.fields.shutoffLabel' },
  emergencyContacts: {
    group: 'emergency.emergencyContacts',
    title: (item) => item.name,
    fields: {
      name: 'emergency.fields.nameService',
      relationship: 'emergency.fields.typeRelationship',
      phone: 'emergency.fields.phoneNumber',
      notes: NOTES,
    },
  },
  grabList: {
    group: 'emergency.grabList',
    title: (item) => item.item,
    fields: { item: 'emergency.fields.item', location: 'emergency.fields.location', priority: null },
  },
  generalNotes: { group: 'emergency.generalEmergencyNotes', label: 'emergency.generalEmergencyNotes' },
};

const beneficiary: FieldRules<Beneficiary> = {
  contactId: {
    label: 'willTestaments.name',
    text: (id, { plan }) =>
      (plan.willTestaments.estateContacts.find((c) => c.id === id) ?? plan.contacts.find((c) => c.id === id))?.name ?? '',
  },
  percentage: null,
  specificItems: 'willTestaments.specificItems',
  notes: 'willTestaments.beneficiaryNotes',
};

const willDocument = (label: string): TextRule => ({ group: 'willTestaments.keyDocsProfessionals', label });
const willInstruction = (label: string): TextRule => ({ group: 'willTestaments.additionalInstructions', label });

const willTestaments: SectionRules<WillTestamentsInfo> = {
  willLocation: willDocument('willTestaments.willLocation'),
  trustLocation: willDocument('willTestaments.trustLocation'),
  executor: willDocument('willTestaments.executorName'),
  executorContact: willDocument('willTestaments.executorContact'),
  attorney: willDocument('willTestaments.estateAttorney'),
  attorneyContact: willDocument('willTestaments.attorneyContact'),
  accountant: willDocument('willTestaments.accountant'),
  accountantContact: willDocument('willTestaments.accountantContact'),
  estateContacts: {
    group: 'willTestaments.estateContacts',
    title: (item) => item.name,
    fields: {
      type: null,
      existingContactId: null,
      name: 'willTestaments.name',
      relationship: 'willTestaments.relationship',
      phone: 'willTestaments.phone',
      email: 'willTestaments.email',
      address: 'willTestaments.address',
      notes: 'willTestaments.notes',
    },
  },
  assets: {
    group: 'willTestaments.assetsDistribution',
    title: (item) => item.name,
    fields: {
      name: 'willTestaments.assetName',
      type: 'willTestaments.assetType',
      inputMode: null,
      // An asset keeps what was entered the other way, but its page shows only the one in use.
      simpleDistribution: { label: 'willTestaments.distributionInstructions', when: (item) => item.inputMode === 'simple' },
      beneficiaries: { label: 'willTestaments.beneficiaries', when: (item) => item.inputMode !== 'simple', each: beneficiary },
      location: 'willTestaments.location',
      estimatedValue: 'willTestaments.estimatedValue',
      notes: 'willTestaments.additionalNotes',
    },
  },
  funeralPreferences: willInstruction('willTestaments.funeralPreferences'),
  specialInstructions: willInstruction('willTestaments.specialInstructions'),
  generalNotes: willInstruction('willTestaments.generalNotes'),
};

const financial: SectionRules<FinancialInfo> = {
  bankAccounts: {
    group: 'financial.categories.banks',
    title: (item) => item.institution,
    fields: {
      institution: 'financial.fields.institution',
      accountType: 'financial.fields.accountType',
      accountNumber: 'financial.fields.accountNumber',
      routingNumber: 'financial.fields.routingNumber',
      contactInfo: 'financial.fields.contactInfo',
      notes: 'financial.fields.notes',
    },
  },
  investments: {
    group: 'financial.categories.investments',
    title: (item) => item.institution,
    fields: {
      type: 'financial.fields.type',
      institution: 'financial.fields.institution',
      accountNumber: 'financial.fields.accountNumber',
      estimatedValue: 'financial.fields.estimatedValue',
      beneficiaries: 'financial.fields.beneficiaries',
      notes: 'financial.fields.notes',
    },
  },
  retirementAccounts: {
    group: 'financial.categories.retirement',
    title: (item) => item.institution,
    fields: {
      type: 'financial.fields.type',
      institution: 'financial.fields.institution',
      accountNumber: 'financial.fields.accountNumber',
      estimatedValue: 'financial.fields.estimatedValue',
      beneficiaries: 'financial.fields.beneficiaries',
      notes: 'financial.fields.notes',
    },
  },
  insurancePolicies: {
    group: 'financial.categories.insurance',
    title: (item) => item.provider,
    fields: {
      type: 'financial.fields.type',
      provider: 'financial.fields.provider',
      policyNumber: 'financial.fields.policyNumber',
      coverageAmount: 'financial.fields.coverageAmount',
      beneficiaries: 'financial.fields.beneficiaries',
      notes: 'financial.fields.notes',
    },
  },
  loansDebts: {
    group: 'financial.categories.debts',
    title: (item) => item.lender,
    fields: {
      type: 'financial.fields.type',
      lender: 'financial.fields.lender',
      accountNumber: 'financial.fields.accountNumber',
      balance: 'financial.fields.balance',
      paymentDetails: 'financial.fields.paymentDetails',
      coSigners: 'financial.fields.coSigners',
      notes: 'financial.fields.notes',
    },
  },
  creditCards: {
    group: 'financial.categories.cards',
    title: (item) => item.issuer,
    fields: {
      issuer: 'financial.fields.issuer',
      lastFourDigits: 'financial.fields.lastFourDigits',
      creditLimit: 'financial.fields.creditLimit',
      paymentInfo: 'financial.fields.paymentDetails',
      notes: 'financial.fields.notes',
    },
  },
  safeDepositBoxes: {
    group: 'financial.categories.safety',
    title: (item) => item.bankLocation,
    fields: {
      bankLocation: 'financial.fields.bankLocation',
      boxNumber: 'financial.fields.boxNumber',
      keyLocation: 'financial.fields.keyLocation',
      contents: 'financial.fields.contents',
      notes: 'financial.fields.notes',
    },
  },
  financialAdvisors: {
    group: 'financial.categories.advisors',
    title: (item) => item.name,
    fields: {
      name: 'financial.fields.name',
      company: 'financial.fields.company',
      phone: 'financial.fields.phone',
      email: 'financial.fields.email',
      servicesProvided: 'financial.fields.servicesProvided',
      notes: 'financial.fields.notes',
    },
  },
  accountants: {
    group: 'financial.categories.accountants',
    title: (item) => item.name,
    fields: {
      name: 'financial.fields.name',
      company: 'financial.fields.company',
      phone: 'financial.fields.phone',
      email: 'financial.fields.email',
      hasTaxHistoryAccess: checkbox('financial.accountantFields.hasTaxHistoryAccess'),
      yearsServiced: 'financial.accountantFields.yearsServiced',
      servicesProvided: 'financial.fields.servicesProvided',
      notes: 'financial.fields.notes',
    },
  },
  residualIncome: {
    group: 'financial.categories.residual',
    title: (item) => item.sourceName,
    fields: {
      sourceName: 'financial.fields.sourceName',
      platformPublisher: 'financial.fields.platformPublisher',
      paymentFrequency: 'financial.fields.paymentFrequency',
      contactInfo: 'financial.fields.contactInfo',
      accessDetails: { label: 'financial.fields.accessDetails', secret: true },
      notes: 'financial.fields.notes',
    },
  },
  cryptocurrency: {
    group: 'financial.categories.crypto',
    title: (item) => item.currencyType,
    fields: {
      currencyType: 'financial.fields.currencyType',
      exchangeWalletProvider: 'financial.fields.exchangeWalletProvider',
      accessInstructions: { label: 'financial.fields.accessInstructions', secret: true },
      trustedContact: 'financial.fields.trustedContact',
      notes: 'financial.fields.notes',
    },
  },
  taxDocuments: {
    group: 'financial.categories.taxes',
    title: (item, { t }) => `${t('financial.fields.taxYear')} ${item.year}`,
    fields: {
      year: 'financial.fields.taxYear',
      location: 'financial.fields.location',
      preparerName: 'financial.fields.preparerName',
      preparerContact: 'financial.fields.preparerContact',
      notes: 'financial.fields.notes',
    },
  },
};

const attachment: FieldRules<DocumentAttachment> = {
  filename: 'documents.fields.attachments',
  mimeType: null,
  size: null,
  data: null,
};

// In the order of the sidebar.
export const SEARCH_RULES: PlanRules = {
  contacts: {
    path: '/contacts',
    name: 'navigation.contacts',
    content: {
      group: 'contacts.title',
      title: (item) => item.name,
      fields: {
        name: 'contacts.name',
        relationship: 'contacts.relationship',
        phone: 'contacts.phone',
        email: 'contacts.email',
        notes: NOTES,
        notifyBeforeSocial: checkbox('contacts.notifyBeforeSocial'),
        order: null,
      },
    },
  },
  access: { path: '/access', name: 'navigation.access', content: access },
  accounts: { path: '/accounts', name: 'navigation.accounts', content: accounts },
  documents: {
    path: '/documents',
    name: 'navigation.documents',
    content: {
      group: 'documents.title',
      title: (item) => item.title,
      fields: {
        title: 'documents.fields.documentTitle',
        locationType: null,
        location: 'documents.fields.location',
        details: 'documents.fields.details',
        notes: 'documents.fields.notes',
        attachments: { label: 'search.attachedFile', each: attachment },
      },
    },
  },
  home: {
    path: '/home',
    name: 'navigation.home',
    content: {
      group: 'home.title',
      title: (item) => item.title,
      fields: { title: 'home.itemTitle', notes: 'home.itemNotes', dateCreated: null, dateModified: null },
    },
  },
  physicalSecurity: { path: '/physical-security', name: 'navigation.physicalSecurity', content: physicalSecurity },
  securityRecovery: { path: '/security-recovery', name: 'navigation.securityRecovery', content: securityRecovery },
  willTestaments: { path: '/will-testaments', name: 'navigation.willTestaments', content: willTestaments },
  financial: { path: '/financial', name: 'navigation.financial', content: financial },
  emergency: { path: '/emergency', name: 'navigation.emergency', content: emergency },
  notes: {
    path: '/notes',
    name: 'navigation.notes',
    content: {
      group: 'notes.title',
      title: (item) => item.title,
      fields: {
        title: 'notes.noteTitle',
        content: 'notes.content',
        category: 'notes.category',
        dateCreated: null,
        dateModified: null,
        isPinned: null,
        color: null,
      },
    },
  },
  // No page shows the notification plan's drafts, and its order is the contacts' own.
  notificationPlan: null,
  // The Audit Log has its own search.
  auditLogs: null,
  id: null,
  title: null,
  createdAt: null,
  updatedAt: null,
  isEncrypted: null,
  preferences: null,
  lastPdfExport: null,
};
