import { computed, ref, watch } from 'vue';

// Long option lists are rendered in chunks and extended when the user scrolls.
export function useProgressiveList(source, { step = 40 } = {}) {
  const limit = ref(step);
  watch(source, () => {
    limit.value = step;
  });
  const visible = computed(() => source.value.slice(0, limit.value));
  const hasMore = computed(() => source.value.length > limit.value);
  function ensure(index) {
    if (index >= limit.value) limit.value = index + 1;
  }
  function onScroll(event) {
    const element = event.currentTarget;
    if (!element || !hasMore.value) return;
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 24) limit.value += step;
  }
  return { visible, hasMore, limit, ensure, onScroll };
}
