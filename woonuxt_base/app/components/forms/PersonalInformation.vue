<template>
  <div v-if="customer">
    <!-- Page Header -->
    <div class="mb-8">
      <h1 class="text-3xl font-bold text-gray-900 mb-2">Personal Information</h1>
      <p class="text-gray-600">Manage your personal information, including your name, username and email address where you can be contacted</p>
    </div>

    <form class="bg-white rounded-lg shadow-xs border border-gray-100 wn-form" @submit.prevent="saveChanges">
      <div class="p-6 md:px-8 pb-4 border-b border-gray-100">
        <h3 class="text-lg font-semibold text-gray-900">Personal Details</h3>
      </div>
      <!-- Form Fields -->
      <div class="grid gap-6 p-6 md:p-8 md:grid-cols-2">
        <div class="w-full space-y-2">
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

        <div class="w-full space-y-2">
          <label for="last-name" class="block text-sm font-medium text-gray-700">{{ $t('billing.lastName') }}</label>
          <input id="last-name" v-model="customer.lastName" placeholder="Doe" name="last-name" autocomplete="family-name" type="text" autocapitalize="words" />
        </div>

        <div class="w-full space-y-2">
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
            disabled
            class="bg-gray-200 text-gray-600 cursor-not-allowed opacity-60" />
        </div>

        <div class="w-full space-y-2">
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
            inputmode="email"
            autocapitalize="none" />
        </div>
      </div>

      <!-- Submit Button -->
      <div class="p-6 pt-4 flex bg-gray-50 rounded-b-lg border-t border-gray-100">
        <Button :loading="loading" type="submit" class="ml-auto">
          {{ $t(loading ? 'account.updating' : 'account.updateDetails') }}
        </Button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
const { customer, loading, saveChanges } = useCustomerForm('personal');
</script>
