<script setup lang="ts">
import { ref } from 'vue';
import { useStore } from '@/src/composables/useStore';

const { store } = useStore();
const copied = ref(false);
const copyError = ref(false);
const command = 'scripts\\update-windows.cmd';

async function copyCommand(): Promise<void> {
  try {
    await navigator.clipboard.writeText(command);
    copied.value = true;
    copyError.value = false;
  } catch {
    copyError.value = true;
    copied.value = false;
  }
}
</script>

<template>
  <div class="page update-page">
    <div class="page-head"><div><h1>Mise à jour</h1><p class="muted">Mettre à jour BLR sur Windows sans récupérer une nouvelle archive.</p></div></div>
    <section class="card update-card">
      <h2>Avant de commencer</h2>
      <p>Cette méthode fonctionne avec la version installée par clonage Git, pas avec une archive ZIP seule. Elle nécessite Git, Node.js et une connexion Internet.</p>
      <p>Version indiquée par BLR : <strong>{{ store.status?.version ?? 'indisponible' }}</strong>. Cette page ne vérifie pas automatiquement si une nouvelle version existe.</p>
      <p><strong>Arrête d’abord le direct et BLR.</strong> La mise à jour doit être lancée sur ton PC, et non dans cet aperçu en ligne.</p>
    </section>
    <section class="card update-card">
      <h2>Mettre à jour</h2>
      <ol>
        <li>Arrête le direct, puis utilise « Arrêter BLR » dans le menu Démarrer. Pour l’ancien lanceur, ferme la fenêtre noire avec Ctrl+C.</li>
        <li>Dans l’explorateur, saisis <strong>%LOCALAPPDATA%\RELAY\app\scripts</strong> dans la barre d’adresse.</li>
        <li>Double-clique sur <strong>update-windows.cmd</strong> et suis les indications.</li>
        <li>Quand la mise à jour est terminée, relance <strong>BLR</strong> depuis le menu Démarrer.</li>
      </ol>
      <p>Le script récupère les changements de la branche prévue et recompile le programme. Il réinstalle les dépendances seulement si nécessaire ; il ne réinstalle pas Node.js, FFmpeg ni yt-dlp.</p>
      <p>Autre méthode : dans l’invite de commandes ouverte à la racine du projet, exécute :</p>
      <div class="update-command"><code>{{ command }}</code><button type="button" class="btn btn-secondary btn-sm" @click="copyCommand">Copier la commande</button></div>
      <p v-if="copied" role="status">Commande copiée.</p>
      <p v-if="copyError" role="status">Copie impossible ici : sélectionne la commande manuellement.</p>
    </section>
    <section class="card update-card">
      <h2>Protection de tes données</h2>
      <p>Les réglages, les comptes enregistrés et les fichiers personnels restent sur ton PC. Le script bloque la mise à jour si des fichiers du programme ont été modifiés ou si l’historique ne peut pas avancer sans conflit.</p>
      <p>En cas d’erreur, lis le message dans la fenêtre et demande de l’aide avant de supprimer des fichiers. Ne partage jamais ta clé YouTube ni tes cookies TikTok.</p>
    </section>
  </div>
</template>

<style scoped>
.update-page { max-width: 960px; margin: 0 auto; }
.update-card { margin-bottom: 1rem; padding: 1.25rem; }
.update-card h2 { margin: 0 0 0.75rem; }
.update-card p { margin: 0.6rem 0; line-height: 1.5; }
.update-card ol { padding-left: 1.4rem; }
.update-card li { margin: 0.5rem 0; }
.update-command { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; }
</style>
