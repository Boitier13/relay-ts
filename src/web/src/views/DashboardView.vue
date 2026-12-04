<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api, errorMessage } from '@/src/api/client';
import { useStore } from '@/src/composables/useStore';
import { useToast } from '@/src/composables/useToast';
import { formatUptime } from '@/src/utils/format';

const { store, refreshStatus, refreshStreamers } = useStore();
const { pushToast } = useToast();
const selected = ref('');
const busy = ref(false);
const active = computed(() => store.status?.active_streamer_id ?? null);
const state = computed(() => store.status?.state ?? null);
const running = computed(() => !!state.value && state.value !== 'idle' && state.value !== 'error');
const states: Record<string, string> = {
  idle: 'À l’arrêt', starting: 'Démarrage', live: 'En direct', reconnecting: 'Reconnexion',
  paused: 'En pause', stopping: 'Arrêt en cours', error: 'Erreur',
};

async function refresh(): Promise<void> {
  await Promise.all([refreshStatus(), refreshStreamers()]);
  if (!selected.value && store.streamers.length) selected.value = store.streamers[0]!.id;
}
async function start(): Promise<void> {
  if (!selected.value || busy.value) return;
  busy.value = true;
  try {
    await api.streamers.start(selected.value);
    await refresh();
    pushToast('Démarrage demandé.', 'success');
  } catch (error) { pushToast(errorMessage(error), 'error'); }
  finally { busy.value = false; }
}
async function stop(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await api.playback.stop();
    await refresh();
    pushToast('Arrêt demandé.', 'success');
  } catch (error) { pushToast(errorMessage(error), 'error'); }
  finally { busy.value = false; }
}
onMounted(() => { void refresh().catch((error) => pushToast(errorMessage(error), 'error')); });
</script>

<template>
  <div class="page simple-dashboard">
    <div class="page-head"><div><h1>Tableau de bord</h1><p class="muted">Retransmission TikTok vers YouTube</p></div></div>
    <section class="card">
      <h2>État du direct</h2>
      <p><strong>{{ state ? states[state] : 'Connexion au serveur…' }}</strong></p>
      <p>Créateur : <strong data-no-i18n>{{ store.status?.active_streamer_name || 'Aucun' }}</strong></p>
      <p>Durée : {{ formatUptime(store.status?.uptime_seconds) }}</p>
      <p v-if="state === 'reconnecting'">La source est interrompue. RELAY tente de se reconnecter.</p>
      <p v-if="state === 'error'">Une erreur est survenue. Consulte les journaux ou le diagnostic.</p>
    </section>
    <section class="card">
      <h2>Commander le direct</h2>
      <p v-if="store.streamers.length === 0">Ajoute d’abord le créateur dans <RouterLink to="/streamers">Streameurs</RouterLink>.</p>
      <template v-else>
        <label for="source">Créateur TikTok</label>
        <select id="source" v-model="selected" :disabled="busy || running">
          <option v-for="streamer in store.streamers" :key="streamer.id" :value="streamer.id" data-no-i18n>{{ streamer.name }} (@{{ streamer.tiktok.replace(/^@/, '') }})</option>
        </select>
        <p v-if="selected && !store.streamers.find(s => s.id === selected)?.youtube_key_set" class="muted">Vérifie qu’une clé YouTube est configurée pour ce créateur ou globalement.</p>
        <div class="simple-actions">
          <button type="button" class="btn btn-primary" :disabled="busy || !selected || running || !state" @click="start">Démarrer la retransmission</button>
          <button type="button" class="btn" :disabled="busy || (!running && !active)" @click="stop">Arrêter</button>
        </div>
      </template>
      <p class="muted">La diffusion comprend le délai configuré et la latence de YouTube. Utilise uniquement un live que tu es autorisé à retransmettre.</p>
    </section>
    <section class="card">
      <h2>Pour commencer</h2>
      <ol><li>Ajoute le compte TikTok dans <RouterLink to="/streamers">Streameurs</RouterLink>.</li>
        <li>Renseigne ta clé dans <RouterLink to="/youtube">YouTube</RouterLink> ou pour le créateur.</li>
        <li>Dans <RouterLink to="/settings">Réglages → Vidéo</RouterLink>, applique le profil PC modeste.</li>
        <li>Lorsque le créateur est en direct, choisis-le et démarre la retransmission.</li></ol>
    </section>
  </div>
</template>

<style scoped>
.simple-dashboard { max-width: 960px; margin: 0 auto; }
.simple-dashboard .card { padding: 1.25rem; margin-bottom: 1rem; }
.simple-dashboard h2 { margin: 0 0 0.8rem; font-size: 1.15rem; }
.simple-dashboard p { margin: 0.5rem 0; }
.simple-dashboard select { display: block; max-width: 100%; margin-top: 0.5rem; }
.simple-actions { display: flex; gap: 0.75rem; flex-wrap: wrap; margin: 1rem 0; }
.simple-dashboard li { margin: 0.4rem 0; }
</style>
