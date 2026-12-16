<script setup lang="ts">
import { ref } from 'vue'
import ChatPanel from './ChatPanel.vue'

const room = ref('lobby')
</script>

<template>
  <div>
    <div class="room-picker">
      <label for="chat-room">房間</label>
      <select id="chat-room" v-model="room">
        <option value="lobby">大廳</option>
        <option value="tech">技術討論</option>
      </select>
    </div>
    <ChatPanel :key="room" :room="room" />
  </div>
</template>

<style scoped>
.room-picker { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
.room-picker select { padding: 6px 10px; color: var(--text); background: var(--field); border: 1px solid var(--border); border-radius: 8px; }
</style>
