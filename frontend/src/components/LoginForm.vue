<script setup lang="ts">
import { ref } from 'vue'
import { loginUser } from '../services/authApi'
import type { LoginResponse } from '../types/user'

const props = defineProps<{ initialEmail: string }>()
const emit = defineEmits<{
  loggedIn: [session: LoginResponse]
}>()

const email = ref(props.initialEmail)
const password = ref('')
const message = ref('')
const isSubmitting = defineModel<boolean>('submitting', { required: true })

/** 驗證帳密，登入成功後交給上層建立分頁的登入狀態。 */
async function submitLogin(): Promise<void> {
  if (isSubmitting.value) return
  isSubmitting.value = true
  message.value = ''

  try {
    const result = await loginUser(email.value.trim(), password.value)

    password.value = ''
    emit('loggedIn', result)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '發生未預期的錯誤。'
  } finally {
    isSubmitting.value = false
  }
}

</script>

<template>
  <section class="api-section" aria-labelledby="login-heading">
    <div class="section-heading">
      <div>
        <p class="section-kicker">POST /auth/login</p>
        <h2 id="login-heading">會員登入</h2>
      </div>
      <span class="api-badge">JWT</span>
    </div>

    <form class="auth-form" @submit.prevent="submitLogin">
      <div class="form-field">
        <label for="login-email">Email</label>
        <input
          id="login-email"
          v-model="email"
          type="email"
          maxlength="254"
          autocomplete="email"
          placeholder="andy@example.com"
          required
        >
      </div>

      <div class="form-field">
        <label for="login-password">密碼</label>
        <input
          id="login-password"
          v-model="password"
          type="password"
          maxlength="100"
          autocomplete="current-password"
          placeholder="輸入密碼"
          required
        >
      </div>

      <button type="submit" :disabled="isSubmitting">
        {{ isSubmitting ? '登入中…' : '登入並取得 Token' }}
      </button>
    </form>

    <p class="message" aria-live="polite">
      {{ message }}
    </p>
  </section>
</template>
