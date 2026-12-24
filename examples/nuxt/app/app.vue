<script setup lang="ts">
import { connectVisualEditor, visualField } from "@tonkago/headless";
import { TonkaGoPage, Hero, Text } from "@tonkago/vue";
const { data: page } = await useFetch("/api/page");
const origin = useRuntimeConfig().public.studioOrigin;
let disconnect: undefined | (() => void);
onMounted(() => {
  if (origin && page.value)
    disconnect = connectVisualEditor(origin, page.value.id);
});
onBeforeUnmount(() => disconnect?.());
</script>
<template>
  <main v-if="page">
    <h1 v-bind="visualField('headline', 'text')">
      {{ page.fields.headline?.text }}
    </h1>
    <TonkaGoPage :document="page" :components="{ hero: Hero, text: Text }" />
  </main>
</template>
