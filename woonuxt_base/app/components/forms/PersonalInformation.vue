<template>
  <div v-if="customer">
    <h1 class="mb-5">{{ $t('account.personalInfo') }}</h1>

    <form class="bg-white rounded-lg shadow-xs border border-gray-100 wn-form" @submit.prevent="saveChanges">
      <!-- Form Fields -->
      <div class="grid gap-4 p-4 sm:grid-cols-2 sm:gap-x-6 sm:p-6">
        <div class="min-w-0 space-y-1">
          <label for="first-name" class="block text-sm font-medium text-gray-700">{{ $t('billing.firstName') }}</label>
          <input
            id="first-name"
            v-model="customer.firstName"
            placeholder="John"
            name="first-name"
            autocomplete="given-name"
            type="text"
            autocapitalize="words" />
        </div>

        <div class="min-w-0 space-y-1">
          <label for="last-name" class="block text-sm font-medium text-gray-700">{{ $t('billing.lastName') }}</label>
          <input id="last-name" v-model="customer.lastName" placeholder="Doe" name="last-name" autocomplete="family-name" type="text" autocapitalize="words" />
        </div>

        <div class="min-w-0 space-y-1">
          <label for="username" class="block text-sm font-medium text-gray-500">
            {{ $t('account.username') }}
          </label>
          <input
            id="username"
            v-model="customer.username"
            placeholder="johndoe"
            name="username"
            autocomplete="username"
            type="text"
            autocapitalize="none"
            readonly />
        </div>

        <div class="min-w-0 space-y-1">
          <label for="email" class="block text-sm font-medium text-gray-700">
            {{ $t('billing.email') }}
          </label>
          <input
            id="email"
            v-model="customer.email"
            placeholder="johndoe@email.com"
            name="email"
            autocomplete="email"
            type="email"
            required
            inputmode="email"
            autocapitalize="none" />
        </div>
      </div>

      <!-- Submit Button -->
      <div class="flex rounded-b-lg border-t border-gray-100 bg-gray-50 px-4 py-4 sm:px-6">
        <Button :loading="loading" type="submit" class="w-full sm:ml-auto sm:w-auto">
          {{ $t(loading ? 'account.updating' : 'account.updateDetails') }}
        </Button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
const { customer, loading, saveChanges } = useCustomerForm('personal');
</script>
