import { toast } from 'vue-sonner';

export function useCustomerForm(section: 'personal' | 'addresses') {
  const { viewer, customer } = useAuth();
  const { t } = useI18n();
  const gql = useWooGraphQL();
  const loading = ref(false);

  async function saveChanges() {
    const id = viewer.value?.id;
    if (!id || !customer.value) {
      toast.error(t('account.failed'));
      return;
    }

    loading.value = true;
    try {
      const { firstName, lastName, email, shipping, billing } = customer.value;
      const input = section === 'personal' ? { id, firstName, lastName, email } : { id, shipping, billing };
      const { updateCustomer } = await gql.UpdateCustomer({ input });
      if (viewer.value?.id !== id) return;
      if (updateCustomer?.customer) {
        if (section === 'personal') Object.assign(viewer.value, { firstName, lastName, email });
        toast.success(t('account.updateSuccess'));
      } else toast.error(t('account.failed'));
    } catch {
      toast.error(t('account.failed'));
    } finally {
      loading.value = false;
    }
  }

  return { customer, loading, saveChanges };
}
