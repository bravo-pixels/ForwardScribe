import { AppLayout } from '~/components/AppLayout';
import { Card } from '~/components/Card';
import { Button } from '~/components/Button';
import { Modal } from '~/components/Modal';
import { Input } from '~/components/Input';
import { TextArea } from '~/components/TextArea';
import { Select } from '~/components/Select';
import { useSession } from '~/lib/session-context';
import { useLanguage } from '~/lib/language-context';
import { confirmAction } from '~/lib/confirm-action';
import { useModalForm } from '~/hooks/useModalForm';
import { usePlanUpdater } from '~/hooks/usePlanUpdater';
import { DetailRow } from '~/components/DetailRow';
import { ServiceAccountsCard, StatusBadge } from '~/components/ServiceAccountsCard';
import { SensitivitySelect, SensitivityBadge } from '~/components/SensitivityControl';
import type { AccountsInfo, Subscription, CloudService, Domain, HostingAccount, AccountStatus, SocialMediaAccount, SocialMediaDisposition } from '~/types';
import { Edit2, Trash2 } from 'lucide-react';

export default function Accounts() {
  const { plan } = useSession();
  const { t } = useLanguage();
  const { updatePlan } = usePlanUpdater();

  const subForm = useModalForm<Partial<Subscription>>({ name: '', type: '', status: 'review', notes: '', autoPayEnabled: false, contractEndDate: '', cancellationNoticeDays: 0, paymentMethod: '', monthlyFee: '', sensitivity: 'normal' });
  const cloudForm = useModalForm<Partial<CloudService>>({ name: '', provider: '', status: 'review', billingWarning: false, notes: '', autoPayEnabled: false, sensitivity: 'normal' });
  const domainForm = useModalForm<Partial<Domain>>({ name: '', registrar: '', expirationDate: '', notes: '', sensitivity: 'normal' });
  const hostingForm = useModalForm<Partial<HostingAccount>>({ provider: '', accountName: '', renewalDate: '', notes: '', sensitivity: 'normal' });
  const socialForm = useModalForm<Partial<SocialMediaAccount>>({ platform: '', username: '', disposition: 'keep', exportInstructions: '', notes: '', sensitivity: 'normal' });

  const saveList = <K extends keyof AccountsInfo>(key: K) => async (items: AccountsInfo[K], message: string) => {
    if (!plan) return;
    await updatePlan({ ...plan, accounts: { ...plan.accounts, [key]: items } }, message);
  };

  const handleSaveSubscription = async () => {
    if (!plan || !subForm.formData.name) return;

    const updated = subForm.editingItem
      ? plan.accounts.subscriptions.map(s => s.id === subForm.editingItem!.id ? { ...subForm.formData, id: s.id } as Subscription : s)
      : [...plan.accounts.subscriptions, { ...subForm.formData, id: crypto.randomUUID() } as Subscription];

    const updatedPlan = { ...plan, accounts: { ...plan.accounts, subscriptions: updated } };
    await updatePlan(updatedPlan, subForm.editingItem ? t('accounts.subscriptionUpdated') : t('accounts.subscriptionAdded'));
    subForm.closeModal();
  };

  const handleSaveCloud = async () => {
    if (!plan || !cloudForm.formData.name) return;

    const updated = cloudForm.editingItem
      ? plan.accounts.cloudServices.map(c => c.id === cloudForm.editingItem!.id ? { ...cloudForm.formData, id: c.id } as CloudService : c)
      : [...plan.accounts.cloudServices, { ...cloudForm.formData, id: crypto.randomUUID() } as CloudService];

    const updatedPlan = { ...plan, accounts: { ...plan.accounts, cloudServices: updated } };
    await updatePlan(updatedPlan, cloudForm.editingItem ? t('accounts.cloudServiceUpdated') : t('accounts.cloudServiceAdded'));
    cloudForm.closeModal();
  };

  const handleSaveDomain = async () => {
    if (!plan || !domainForm.formData.name) return;

    const updated = domainForm.editingItem
      ? plan.accounts.domains.map(d => d.id === domainForm.editingItem!.id ? { ...domainForm.formData, id: d.id } as Domain : d)
      : [...plan.accounts.domains, { ...domainForm.formData, id: crypto.randomUUID() } as Domain];

    const updatedPlan = { ...plan, accounts: { ...plan.accounts, domains: updated } };
    await updatePlan(updatedPlan, domainForm.editingItem ? t('accounts.domainUpdated') : t('accounts.domainAdded'));
    domainForm.closeModal();
  };

  const handleSaveHosting = async () => {
    if (!plan || !hostingForm.formData.provider) return;

    const updated = hostingForm.editingItem
      ? plan.accounts.hosting.map(h => h.id === hostingForm.editingItem!.id ? { ...hostingForm.formData, id: h.id } as HostingAccount : h)
      : [...plan.accounts.hosting, { ...hostingForm.formData, id: crypto.randomUUID() } as HostingAccount];

    const updatedPlan = { ...plan, accounts: { ...plan.accounts, hosting: updated } };
    await updatePlan(updatedPlan, hostingForm.editingItem ? t('accounts.hostingUpdated') : t('accounts.hostingAdded'));
    hostingForm.closeModal();
  };

  const handleSaveSocial = async () => {
    if (!plan || !socialForm.formData.platform) return;

    const updated = socialForm.editingItem
      ? plan.accounts.socialMedia.map(s => s.id === socialForm.editingItem!.id ? { ...socialForm.formData, id: s.id } as SocialMediaAccount : s)
      : [...plan.accounts.socialMedia, { ...socialForm.formData, id: crypto.randomUUID() } as SocialMediaAccount];

    const updatedPlan = { ...plan, accounts: { ...plan.accounts, socialMedia: updated } };
    await updatePlan(updatedPlan, socialForm.editingItem ? t('accounts.socialMediaUpdated') : t('accounts.socialMediaAdded'));
    socialForm.closeModal();
  };

  const handleDelete = async (type: 'subscription' | 'cloud' | 'domain' | 'hosting' | 'social', id: string) => {
    if (!plan || !(await confirmAction(t('accounts.deleteItem')))) return;

    const updates: any = { ...plan.accounts };
    if (type === 'subscription') updates.subscriptions = plan.accounts.subscriptions.filter(s => s.id !== id);
    if (type === 'cloud') updates.cloudServices = plan.accounts.cloudServices.filter(c => c.id !== id);
    if (type === 'domain') updates.domains = plan.accounts.domains.filter(d => d.id !== id);
    if (type === 'hosting') updates.hosting = plan.accounts.hosting.filter(h => h.id !== id);
    if (type === 'social') updates.socialMedia = plan.accounts.socialMedia.filter(s => s.id !== id);

    const updatedPlan = { ...plan, accounts: updates };
    await updatePlan(updatedPlan, t('accounts.itemDeleted'));
  };

  const statusOptions = [
    { value: 'keep', label: t('accounts.fields.statusKeep') },
    { value: 'cancel', label: t('accounts.fields.statusCancel') },
    { value: 'review', label: t('accounts.fields.statusReview') },
  ];

  const dispositionOptions = [
    { value: 'keep', label: t('accounts.fields.dispositionKeep') },
    { value: 'close', label: t('accounts.fields.dispositionClose') },
    { value: 'export_first', label: t('accounts.fields.dispositionExport') },
    { value: 'memorialize', label: t('accounts.fields.dispositionMemorialize') },
  ];

  return (
    <AppLayout>
      {plan && (
      <div className="space-y-4 sm:space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{t('accounts.title')}</h1>
          <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400">{t('accounts.description')}</p>
        </div>

        <ServiceAccountsCard
          title={t('accounts.phoneInternet')}
          description={t('accounts.phoneInternetDescription')}
          emptyText={t('accounts.noPhoneInternet')}
          addTitle={t('accounts.addPhoneInternet')}
          editTitle={t('accounts.editPhoneInternet')}
          addedMessage={t('accounts.phoneInternetAdded')}
          updatedMessage={t('accounts.phoneInternetUpdated')}
          items={plan.accounts.phoneInternet}
          onSave={saveList('phoneInternet')}
          fields={[
            { key: 'provider', label: t('accounts.fields.provider'), placeholder: t('accounts.fields.phoneProviderPlaceholder') },
            { key: 'type', label: t('accounts.fields.type'), placeholder: t('accounts.fields.phoneTypePlaceholder') },
            { key: 'beforeCancelling', label: t('accounts.fields.beforeCancelling'), placeholder: t('accounts.fields.beforeCancellingPlaceholder'), kind: 'multiline' },
            { key: 'phoneNumber', label: t('accounts.fields.phoneNumber') },
            { key: 'accountNumber', label: t('accounts.fields.accountNumber') },
            { key: 'contactInfo', label: t('accounts.fields.contactInfo'), placeholder: t('accounts.fields.contactInfoPlaceholder') },
            { key: 'monthlyFee', label: t('accounts.fields.monthlyFee'), placeholder: t('accounts.fields.monthlyFeePlaceholder') },
            { key: 'paymentMethod', label: t('accounts.fields.paymentMethod'), placeholder: t('accounts.fields.paymentMethodPlaceholder') },
            { key: 'autoPayEnabled', label: t('accounts.fields.autoPayEnabled'), kind: 'checkbox' },
          ]}
        />

        <ServiceAccountsCard
          title={t('accounts.householdServices')}
          description={t('accounts.householdServicesDescription')}
          emptyText={t('accounts.noHouseholdService')}
          addTitle={t('accounts.addHouseholdService')}
          editTitle={t('accounts.editHouseholdService')}
          addedMessage={t('accounts.householdServiceAdded')}
          updatedMessage={t('accounts.householdServiceUpdated')}
          items={plan.accounts.householdServices}
          onSave={saveList('householdServices')}
          fields={[
            { key: 'provider', label: t('accounts.fields.provider'), placeholder: t('accounts.fields.householdProviderPlaceholder') },
            { key: 'type', label: t('accounts.fields.type'), placeholder: t('accounts.fields.householdTypePlaceholder') },
            { key: 'accountNumber', label: t('accounts.fields.accountNumber') },
            { key: 'contactInfo', label: t('accounts.fields.contactInfo'), placeholder: t('accounts.fields.contactInfoPlaceholder') },
            { key: 'serviceAddress', label: t('accounts.fields.serviceAddress'), placeholder: t('accounts.fields.serviceAddressPlaceholder') },
            { key: 'monthlyFee', label: t('accounts.fields.typicalMonthlyCost'), placeholder: t('accounts.fields.monthlyFeePlaceholder') },
            { key: 'paymentMethod', label: t('accounts.fields.paymentMethod'), placeholder: t('accounts.fields.paymentMethodPlaceholder') },
            { key: 'autoPayEnabled', label: t('accounts.fields.autoPayEnabled'), kind: 'checkbox' },
          ]}
        />

        <Card title={t('accounts.subscriptions')} action={<Button aria-label={t('accounts.addSubscription')} onClick={() => subForm.openModal()}>{t('common.add')}</Button>}>
          <div className="space-y-3">
            {plan.accounts.subscriptions.length === 0 ? (
              <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('accounts.noSubscriptions')}</p>
            ) : (
              plan.accounts.subscriptions.map(sub => (
                <div key={sub.id} data-entry-id={sub.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <div className="flex-1">
                    <div className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2 flex-wrap">
                      {sub.name}
                      <SensitivityBadge sensitivity={sub.sensitivity} />
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">{sub.type}</div>
                    <DetailRow label={t('accounts.fields.monthlyFee')} value={sub.monthlyFee} />
                    <DetailRow label={t('accounts.fields.paymentMethod')} value={sub.paymentMethod} />
                    <DetailRow label={t('accounts.fields.autoPayEnabled')} value={sub.autoPayEnabled ? t('common.yes') : undefined} />
                    <DetailRow label={t('accounts.fields.contractEndDate')} value={sub.contractEndDate} />
                    <DetailRow label={t('accounts.fields.cancellationNoticeDays')} value={sub.cancellationNoticeDays ? String(sub.cancellationNoticeDays) : undefined} />
                    <DetailRow label={t('contacts.notes')} value={sub.notes} />
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={sub.status} />
                    <button onClick={() => subForm.openModal(sub)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDelete('subscription', sub.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <ServiceAccountsCard
          title={t('accounts.memberships')}
          description={t('accounts.membershipsDescription')}
          emptyText={t('accounts.noMembership')}
          addTitle={t('accounts.addMembership')}
          editTitle={t('accounts.editMembership')}
          addedMessage={t('accounts.membershipAdded')}
          updatedMessage={t('accounts.membershipUpdated')}
          items={plan.accounts.memberships}
          onSave={saveList('memberships')}
          fields={[
            { key: 'name', label: t('accounts.fields.name'), placeholder: t('accounts.fields.membershipNamePlaceholder') },
            { key: 'type', label: t('accounts.fields.type'), placeholder: t('accounts.fields.membershipTypePlaceholder') },
            { key: 'memberNumber', label: t('accounts.fields.memberNumber') },
            { key: 'pointsBalance', label: t('accounts.fields.pointsBalance'), placeholder: t('accounts.fields.pointsBalancePlaceholder') },
            { key: 'expirationDate', label: t('accounts.fields.expiresOrRenews'), kind: 'date' },
            { key: 'contactInfo', label: t('accounts.fields.contactInfo'), placeholder: t('accounts.fields.contactInfoPlaceholder') },
            { key: 'fee', label: t('accounts.fields.fee'), placeholder: t('accounts.fields.feePlaceholder') },
            { key: 'paymentMethod', label: t('accounts.fields.paymentMethod'), placeholder: t('accounts.fields.paymentMethodPlaceholder') },
            { key: 'autoPayEnabled', label: t('accounts.fields.autoPayEnabled'), kind: 'checkbox' },
          ]}
        />

        <Card title={t('accounts.socialMedia')} action={<Button aria-label={t('accounts.addSocialMedia')} onClick={() => socialForm.openModal()}>{t('common.add')}</Button>}>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            {t('accounts.socialMediaDescription')}
          </p>
          <div className="space-y-3">
            {plan.accounts.socialMedia.length === 0 ? (
              <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('accounts.noSocialMedia')}</p>
            ) : (
              plan.accounts.socialMedia.map(social => (
                <div key={social.id} data-entry-id={social.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <div className="flex-1">
                    <div className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2 flex-wrap">
                      {social.platform}
                      <SensitivityBadge sensitivity={social.sensitivity} />
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">@{social.username}</div>
                    <DetailRow
                      label={t('accounts.fields.disposition')}
                      value={social.disposition === 'keep' ? t('accounts.fields.dispositionKeep') : social.disposition === 'close' ? t('accounts.fields.dispositionClose') : social.disposition === 'export_first' ? t('accounts.fields.dispositionExport') : t('accounts.fields.dispositionMemorialize')}
                    />
                    <DetailRow label={t('accounts.fields.exportInstructions')} value={social.exportInstructions} />
                    <DetailRow label={t('contacts.notes')} value={social.notes} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => socialForm.openModal(social)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDelete('social', social.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <ServiceAccountsCard
          title={t('accounts.onlineAccounts')}
          description={t('accounts.onlineAccountsDescription')}
          emptyText={t('accounts.noOnlineAccount')}
          addTitle={t('accounts.addOnlineAccount')}
          editTitle={t('accounts.editOnlineAccount')}
          addedMessage={t('accounts.onlineAccountAdded')}
          updatedMessage={t('accounts.onlineAccountUpdated')}
          items={plan.accounts.onlineAccounts}
          onSave={saveList('onlineAccounts')}
          fields={[
            { key: 'name', label: t('accounts.fields.name'), placeholder: t('accounts.fields.onlineNamePlaceholder') },
            { key: 'type', label: t('accounts.fields.type'), placeholder: t('accounts.fields.onlineTypePlaceholder') },
            { key: 'website', label: t('accounts.fields.website'), placeholder: t('accounts.fields.websitePlaceholder') },
            { key: 'username', label: t('accounts.fields.accountUsername'), placeholder: t('accounts.fields.accountUsernamePlaceholder') },
          ]}
        />

        <Card title={t('accounts.cloudServices')} action={<Button aria-label={t('accounts.addCloudService')} onClick={() => cloudForm.openModal()}>{t('common.add')}</Button>}>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{t('accounts.cloudServicesDescription')}</p>
          <div className="space-y-3">
            {plan.accounts.cloudServices.length === 0 ? (
              <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('accounts.noCloudServices')}</p>
            ) : (
              plan.accounts.cloudServices.map(cloud => (
                <div key={cloud.id} data-entry-id={cloud.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="font-medium text-gray-900 dark:text-gray-100">{cloud.name}</div>
                      {cloud.billingWarning && <span className="text-xs bg-red-100 dark:bg-red-900 text-red-700 dark:text-red-300 px-2 py-1 rounded">{t('accounts.fields.highBillRisk')}</span>}
                      <SensitivityBadge sensitivity={cloud.sensitivity} />
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">{cloud.provider}</div>
                    <DetailRow label={t('accounts.fields.autoPayEnabled')} value={cloud.autoPayEnabled ? t('common.yes') : undefined} />
                    <DetailRow label={t('contacts.notes')} value={cloud.notes} />
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={cloud.status} />
                    <button onClick={() => cloudForm.openModal(cloud)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDelete('cloud', cloud.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card title={t('accounts.websites')}>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">{t('accounts.websitesDescription')}</p>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-medium text-gray-900 dark:text-gray-100">{t('accounts.domains')}</h3>
            <Button aria-label={t('accounts.addDomain')} onClick={() => domainForm.openModal()}>{t('common.add')}</Button>
          </div>
          <div className="space-y-3">
            {plan.accounts.domains.length === 0 ? (
              <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('accounts.noDomains')}</p>
            ) : (
              plan.accounts.domains.map(domain => (
                <div key={domain.id} data-entry-id={domain.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <div className="flex-1">
                    <div className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2 flex-wrap">
                      {domain.name}
                      <SensitivityBadge sensitivity={domain.sensitivity} />
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">{domain.registrar}</div>
                    <DetailRow label={t('accounts.fields.expires')} value={domain.expirationDate} />
                    <DetailRow label={t('contacts.notes')} value={domain.notes} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => domainForm.openModal(domain)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDelete('domain', domain.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="flex items-center justify-between mt-6 mb-3">
            <h3 className="font-medium text-gray-900 dark:text-gray-100">{t('accounts.hosting')}</h3>
            <Button aria-label={t('accounts.addHosting')} onClick={() => hostingForm.openModal()}>{t('common.add')}</Button>
          </div>
          <div className="space-y-3">
            {plan.accounts.hosting.length === 0 ? (
              <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('accounts.noHosting')}</p>
            ) : (
              plan.accounts.hosting.map(hosting => (
                <div key={hosting.id} data-entry-id={hosting.id} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <div className="flex-1">
                    <div className="font-medium text-gray-900 dark:text-gray-100 flex items-center gap-2 flex-wrap">
                      {hosting.provider}
                      <SensitivityBadge sensitivity={hosting.sensitivity} />
                    </div>
                    <div className="text-sm text-gray-600 dark:text-gray-400">{hosting.accountName}</div>
                    <DetailRow label={t('accounts.fields.renews')} value={hosting.renewalDate} />
                    <DetailRow label={t('contacts.notes')} value={hosting.notes} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => hostingForm.openModal(hosting)} className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950 rounded">
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDelete('hosting', hosting.id)} className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Modal isOpen={subForm.isModalOpen} onClose={subForm.closeModal} title={subForm.editingItem ? t('accounts.editSubscription') : t('accounts.addSubscription')} footer={<><Button variant="secondary" onClick={subForm.closeModal}>{t('common.cancel')}</Button><Button onClick={handleSaveSubscription} disabled={!subForm.formData.name?.trim()}>{t('common.save')}</Button></>}>
          <div className="space-y-4">
            <Input label={t('accounts.fields.name')} value={subForm.formData.name || ''} onChange={(e) => subForm.updateField('name', e.target.value)} required />
            <Input label={t('accounts.fields.type')} value={subForm.formData.type || ''} onChange={(e) => subForm.updateField('type', e.target.value)} placeholder={t('accounts.fields.typePlaceholder')} />
            <Select label={t('accounts.fields.status')} value={subForm.formData.status || 'review'} onChange={(e) => subForm.updateField('status', e.target.value as AccountStatus)} options={statusOptions} />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={subForm.formData.autoPayEnabled || false} onChange={(e) => subForm.updateField('autoPayEnabled', e.target.checked)} className="rounded border-gray-300 dark:border-gray-600" />
              <span className="text-sm text-gray-700 dark:text-gray-300">{t('accounts.fields.autoPayEnabled')}</span>
            </label>
            <Input label={t('accounts.fields.contractEndDate')} type="date" value={subForm.formData.contractEndDate || ''} onChange={(e) => subForm.updateField('contractEndDate', e.target.value)} />
            <Input label={t('accounts.fields.cancellationNoticeDays')} type="number" value={subForm.formData.cancellationNoticeDays?.toString() || ''} onChange={(e) => subForm.updateField('cancellationNoticeDays', parseInt(e.target.value) || 0)} placeholder={t('accounts.fields.cancellationNoticeDaysPlaceholder')} />
            <Input label={t('accounts.fields.monthlyFee')} value={subForm.formData.monthlyFee || ''} onChange={(e) => subForm.updateField('monthlyFee', e.target.value)} placeholder={t('accounts.fields.monthlyFeePlaceholder')} />
            <Input label={t('accounts.fields.paymentMethod')} value={subForm.formData.paymentMethod || ''} onChange={(e) => subForm.updateField('paymentMethod', e.target.value)} placeholder={t('accounts.fields.paymentMethodPlaceholder')} />
            <TextArea label={t('contacts.notes')} value={subForm.formData.notes || ''} onChange={(e) => subForm.updateField('notes', e.target.value)} />
            <SensitivitySelect value={subForm.formData.sensitivity || 'normal'} onChange={(value) => subForm.updateField('sensitivity', value)} />
          </div>
        </Modal>

        <Modal isOpen={cloudForm.isModalOpen} onClose={cloudForm.closeModal} title={cloudForm.editingItem ? t('accounts.editCloudService') : t('accounts.addCloudService')} footer={<><Button variant="secondary" onClick={cloudForm.closeModal}>{t('common.cancel')}</Button><Button onClick={handleSaveCloud} disabled={!cloudForm.formData.name?.trim()}>{t('common.save')}</Button></>}>
          <div className="space-y-4">
            <Input label={t('accounts.fields.name')} value={cloudForm.formData.name || ''} onChange={(e) => cloudForm.updateField('name', e.target.value)} required />
            <Input label={t('accounts.fields.provider')} value={cloudForm.formData.provider || ''} onChange={(e) => cloudForm.updateField('provider', e.target.value)} placeholder={t('accounts.fields.providerPlaceholder')} />
            <Select label={t('accounts.fields.status')} value={cloudForm.formData.status || 'review'} onChange={(e) => cloudForm.updateField('status', e.target.value as AccountStatus)} options={statusOptions} />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={cloudForm.formData.autoPayEnabled || false} onChange={(e) => cloudForm.updateField('autoPayEnabled', e.target.checked)} className="rounded border-gray-300 dark:border-gray-600" />
              <span className="text-sm text-gray-700 dark:text-gray-300">{t('accounts.fields.autoPayEnabled')}</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={cloudForm.formData.billingWarning || false} onChange={(e) => cloudForm.updateField('billingWarning', e.target.checked)} className="rounded border-gray-300 dark:border-gray-600" />
              <span className="text-sm text-gray-700 dark:text-gray-300">{t('accounts.fields.highBillingRisk')}</span>
            </label>
            <TextArea label={t('contacts.notes')} value={cloudForm.formData.notes || ''} onChange={(e) => cloudForm.updateField('notes', e.target.value)} />
            <SensitivitySelect value={cloudForm.formData.sensitivity || 'normal'} onChange={(value) => cloudForm.updateField('sensitivity', value)} />
          </div>
        </Modal>

        <Modal isOpen={domainForm.isModalOpen} onClose={domainForm.closeModal} title={domainForm.editingItem ? t('accounts.editDomain') : t('accounts.addDomain')} footer={<><Button variant="secondary" onClick={domainForm.closeModal}>{t('common.cancel')}</Button><Button onClick={handleSaveDomain} disabled={!domainForm.formData.name?.trim()}>{t('common.save')}</Button></>}>
          <div className="space-y-4">
            <Input label={t('accounts.fields.domainName')} value={domainForm.formData.name || ''} onChange={(e) => domainForm.updateField('name', e.target.value)} required />
            <Input label={t('accounts.fields.registrar')} value={domainForm.formData.registrar || ''} onChange={(e) => domainForm.updateField('registrar', e.target.value)} />
            <Input label={t('accounts.fields.expirationDate')} type="date" value={domainForm.formData.expirationDate || ''} onChange={(e) => domainForm.updateField('expirationDate', e.target.value)} />
            <TextArea label={t('contacts.notes')} value={domainForm.formData.notes || ''} onChange={(e) => domainForm.updateField('notes', e.target.value)} />
            <SensitivitySelect value={domainForm.formData.sensitivity || 'normal'} onChange={(value) => domainForm.updateField('sensitivity', value)} />
          </div>
        </Modal>

        <Modal isOpen={hostingForm.isModalOpen} onClose={hostingForm.closeModal} title={hostingForm.editingItem ? t('accounts.editHosting') : t('accounts.addHosting')} footer={<><Button variant="secondary" onClick={hostingForm.closeModal}>{t('common.cancel')}</Button><Button onClick={handleSaveHosting} disabled={!hostingForm.formData.provider?.trim()}>{t('common.save')}</Button></>}>
          <div className="space-y-4">
            <Input label={t('accounts.fields.provider')} value={hostingForm.formData.provider || ''} onChange={(e) => hostingForm.updateField('provider', e.target.value)} required />
            <Input label={t('accounts.fields.accountName')} value={hostingForm.formData.accountName || ''} onChange={(e) => hostingForm.updateField('accountName', e.target.value)} />
            <Input label={t('accounts.fields.renewalDate')} type="date" value={hostingForm.formData.renewalDate || ''} onChange={(e) => hostingForm.updateField('renewalDate', e.target.value)} />
            <TextArea label={t('contacts.notes')} value={hostingForm.formData.notes || ''} onChange={(e) => hostingForm.updateField('notes', e.target.value)} />
            <SensitivitySelect value={hostingForm.formData.sensitivity || 'normal'} onChange={(value) => hostingForm.updateField('sensitivity', value)} />
          </div>
        </Modal>

        <Modal isOpen={socialForm.isModalOpen} onClose={socialForm.closeModal} title={socialForm.editingItem ? t('accounts.editSocialMedia') : t('accounts.addSocialMedia')} footer={<><Button variant="secondary" onClick={socialForm.closeModal}>{t('common.cancel')}</Button><Button onClick={handleSaveSocial} disabled={!socialForm.formData.platform?.trim()}>{t('common.save')}</Button></>}>
          <div className="space-y-4">
            <Input label={t('accounts.fields.platform')} value={socialForm.formData.platform || ''} onChange={(e) => socialForm.updateField('platform', e.target.value)} placeholder={t('accounts.fields.platformPlaceholder')} required />
            <Input label={t('accounts.fields.username')} value={socialForm.formData.username || ''} onChange={(e) => socialForm.updateField('username', e.target.value)} placeholder={t('accounts.fields.usernamePlaceholder')} />
            <Select label={t('accounts.fields.disposition')} value={socialForm.formData.disposition || 'keep'} onChange={(e) => socialForm.updateField('disposition', e.target.value as SocialMediaDisposition)} options={dispositionOptions} />
            <TextArea label={t('accounts.fields.exportInstructions')} value={socialForm.formData.exportInstructions || ''} onChange={(e) => socialForm.updateField('exportInstructions', e.target.value)} placeholder={t('accounts.fields.exportInstructionsPlaceholder')} rows={3} />
            <TextArea label={t('contacts.notes')} value={socialForm.formData.notes || ''} onChange={(e) => socialForm.updateField('notes', e.target.value)} />
            <SensitivitySelect value={socialForm.formData.sensitivity || 'normal'} onChange={(value) => socialForm.updateField('sensitivity', value)} />
          </div>
        </Modal>
      </div>
      )}
    </AppLayout>
  );
}
