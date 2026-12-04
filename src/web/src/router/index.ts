import { createRouter, createWebHashHistory } from 'vue-router';
import type { RouteRecordRaw } from 'vue-router';
import { ApiError, api } from '@/src/api/client';
import { store } from '@/src/composables/useStore';
import { registerPrefetchRoutes } from '@/src/router/prefetch';
import type { SectionId } from '@/src/navigation';

declare module 'vue-router' {
  interface RouteMeta {
    title?: string;
    layout?: 'deck' | 'auth';
    section?: SectionId;
    public?: boolean;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'dashboard',
    component: () => import('@/src/views/DashboardView.vue'),
    meta: { title: 'Tableau de bord', section: 'live' },
  },
  {
    path: '/streamers',
    name: 'streamers',
    component: () => import('@/src/views/StreamersView.vue'),
    meta: { title: 'Streameurs', section: 'inhalte' },
  },
  {
    path: '/youtube',
    name: 'youtube',
    component: () => import('@/src/views/YouTubeView.vue'),
    meta: { title: 'YouTube', section: 'studio' },
  },
  {
    path: '/output',
    name: 'output',
    component: () => import('@/src/views/OutputView.vue'),
    meta: { title: 'Sortie', section: 'studio' },
  },
  {
    path: '/settings',
    name: 'settings',
    component: () => import('@/src/views/SettingsView.vue'),
    meta: { title: 'Réglages', section: 'system' },
  },
  {
    path: '/logs',
    name: 'logs',
    component: () => import('@/src/views/LogsView.vue'),
    meta: { title: 'Journaux', section: 'system' },
  },
  {
    path: '/diagnostics',
    name: 'diagnostics',
    component: () => import('@/src/views/DiagnosticsView.vue'),
    meta: { title: 'Diagnostic', section: 'system' },
  },
  {
    path: '/updates',
    name: 'updates',
    component: () => import('@/src/views/UpdatesView.vue'),
    meta: { title: 'Mise à jour', section: 'system' },
  },
  {
    path: '/deck',
    name: 'deck',
    component: () => import('@/src/views/StreamDeckView.vue'),
    meta: { title: 'Stream Deck', layout: 'deck' },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/src/views/LoginView.vue'),
    meta: { title: 'Connexion', layout: 'auth', public: true },
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/',
  },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

// Warm-up imports for the primary destinations (#88).
registerPrefetchRoutes(routes);

router.beforeEach(async (to) => {
  if (to.name === 'login') {
    if (store.authenticated) return { path: '/' };
    if (store.authChecked) return true;
    try {
      const me = await api.auth.me();
      store.authenticated = me.authenticated;
      store.authRequired = me.auth_required;
      store.authChecked = true;
      if (me.authenticated) return { path: '/' };
    } catch {
      store.authChecked = true;
    }
    return true;
  }

  if (store.authenticated) return true;

  try {
    const me = await api.auth.me();
    store.authenticated = me.authenticated;
    store.authRequired = me.auth_required;
    store.authChecked = true;
    return true;
  } catch (error) {
    store.authChecked = true;
    store.authenticated = false;
    if (error instanceof ApiError && error.status === 401) {
      return { name: 'login', query: { redirect: to.fullPath } };
    }
    // Backend unreachable: render the shell with an offline state instead of a hard redirect.
    return true;
  }
});

router.afterEach((to) => {
  const title = typeof to.meta.title === 'string' ? to.meta.title : '';
  document.title = title ? `${title} · RELAY` : 'RELAY · Tableau de bord';
});

export default router;
