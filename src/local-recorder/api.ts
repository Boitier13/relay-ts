/** Separate, experimental API; no BLR server, TikTok resolver, or UI is installed. */
import Fastify, { type FastifyInstance } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { LocalRecorder, type LocalSnapshot, type Quality } from './experimental.js';

const publicMessages = new Set([
  'La source s’est arrêtée ou est terminée.', 'La capture a été interrompue.',
  'Source indisponible ou inaccessible.', 'FFmpeg ne peut pas démarrer.',
  'État de session non sauvegardé.', 'Arrêt en cours ou incomplet : fichiers conservés.',
  'Finalisation de la partie incomplète : fichiers conservés.',
  'Aucune partie à finaliser.', 'Impossible de vérifier la partie MKV.',
  'Vérification de la partie MKV impossible.', 'La vidéo ou le son est absent : les fichiers temporaires sont conservés.',
  'Impossible de vérifier les données audio et vidéo.',
  'Données audio ou vidéo manquantes : fichiers temporaires conservés.',
  'Durée invalide : les fichiers temporaires sont conservés.',
  'Les parties ne sont pas compatibles : fichiers temporaires conservés.',
  'Assemblage impossible : fichiers temporaires conservés.',
  'La vidéo assemblée semble incomplète : fichiers temporaires conservés.',
]);

function publicSession(session: LocalSnapshot) {
  return {
    id: session.id, handle: session.handle, requestedQuality: session.quality,
    actualQuality: null, // Never imply that the resolver delivered the requested resolution.
    state: session.state, parts: session.parts, output: session.output,
    error: session.error === null ? null : publicMessages.has(session.error) ? session.error : 'Erreur de la session : fichiers conservés.',
  };
}

function failure(code: string, message: string) { return { error: { code, message } }; }
function sameToken(header: string | undefined, token: string): boolean {
  const expected = Buffer.from(`Bearer ${token}`);
  const supplied = Buffer.from(header ?? '');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

/**
 * The token is 32 random bytes represented as 64 lowercase hex characters.
 * The owning process is responsible for keeping it private. Do not enable
 * trustProxy, CORS, remote listeners, or request logging around this API.
 */
export function createLocalRecorderApi(recorder: LocalRecorder, token: string): FastifyInstance {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Jeton API invalide.');
  const app = Fastify({ logger: false, bodyLimit: 4096, trustProxy: false });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    const host = request.headers.host ?? '';
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip);
    if (!local || !/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host) || request.headers.origin !== undefined) {
      return reply.code(403).send(failure('FORBIDDEN', 'Accès local uniquement.'));
    }
    if (!sameToken(request.headers.authorization, token)) {
      return reply.code(401).send(failure('UNAUTHORIZED', 'Authentification requise.'));
    }
  });
  app.setErrorHandler((error, _request, reply) => {
    const rawStatus = (error as { statusCode?: unknown }).statusCode;
    const status = typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 500 ? rawStatus : 500;
    return reply.code(status).send(failure(status === 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST', status === 500 ? 'Erreur interne.' : 'Requête invalide.'));
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(failure('NOT_FOUND', 'Ressource introuvable.')));

  app.get('/api/v1/sessions', async () => ({ sessions: recorder.list().map(publicSession) }));
  app.get<{ Params: { id: string } }>('/api/v1/sessions/:id', async (request, reply) => {
    const session = recorder.list().find((item) => item.id === request.params.id);
    if (!session) return reply.code(404).send(failure('NOT_FOUND', 'Session introuvable.'));
    return { session: publicSession(session) };
  });
  app.post('/api/v1/sessions', async (request, reply) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply.code(400).send(failure('INVALID_REQUEST', 'Pseudo et qualité requis.'));
    const values = body as Record<string, unknown>;
    if (Object.keys(values).some((key) => key !== 'handle' && key !== 'quality') || typeof values.handle !== 'string'
      || !/^@?[a-z0-9._]{1,24}$/i.test(values.handle) || /^@?\.{1,2}$/.test(values.handle)
      || (values.quality !== '360p' && values.quality !== '480p')) {
      return reply.code(400).send(failure('INVALID_REQUEST', 'Pseudo ou qualité invalide.'));
    }
    try {
      const session = await recorder.create(values.handle, values.quality as Quality);
      return reply.code(201).send({ session: publicSession(session) });
    } catch (error) {
      if (error instanceof Error && error.message === 'Cinq sessions maximum.') return reply.code(409).send(failure('CAPACITY', 'Cinq sessions maximum.'));
      return reply.code(503).send(failure('START_FAILED', 'Démarrage impossible. Vérifiez la source et les outils.'));
    }
  });
  app.post<{ Params: { id: string; action: string } }>('/api/v1/sessions/:id/:action', async (request, reply) => {
    const { id, action } = request.params;
    if (!['pause', 'resume', 'stop'].includes(action)) return reply.code(404).send(failure('NOT_FOUND', 'Action introuvable.'));
    if (request.body !== undefined && request.body !== null) return reply.code(400).send(failure('INVALID_REQUEST', 'Cette action ne prend pas de données.'));
    const session = recorder.list().find((item) => item.id === id);
    if (!session) return reply.code(404).send(failure('NOT_FOUND', 'Session introuvable.'));
    const target = recorder.get(id);
    try {
      const snapshot = action === 'pause' ? await target.pause() : action === 'resume' ? await target.resume() : await target.stop();
      return { session: publicSession(snapshot) };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (['Cette session ne peut pas être mise en pause.', 'Cette session ne peut pas être reprise.', 'Le processus précédent est encore en cours d’arrêt.'].includes(message)) {
        return reply.code(409).send(failure('INVALID_STATE', message));
      }
      // No raw exceptions, FFmpeg diagnostics or source URLs cross the API boundary.
      return reply.code(500).send({ ...failure('ACTION_FAILED', 'Action impossible ; fichiers temporaires conservés.'), session: publicSession(target.snapshot()) });
    }
  });
  return app;
}

/** Always bind to IPv4 loopback. No remote or preview binding is supported. */
export async function listenLocalRecorder(app: FastifyInstance, port: number): Promise<string> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Port invalide.');
  return app.listen({ host: '127.0.0.1', port });
}
