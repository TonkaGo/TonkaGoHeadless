<script setup lang="ts">
import { TonkaGoPage, Hero, Text } from "@tonkago/vue";
const { data: page } = await useFetch("/api/page");
</script>
<template>
  <main v-if="page">
    <h1>{{ page.fields.headline?.text }}</h1>
    <TonkaGoPage :document="page" :components="{ hero: Hero, text: Text }" />
  </main>
</template>
