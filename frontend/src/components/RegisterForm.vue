<script setup lang="ts">
import { ref } from 'vue'
import { loginUser, registerUser } from '../services/authApi'
import type { LoginResponse } from '../types/user'

const emit = defineEmits<{
  loggedIn: [session: LoginResponse]
  loginFailed: [email: string]
}>()

const email = ref('')
const nickname = ref('')
const password = ref('')
const passwordConfirmation = ref('')
const message = ref('')
const isSubmitting = defineModel<boolean>('submitting', { required: true })

/** 驗證兩次密碼後，呼叫會員註冊 API。 */
async function submitRegistration(): Promise<void> {
  if (isSubmitting.value) return
  if (password.value !== passwordConfirmation.value) {
    message.value = '兩次輸入的密碼不一致。'
    return
  }

  isSubmitting.value = true
  message.value = ''
  const submittedEmail = email.value.trim()
  const submittedPassword = password.value
  let registeredEmail: string | undefined

  try {
    const user = await registerUser(submittedEmail, submittedPassword, nickname.value.trim() || undefined)
    registeredEmail = user.email
    password.value = ''
    passwordConfirmation.value = ''
    const session = await loginUser(registeredEmail, submittedPassword)
    emit('loggedIn', session)
  } catch (error) {
    if (registeredEmail !== undefined) {
      emit('loginFailed', registeredEmail)
    } else {
      message.value = error instanceof Error ? error.message : '發生未預期的錯誤。'
    }
  } finally {
    isSubmitting.value = false
  }
}

</script>

<template>
  <section class="api-section" aria-labelledby="register-heading">
    <div class="section-heading">
      <div>
        <p class="section-kicker">POST /auth/register</p>
        <h2 id="register-heading">會員註冊</h2>
      </div>
      <span class="api-badge">會員 API</span>
    </div>

    <!-- submit.prevent 呼叫 Vue 函式，避免瀏覽器重新整理整頁。 -->
    <form class="auth-form register-form" @submit.prevent="submitRegistration">
      <div class="form-field">
        <label for="register-nickname">暱稱（聊天室顯示，可稍後設定）</label>
        <input id="register-nickname" v-model="nickname" minlength="2" maxlength="30" placeholder="例如：Andy">
      </div>
      <div class="form-field email-field">
        <label for="register-email">Email</label>
        <input
          id="register-email"
          v-model="email"
          type="email"
          maxlength="254"
          autocomplete="email"
          placeholder="andy@example.com"
          required
        >
      </div>

      <div class="form-field">
        <label for="register-password">密碼</label>
        <input
          id="register-password"
          v-model="password"
          type="password"
          minlength="8"
          maxlength="100"
          autocomplete="new-password"
          placeholder="至少 8 個字元"
          required
        >
      </div>

      <div class="form-field">
        <label for="register-password-confirmation">確認密碼</label>
        <input
          id="register-password-confirmation"
          v-model="passwordConfirmation"
          type="password"
          minlength="8"
          maxlength="100"
          autocomplete="new-password"
          placeholder="再次輸入密碼"
          required
        >
      </div>

      <button type="submit" :disabled="isSubmitting">
        {{ isSubmitting ? '建立會員並登入中…' : '建立會員' }}
      </button>
    </form>

    <p class="message" aria-live="polite">
      {{ message }}
    </p>
  </section>
</template>
