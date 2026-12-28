export type SensitivityLevel = 'normal' | 'high';

export type AccountStatus = 'keep' | 'cancel' | 'review';

// Used by the account groups added after 1.4.0. The older groups keep AccountStatus, because
// 1.4.0 has no label for 'transfer' and would leave the status out of its PDF.
export type ServiceStatus = AccountStatus | 'transfer';

export type LocationType = 'physical' | 'digital' | 'both';

export type SocialMediaDisposition = 'keep' | 'close' | 'export_first' | 'memorialize';

export interface AuditLog {
  id: string;
  action: string;
  details: string;
  timestamp: string;
  changes?: string[];
}

export interface Contact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email: string;
  notes: string;
  notifyBeforeSocial: boolean;
  order: number;
  sensitivity?: SensitivityLevel;
}

export interface NotificationPlan {
  orderedContactIds: string[];
  socialMediaDrafts: string[];
  privateMessageDraft: string;
}

export interface PrimaryEmail {
  id: string;
  email: string;
  provider: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Device {
  id: string;
  type: string;
  name: string;
  retentionNotes: string;
  intendedRecipient?: string;
  disposalInstructions?: string;
  requiresDataWipe?: boolean;
  sensitivity?: SensitivityLevel;
}

export interface NetworkInfrastructure {
  id: string;
  routerModemModel?: string;
  wifiNetworkName?: string;
  wifiCredentialsLocation?: string;
  adminPanelUrl?: string;
  adminCredentialsLocation?: string;
  restartProcedures?: string;
  technicalSupportContact?: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface IoTDevice {
  id: string;
  deviceType?: string;
  name: string;
  hubController?: string;
  credentialsLocation?: string;
  recipientDisposition?: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface AccessInfo {
  primaryEmails: PrimaryEmail[];
  passwordManagerNotes: string;
  passwordManagerNotesSensitivity: SensitivityLevel;
  twoFANotes: string;
  twoFANotesSensitivity: SensitivityLevel;
  devices: Device[];
  networkInfrastructure: NetworkInfrastructure[];
  iotDevices: IoTDevice[];
}

export interface Subscription {
  id: string;
  name: string;
  type: string;
  status: AccountStatus;
  notes: string;
  autoPayEnabled?: boolean;
  contractEndDate?: string;
  cancellationNoticeDays?: number;
  paymentMethod?: string;
  monthlyFee?: string;
  sensitivity?: SensitivityLevel;
}

export interface CloudService {
  id: string;
  name: string;
  provider: string;
  status: AccountStatus;
  billingWarning: boolean;
  notes: string;
  autoPayEnabled?: boolean;
  sensitivity?: SensitivityLevel;
}

export interface SocialMediaAccount {
  id: string;
  platform: string;
  username: string;
  status?: AccountStatus;
  disposition: SocialMediaDisposition;
  exportInstructions: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Domain {
  id: string;
  name: string;
  registrar: string;
  expirationDate: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface HostingAccount {
  id: string;
  provider: string;
  accountName: string;
  renewalDate: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface PhoneInternetAccount {
  id: string;
  provider: string;
  type: string;
  phoneNumber: string;
  accountNumber: string;
  contactInfo: string;
  status: ServiceStatus;
  // What has to happen first, e.g. moving the accounts that text login codes to this number.
  beforeCancelling: string;
  monthlyFee: string;
  paymentMethod: string;
  autoPayEnabled?: boolean;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface HouseholdService {
  id: string;
  provider: string;
  type: string;
  accountNumber: string;
  contactInfo: string;
  serviceAddress: string;
  status: ServiceStatus;
  monthlyFee: string;
  paymentMethod: string;
  autoPayEnabled?: boolean;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Membership {
  id: string;
  name: string;
  type: string;
  memberNumber: string;
  pointsBalance: string;
  expirationDate: string;
  contactInfo: string;
  status: ServiceStatus;
  fee: string;
  paymentMethod: string;
  autoPayEnabled?: boolean;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface OnlineAccount {
  id: string;
  name: string;
  type: string;
  website: string;
  username: string;
  status: ServiceStatus;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface AccountsInfo {
  phoneInternet: PhoneInternetAccount[];
  householdServices: HouseholdService[];
  memberships: Membership[];
  onlineAccounts: OnlineAccount[];
  subscriptions: Subscription[];
  cloudServices: CloudService[];
  domains: Domain[];
  hosting: HostingAccount[];
  socialMedia: SocialMediaAccount[];
}

// An embedded copy of the actual file (PDF, image, Word doc, etc.), stored as base64
// inside the same encrypted vault.enc blob as everything else — no new storage
// location, no new encryption path. `size` is the original file's byte size, kept
// alongside the base64 `data` so size caps and UI display don't need to decode it.
export interface DocumentAttachment {
  filename: string;
  mimeType: string;
  size: number;
  data: string;
}

export interface Document {
  id: string;
  title: string;
  locationType: LocationType;
  location: string;
  details: string;
  notes: string;
  sensitivity: SensitivityLevel;
  attachments?: DocumentAttachment[];
}

export interface MeetingLocation {
  id: string;
  name: string;
  address: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface EmergencyContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface GrabListItem {
  id: string;
  item: string;
  location: string;
  priority: number;
  sensitivity?: SensitivityLevel;
}

export interface EmergencyInfo {
  meetingLocations: MeetingLocation[];
  utilityShutoffNotes: string;
  utilityShutoffNotesSensitivity: SensitivityLevel;
  emergencyContacts: EmergencyContact[];
  grabList: GrabListItem[];
  generalNotes: string;
  generalNotesSensitivity: SensitivityLevel;
}

export type EstateContactType = 'existing' | 'new';

export interface EstateContact {
  id: string;
  type: EstateContactType;
  existingContactId?: string;
  name: string;
  relationship: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export type AssetInputMode = 'simple' | 'structured';

export interface Beneficiary {
  id: string;
  contactId: string;
  percentage?: number;
  specificItems?: string;
  notes: string;
}

export interface Asset {
  id: string;
  name: string;
  type: string;
  inputMode: AssetInputMode;
  simpleDistribution: string;
  beneficiaries: Beneficiary[];
  location: string;
  estimatedValue: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface WillTestamentsInfo {
  // Section-wide sensitivity flag, pre-existing (not new to this sub-phase). Sub-phase B
  // will wire this in as the seed default for new estateContacts/assets entries created
  // within this section; it is not consulted at PDF-generation time.
  sensitivity: SensitivityLevel;
  willLocation: string;
  trustLocation: string;
  executor: string;
  executorContact: string;
  attorney: string;
  attorneyContact: string;
  accountant: string;
  accountantContact: string;
  estateContacts: EstateContact[];
  assets: Asset[];
  funeralPreferences: string;
  funeralPreferencesSensitivity: SensitivityLevel;
  specialInstructions: string;
  specialInstructionsSensitivity: SensitivityLevel;
  generalNotes: string;
  generalNotesSensitivity: SensitivityLevel;
}

export interface BankAccount {
  id: string;
  institution: string;
  accountType: string;
  accountNumber: string;
  routingNumber: string;
  contactInfo: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Investment {
  id: string;
  type: string;
  institution: string;
  accountNumber: string;
  estimatedValue: string;
  beneficiaries: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface RetirementAccount {
  id: string;
  type: string;
  institution: string;
  accountNumber: string;
  estimatedValue: string;
  beneficiaries: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface InsurancePolicy {
  id: string;
  type: string;
  provider: string;
  policyNumber: string;
  coverageAmount: string;
  beneficiaries: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface LoanDebt {
  id: string;
  type: string;
  lender: string;
  accountNumber: string;
  balance: string;
  paymentDetails: string;
  coSigners: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface CreditCard {
  id: string;
  issuer: string;
  lastFourDigits: string;
  creditLimit: string;
  paymentInfo: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface SafeDepositBox {
  id: string;
  bankLocation: string;
  boxNumber: string;
  keyLocation: string;
  contents: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface FinancialAdvisor {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  servicesProvided: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Accountant {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  hasTaxHistoryAccess?: boolean;
  yearsServiced?: string;
  servicesProvided: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface ResidualIncome {
  id: string;
  sourceName?: string;
  platformPublisher?: string;
  paymentFrequency?: string;
  contactInfo?: string;
  accessDetails?: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface CryptoCurrency {
  id: string;
  currencyType?: string;
  exchangeWalletProvider?: string;
  accessInstructions?: string;
  trustedContact?: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface TaxDocument {
  id: string;
  year: string;
  location: string;
  preparerName: string;
  preparerContact: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface FinancialInfo {
  bankAccounts: BankAccount[];
  investments: Investment[];
  retirementAccounts: RetirementAccount[];
  insurancePolicies: InsurancePolicy[];
  loansDebts: LoanDebt[];
  creditCards: CreditCard[];
  safeDepositBoxes: SafeDepositBox[];
  financialAdvisors: FinancialAdvisor[];
  accountants: Accountant[];
  residualIncome: ResidualIncome[];
  cryptocurrency: CryptoCurrency[];
  taxDocuments: TaxDocument[];
}

export interface Note {
  id: string;
  title: string;
  content: string;
  category: string;
  dateCreated: string;
  dateModified: string;
  isPinned: boolean;
  color: string;
  sensitivity?: SensitivityLevel;
}

export interface HomeItem {
  id: string;
  title: string;
  notes: string;
  dateCreated: string;
  dateModified: string;
  sensitivity?: SensitivityLevel;
}

export interface Safe {
  id: string;
  location: string;
  combinationAccessMethod?: string;
  contents: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Cabinet {
  id: string;
  type: string;
  location: string;
  keyLocation: string;
  contents: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface SecuritySystem {
  id: string;
  systemType: string;
  provider?: string;
  code: string;
  resetInstructions: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface Key {
  id: string;
  keyType?: string;
  location?: string;
  opensWhat?: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface PhysicalSecurityInfo {
  safes: Safe[];
  cabinets: Cabinet[];
  securitySystems: SecuritySystem[];
  keys?: Key[];
}

export interface SecurityQuestion {
  id: string;
  question?: string;
  answer?: string;
  notes: string;
  sensitivity?: SensitivityLevel;
}

export interface SecurityRecoveryInfo {
  securityQuestions: SecurityQuestion[];
  backupCodes?: string;
  backupCodesSensitivity: SensitivityLevel;
  recoveryNotes?: string;
  recoveryNotesSensitivity: SensitivityLevel;
}

export interface UserPreferences {
  showEncryptionWarning: boolean;
  autoLockMinutes: number;
  auditLogRetention?: 'all' | '30d' | '90d' | '1000';
}

export interface Plan {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  isEncrypted: boolean;
  preferences: UserPreferences;
  contacts: Contact[];
  notificationPlan: NotificationPlan;
  access: AccessInfo;
  accounts: AccountsInfo;
  documents: Document[];
  physicalSecurity: PhysicalSecurityInfo;
  emergency: EmergencyInfo;
  securityRecovery: SecurityRecoveryInfo;
  willTestaments: WillTestamentsInfo;
  financial: FinancialInfo;
  notes: Note[];
  home: HomeItem[];
  auditLogs: AuditLog[];
  // ISO timestamp of the last completed PDF export. Absent on plans created before
  // this field existed and on plans that have never been exported — both cases are
  // treated identically as "never exported" by the dashboard reminder banner.
  lastPdfExport?: string;
}

export interface EncryptedData {
  encrypted: string;
  iv: string;
  salt: string;
  // PBKDF2 rounds; absent in backups made before 1.3.0, which used 100,000.
  iterations?: number;
}
