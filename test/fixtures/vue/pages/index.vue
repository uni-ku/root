<script setup lang="ts">
import { ref } from 'vue'

const title: string = 'Home'
const rootRef = ref()

defineExpose({ rootRef })
</script>

<template root="rootRef">
  <page-meta><navigation-bar title="Home" /></page-meta>
  <view>{{ title }}</view>
</template>
