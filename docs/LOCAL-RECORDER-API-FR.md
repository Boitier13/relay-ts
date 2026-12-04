# API locale de l'enregistreur — laboratoire uniquement

Cette API est distincte du service BLR et ne modifie pas ses réglages. Elle
est expérimentale, sans interface ni MSI. Un adaptateur TikTok public est
branché à un point d'entrée séparé, mais **n'a pas été testé sur un vrai live**.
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
`audioSampleVerified`, `state`, `parts`, `output` et `error`. `actualQuality`
est `null` tant qu'aucun segment fermé n'a pu être vérifié ; après une pause
il donne la largeur et la hauteur mesurées du dernier segment vérifié, et après
finalisation celles du fichier final. À la reprise il redevient `null`, car la
source peut avoir changé. Ce n'est pas une mesure continue pendant le live.
`audioSampleVerified` vaut `true` lorsque des paquets audio ont été détectés
dans les premières secondes de ce fichier ; sinon `null`. Cela ne garantit
pas que toute la vidéo contient un son correct. `parts` est un décompte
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


## Adaptateur TikTok public — essai technique non validé

Le point d'entrée `src/local-recorder/public-live-server.ts` relie l'API au
résolveur `yt-dlp` pour les lives publics, uniquement à la demande et sans
surveillance. Il réutilise des fonctions du dépôt mais n'utilise ni les données
ni les cookies BLR, ni la configuration personnelle de yt-dlp, et ne tente
pas le repli non officiel de BLR. Il n'effectue aucune authentification ni
contournement d'accès. L'autorisation du créateur et les conditions de TikTok
applicables doivent être respectées ; une page publique ne suffit pas à prouver
que l'accès automatisé est autorisé.

Ce mode est désactivé par défaut. Pour un développeur, après configuration du
jeton et d'un dossier isolé comme ci-dessus, l'activation explicite est
`LOCAL_RECORDER_EXPERIMENTAL_PUBLIC_LIVE=1` puis
`npm run dev:local-recorder-live-experimental`. En production compilée, le
point d'entrée serait `node dist/local-recorder/public-live-server.js` ; ce
n'est pas un installateur ni une version prête à l'emploi. `YTDLP_BIN` est
facultatif et vaut `yt-dlp` par défaut.

Le résolveur ne choisit que des formats de live déclaré, avec résolution
indiquée dans les métadonnées, compatibles avec la limite demandée sur le
petit côté de l'image (portrait ou paysage). Il exclut les formats déclarés
sans son, mais un codec audio inconnu est accepté : seule l'inspection des
fichiers peut confirmer la présence d'un échantillon audio. Si aucun format ne
correspond, il échoue au lieu de choisir silencieusement plus grand. Les
métadonnées peuvent être absentes ou inexactes, et une source peut changer de
format ; le flux sélectionné n'est pas réencodé. Certains lives publics ne
seront donc pas accessibles ou seront refusés. Une résolution annoncée ne
constitue pas une résolution mesurée.

Aucune requête réelle à TikTok n'a été effectuée dans les tests. Les réponses
et URL de ces tests sont fictives ; le parcours média utilise un fichier local
synthétique. Des URL HTTPS obtenues du résolveur sont transmises à FFmpeg et
peuvent être visibles dans la liste des processus locaux. Les vérifications
simples d'URL ne constituent pas une isolation réseau complète : les DNS,
redirections et playlists distantes ne sont pas filtrés. Ne pas utiliser ce
prototype avec des sources non fiables ou dans un environnement sensible.
La compatibilité des en-têtes réseau, la stabilité et le fonctionnement sur le
PC cible doivent encore être vérifiés avant tout usage réel.
