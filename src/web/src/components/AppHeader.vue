<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import LiveMenu from '@/src/components/LiveMenu.vue';
import TikTokAccountSwitcher from '@/src/components/TikTokAccountSwitcher.vue';
import { SECTIONS, sectionEntry, sectionFor } from '@/src/navigation';
import { prefetchPath } from '@/src/router/prefetch';
import { openOmniSearch } from '@/src/composables/useOmniSearch';
import { openDiscoveryPanel } from '@/src/composables/useDiscoveryPanel';
import { useMediaQuery } from '@/src/composables/useMediaQuery';
import { useTikTokAccounts } from '@/src/composables/useTikTokAccounts';
import { logout, useStore } from '@/src/composables/useStore';
import { pushToast } from '@/src/composables/useToast';
import { useTheme } from '@/src/composables/useTheme';
import { usePwa } from '@/src/composables/usePwa';
import { formatUptime } from '@/src/utils/format';

const route = useRoute();
const router = useRouter();
const { store } = useStore();
const isMobile = useMediaQuery('(max-width: 640px)');
const activeSection = computed(() => sectionFor(route.meta.section)?.id ?? null);
const sectionEntries = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {};
  for (const section of SECTIONS) map[section.id] = sectionEntry(section);
  return map;
});
const { theme, preference, themeLabel, toggleTheme } = useTheme();
const { state: pwaState, promptInstall } = usePwa();
const { activeAccount } = useTikTokAccounts();

const accountSwitcherRef = ref<InstanceType<typeof TikTokAccountSwitcher> | null>(null);
const mobileMenuOpen = ref(false);
const discoveryQuery = ref('');

function submitDiscoverySearch(): void {
  openDiscoveryPanel({ query: discoveryQuery.value });
}

const mobileMenuPanel = ref<HTMLElement | null>(null);
const mobileMenuTrigger = ref<HTMLButtonElement | null>(null);

async function handleInstall(): Promise<void> {
  mobileMenuOpen.value = false;
  if (pwaState.isIos) {
    pushToast('Öffne das Teilen-Menü und tippe „Zum Home-Bildschirm“.', 'info');
    return;
  }
  const installed = await promptInstall();
  if (installed) pushToast('RELAY wurde installiert.', 'success');
}

async function handleLogout(): Promise<void> {
  mobileMenuOpen.value = false;
  await logout();
  pushToast('Erfolgreich abgemeldet.', 'info');
  await router.replace({ name: 'login' });
}

function openMobileAccountSwitcher(): void {
  mobileMenuOpen.value = false;
  accountSwitcherRef.value?.openDialog();
}

function navigateToDeck(): void {
  mobileMenuOpen.value = false;
  void router.push('/deck');
}

function handleMobileThemeToggle(): void {
  toggleTheme();
}

function toggleMobileMenu(): void {
  mobileMenuOpen.value = !mobileMenuOpen.value;
}

function closeMobileMenu(): void {
  mobileMenuOpen.value = false;
}

function onDocumentPointerDown(event: MouseEvent): void {
  if (!mobileMenuOpen.value) return;
  const target = event.target as Node | null;
  if (
    mobileMenuPanel.value?.contains(target) ||
    mobileMenuTrigger.value?.contains(target)
  ) {
    return;
  }
  closeMobileMenu();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && mobileMenuOpen.value) {
    event.stopPropagation();
    closeMobileMenu();
    mobileMenuTrigger.value?.focus();
  }
}

watch(mobileMenuOpen, async (isOpen) => {
  if (isOpen) {
    document.addEventListener('mousedown', onDocumentPointerDown);
    document.addEventListener('keydown', onKeydown);
    await nextTick();
    mobileMenuPanel.value?.querySelector<HTMLElement>('button, a[href]')?.focus();
  } else {
    document.removeEventListener('mousedown', onDocumentPointerDown);
    document.removeEventListener('keydown', onKeydown);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentPointerDown);
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <header class="app-header">
    <div class="header-brand">
      <img class="header-logo" src="/logo.svg" alt="" width="24" height="24" aria-hidden="true" />
      <span class="header-title">RELAY</span>
      <span class="header-sub">// {{ store.status?.version ?? 'CONSOLE' }}</span>
      <div class="oled-header-tc desktop-only-inline mono" title="Stream-Uptime">
        UP {{ formatUptime(store.status?.uptime_seconds) }}
      </div>
      <div class="header-status" aria-label="Systemstatus">
        <LiveMenu />
        <span
          v-if="store.status?.disconnect_protection?.active"
          class="badge tone-warning desktop-only-inline"
          role="status"
          title="Verbindungsabbruch erkannt – Pausen-/Endlosbild hält den YouTube-Stream aktiv"
        >
          Schutz
        </span>
      </div>
    </div>

    <nav v-if="!isMobile" class="top-command-nav" aria-label="Hauptnavigation">
      <RouterLink
        v-for="(section, idx) in SECTIONS"
        :key="section.id"
        :to="sectionEntries[section.id]"
        class="top-cmd-link"
        :class="{ 'is-active': activeSection === section.id }"
        :aria-current="activeSection === section.id ? 'page' : undefined"
        @pointerenter="prefetchPath(sectionEntries[section.id])"
        @focus="prefetchPath(sectionEntries[section.id])"
      >
        <span class="fkey" aria-hidden="true">F{{ idx + 1 }}</span>
        {{ section.label }}
      </RouterLink>
    </nav>

    <!-- Actions Bar -->
    <div class="header-actions">
      <div class="desktop-only-inline">
        <TikTokAccountSwitcher ref="accountSwitcherRef" />
      </div>

      <!-- Compact hardware Discovery input (#92) -->
      <form class="header-discovery" role="search" @submit.prevent="submitDiscoverySearch">
        <label class="sr-only" for="header-discovery-search">Discovery-Suche</label>
        <input
          id="header-discovery-search"
          v-model="discoveryQuery"
          type="search"
          placeholder="Discovery…"
          autocomplete="off"
          spellcheck="false"
          aria-keyshortcuts="D"
        />
      </form>

      <!-- Desktop-only Header Actions -->
      <div class="desktop-actions">
        <button
          type="button"
          class="hw-hdr-btn"
          aria-label="Stream-Deck öffnen"
          title="Stream-Deck (Vollbild-Steuerung)"
          @click="router.push('/deck')"
        >
          <span>DECK ↗</span>
        </button>
        <button
          v-if="pwaState.canInstall || pwaState.isIos"
          type="button"
          class="hw-hdr-btn"
          @click="handleInstall"
        >
          <span>APP</span>
        </button>
        <button
          type="button"
          class="theme-toggle"
          :aria-label="`Theme: ${themeLabel} (${preference})`"
          :title="`Theme wechseln (Auto → Neon → Amber) · aktuell: ${themeLabel}`"
          @click="toggleTheme"
        >
          <span aria-hidden="true">{{ preference === 'auto' ? '◐' : theme === 'light' ? '☾' : '☀' }}</span>
        </button>
        <button
          v-if="store.authRequired"
          type="button"
          class="hw-hdr-btn"
          aria-label="Abmelden"
          title="Abmelden"
          @click="handleLogout"
        >
          <span>EXIT</span>
        </button>
      </div>

      <!-- Command palette trigger (Desktop & Mobile) -->
      <button
        type="button"
        class="hw-hdr-btn omni-search-trigger"
        aria-label="Universalsuche öffnen (Strg+K)"
        title="Universalsuche (Einstellungen, Funktionen, Streamer) · Strg+K"
        @click="openOmniSearch"
      >
        <kbd class="header-kbd">⌘K</kbd>
        <span class="hide-xs">CMD</span>
      </button>

      <!-- Mobile-only 3-Dots More Menu Trigger -->
      <div class="mobile-actions-wrapper">
        <button
          ref="mobileMenuTrigger"
          type="button"
          class="btn btn-ghost btn-sm mobile-more-btn"
          :class="{ 'is-active': mobileMenuOpen }"
          aria-label="Weitere Optionen & Konto"
          title="Menü öffnen"
          :aria-expanded="mobileMenuOpen"
          aria-controls="mobile-header-menu"
          @click="toggleMobileMenu"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <circle cx="12" cy="5" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="12" cy="19" r="2" />
          </svg>
        </button>

        <!-- Mobile Popover Menu Dropdown -->
        <Transition name="menu-fade">
          <div
            v-if="mobileMenuOpen"
            id="mobile-header-menu"
            ref="mobileMenuPanel"
            class="mobile-header-dropdown"
            role="menu"
            aria-label="Optionen"
          >
            <!-- Account Row -->
            <button
              type="button"
              class="mobile-menu-item"
              role="menuitem"
              @click="openMobileAccountSwitcher"
            >
              <span class="menu-item-icon" aria-hidden="true">👤</span>
              <div class="menu-item-text">
                <span class="menu-item-title">TikTok-Konto</span>
                <span class="menu-item-sub mono">{{ activeAccount ? activeAccount.label : 'Kein Konto aktiv' }}</span>
              </div>
              <span class="menu-item-arrow" aria-hidden="true">›</span>
            </button>

            <div class="menu-divider" role="separator"></div>

            <!-- Stream Deck Link -->
            <button
              type="button"
              class="mobile-menu-item"
              role="menuitem"
              @click="navigateToDeck"
            >
              <span class="menu-item-icon" aria-hidden="true">🎛</span>
              <div class="menu-item-text">
                <span class="menu-item-title">Stream-Deck</span>
                <span class="menu-item-sub">Vollbild-Touch-Regie</span>
              </div>
            </button>

            <!-- Theme Toggle -->
            <button
              type="button"
              class="mobile-menu-item"
              role="menuitem"
              @click="handleMobileThemeToggle"
            >
              <span class="menu-item-icon" aria-hidden="true">
                {{ preference === 'auto' ? '◐' : theme === 'light' ? '☾' : '☀' }}
              </span>
              <div class="menu-item-text">
                <span class="menu-item-title">Erscheinungsbild</span>
                <span class="menu-item-sub">{{ themeLabel }}</span>
              </div>
            </button>

            <!-- PWA Install -->
            <button
              v-if="pwaState.canInstall || pwaState.isIos"
              type="button"
              class="mobile-menu-item"
              role="menuitem"
              @click="handleInstall"
            >
              <span class="menu-item-icon" aria-hidden="true">📲</span>
              <div class="menu-item-text">
                <span class="menu-item-title">App installieren</span>
                <span class="menu-item-sub">Zum Startbildschirm hinzufügen</span>
              </div>
            </button>

            <!-- Logout if Auth Required -->
            <template v-if="store.authRequired">
              <div class="menu-divider" role="separator"></div>
              <button
                type="button"
                class="mobile-menu-item item-danger"
                role="menuitem"
                @click="handleLogout"
              >
                <span class="menu-item-icon" aria-hidden="true">🚪</span>
                <div class="menu-item-text">
                  <span class="menu-item-title">Abmelden</span>
                </div>
              </button>
            </template>
          </div>
        </Transition>
      </div>
    </div>
  </header>
</template>

<style scoped>
.hw-hdr-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 2px;
  background: var(--surface-3);
  color: var(--text);
  font-family: var(--mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
}

.hw-hdr-btn:hover {
  border-color: var(--accent-border);
  background: var(--surface-hover);
  color: var(--text-strong);
}

.omni-search-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.header-kbd {
  font-family: var(--mono);
  font-size: 9.5px;
  background: var(--oled, #07080a);
  border: 1px solid var(--border);
  padding: 0 4px;
  border-radius: 2px;
  color: var(--accent-text);
}

.desktop-actions {
  display: flex;
  align-items: center;
  gap: 5px;
}

.desktop-only-inline {
  display: inline-flex;
  align-items: center;
}

.mobile-actions-wrapper {
  display: none;
  position: relative;
}

.mobile-more-btn {
  padding: 0.35rem 0.5rem;
  border-radius: 4px;
}

.mobile-more-btn.is-active {
  background: var(--bg-surface-elevated, rgba(255, 255, 255, 0.12));
  color: var(--color-accent, #38bdf8);
}

.mobile-header-dropdown {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 250px;
  background: var(--bg-card, #161616);
  border: 1px solid var(--border-color, #333);
  border-radius: 6px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.08);
  padding: 0.4rem 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
}

.mobile-menu-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.65rem 0.9rem;
  background: transparent;
  border: none;
  color: var(--text-primary, #f0f0f0);
  text-align: left;
  width: 100%;
  cursor: pointer;
  transition: background 0.1s ease;
}

.mobile-menu-item:hover,
.mobile-menu-item:focus-visible {
  background: rgba(56, 189, 248, 0.08);
  outline: none;
}

.menu-item-icon {
  font-size: 1.1rem;
  width: 20px;
  text-align: center;
  flex-shrink: 0;
}

.menu-item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.menu-item-title {
  font-size: 0.85rem;
  font-weight: 600;
}

.menu-item-sub {
  font-size: 0.72rem;
  color: var(--text-muted, #888);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-item-arrow {
  color: var(--text-muted, #666);
  font-size: 1.1rem;
}

.menu-divider {
  height: 1px;
  background: var(--border-color, #282828);
  margin: 0.3rem 0;
}

.item-danger {
  color: var(--color-danger, #ef4444);
}

.item-danger:hover {
  background: rgba(239, 68, 68, 0.1);
}

.menu-fade-enter-active,
.menu-fade-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.menu-fade-enter-from,
.menu-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@media (max-width: 1024px) {
  .omni-search-trigger .hide-xs,
  .header-kbd {
    display: none;
  }
}

@media (max-width: 920px) {
  .desktop-actions {
    display: none;
  }
  .desktop-only-inline {
    display: none;
  }
  .mobile-actions-wrapper {
    display: block;
  }
}
</style>
