# API locale de l'enregistreur — laboratoire uniquement

Cette API est distincte du service BLR et ne modifie pas ses réglages. Elle
est expérimentale, sans interface ni MSI, et n'a **aucun résolveur TikTok**.
Elle est accessible uniquement sur `127.0.0.1` avec un jeton secret. Les
requêtes ayant une origine navigateur (`Origin`), un hôte non local ou une
adresse distante sont refusées ; aucune autorisation CORS n'est activée.
Un futur client navigateur nécessitera une conception de sécurité adaptée :
il ne peut pas utiliser directement cette version depuis une autre origine.

Le jeton doit être généré aléatoirement (32 octets, 64 caractères
hexadécimaux minuscules), gardé privé et transmis dans l'en-tête
`Authorization: Bearer <jeton>`, jamais dans l'URL. Le service ne consigne ni
les requêtes ni le jeton. Cela limite les accès accidentels mais ne protège pas
contre un programme malveillant ayant accès au compte Windows ou à son
processus. Ne jamais rendre ce service accessible par un proxy ou sur le LAN.

## Tester le service de laboratoire

Utiliser un **fichier MKV de test avec image et son**, et un dossier séparé de
BLR, sans données importantes. Le service rejoue exclusivement ce fichier :
le pseudo et la qualité ne choisissent aucun live et ne modifient pas sa
résolution. Aucun chemin, URL ni argument FFmpeg n'est accepté dans les
requêtes HTTP. Exemple dans PowerShell à la racine du dépôt, avec des chemins
réels à adapter :

```powershell
$env:LOCAL_RECORDER_ROOT = 'C:\chemin-vers-un-dossier-de-test-isole'
$env:LOCAL_RECORDER_FIXTURE = 'C:\chemin-vers-une-video-de-test.mkv'
$env:LOCAL_RECORDER_TOKEN = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:LOCAL_RECORDER_PORT = '43187'
npm run dev:local-recorder-lab
```

FFmpeg et **ffprobe** doivent être accessibles dans le PATH ; les variables
`FFMPEG_BIN` et `FFPROBE_BIN` peuvent indiquer leurs chemins si nécessaire.
Le jeton existe dans cet environnement de développement ; ne pas partager le
terminal ou son contenu. Après un build serveur, le point d'entrée équivalent
est `node dist/local-recorder/lab-server.js`. Pour choisir un port libre à
lancement, définir le port à `0` et lire l'adresse affichée.

L'arrêt normal tente de terminer toutes les sessions après drainage des
requêtes. La fermeture forcée du processus, de Windows, ou une panne peut
interrompre les captures ; cet arrêt n'a pas encore été validé sur le PC
cible. Garder les fichiers temporaires, ne pas compter sur une récupération
automatique.

## Contrat HTTP v1

Toutes les réponses sont en JSON, `Cache-Control: no-store`. Toutes les routes
nécessitent le jeton. Aucun accès sans authentification, y compris en lecture.
Les commandes de pause/reprise/arrêt sont synchrones : attendre la réponse ;
l'assemblage à l'arrêt peut prendre plusieurs minutes. Ne pas répéter une
commande simplement parce que le client a expiré : lire d'abord l'état. Les
commandes d'une même session sont sérialisées.

| Méthode et chemin | Corps JSON | Résultat |
| --- | --- | --- |
| `GET /api/v1/sessions` | aucun | `{ "sessions": [...] }` |
| `GET /api/v1/sessions/:id` | aucun | `{ "session": {...} }` ou 404 |
| `POST /api/v1/sessions` | `{ "handle": "exemple", "quality": "360p" }` | 201 et `{ "session": {...} }` |
| `POST /api/v1/sessions/:id/pause` | aucun | session mise en pause |
| `POST /api/v1/sessions/:id/resume` | aucun | session reprise |
| `POST /api/v1/sessions/:id/stop` | aucun | session finalisée ou erreur |

Le pseudo accepte les lettres ASCII, chiffres, point et soulignement, 1 à 24
caractères, avec `@` facultatif. Qualités acceptées : `360p` et `480p`. Un
sixième démarrage est refusé avec 409 tant que cinq sessions occupent les
places, y compris pendant le démarrage, la pause ou un arrêt incomplet. Des
champs supplémentaires sont refusés. Une création répond 201 quand le
processus est lancé, **pas quand l'image et le son sont confirmés**.

Une session contient `id`, `handle`, `requestedQuality`, `actualQuality`,
`state`, `parts`, `output` et `error`. `actualQuality` vaut toujours `null`
actuellement : la qualité réelle n'est pas mesurée. `parts` est un décompte
des parties découvertes lors des transitions, pas un compteur temps réel.
`output` est le chemin local de la vidéo finale, ou `null` ; les erreurs sont
filtrées pour éviter d'exposer des données sensibles. États possibles :
`starting`, `recording`, `pausing`, `paused`, `finalizing`, `finished`,
`interrupted`, `error`. `recording` indique une progression FFmpeg, pas une
preuve d'intégrité complète ; `interrupted` ne signifie pas que le live est
certainement terminé.

Les erreurs ont la forme `{ "error": { "code": "...", "message": "..." } }`.
Les principales réponses sont 400 (requête invalide), 401 (jeton incorrect),
403 (origine ou accès interdit), 404 (session/action inconnue), 409 (limite ou
état incompatible), 503 (démarrage échoué) et 500 (échec d'une action ou
interne). Lors d'un échec de pause/reprise/arrêt, la réponse peut aussi inclure
`session`, et les fichiers temporaires sont conservés. Aucune suppression,
récupération, bibliothèque ou historique persistant n'est exposé : la liste des
sessions ne survit pas au redémarrage. La documentation décrit l'API du
prototype, non une version stable ou une garantie contre les pertes.
