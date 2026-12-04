# Enregistreur local — prototype technique, non prêt à l'emploi

Ce prototype est isolé de BLR. Il ne modifie ni la diffusion YouTube, ni ses
fichiers de configuration, ni son répertoire de données. Un service API
expérimental indépendant existe pour les développeurs. Un petit outil Windows
d'essai est fourni séparément ; il ne constitue pas l'application définitive
et aucun MSI de l'enregistreur n'est encore fourni. Ne pas l'utiliser
pour une capture importante : la récupération après incident reste
expérimentale et peut échouer ou perdre une partie du live.

## Première étape : laboratoire local

`src/local-recorder/experimental.ts` constitue un début de moteur, utilisé
par les tests et les services expérimentaux. Un adaptateur TikTok public est
branché à un service distinct activé explicitement. Il est **non validé sur
un vrai live** : les essais utilisent uniquement des réponses simulées et
des fichiers synthétiques, pas de live ni de réseau.
Les éventuels futurs accès TikTok restent soumis aux autorisations du créateur
et aux conditions applicables de la plateforme. Ne pas contourner les
restrictions d'accès ; le fait que BLR ait techniquement fonctionné ne prouve
pas l'autorisation d'un accès automatisé.

Le prototype limite le nombre de sessions non terminées à cinq et maintient
un processus et un état propres à chacune. Au démarrage et à la reprise, il
écrit des segments MKV sous `.parts/<id>/run-.../`; pause demande à FFmpeg de
finaliser le segment en cours, arrêt vérifie les pistes et essaie d'assembler sans
réencodage dans un seul fichier MKV. Chaque entrée doit contenir vidéo ET
audio. Les premiers paquets audio et vidéo sont contrôlés ; cela ne prouve pas
que tout le contenu est valide ou audible. Les métadonnées des codecs sont
comparées de façon prudente, et une vérification de durée approximative est
faite. Ce ne sont pas des garanties d'intégrité ni de synchronisation.

Les parties et le manifeste local sont conservés même après un assemblage
réussi : c'est prudent pour cette étape mais consomme de l'espace disque. En
cas d'erreur, aucune partie n'est volontairement effacée. Le prototype ne
nettoie pas automatiquement les fichiers ; le fichier final et le résultat
intermédiaire assemblé utilisent un lien physique sur le même volume (testé avec des fichiers synthétiques sous Linux et dans une machine Windows
automatisée ; les autres systèmes de fichiers restent à vérifier).
L'utilisateur ne doit pas effacer de fichiers manuellement sans comprendre
l'état de la session.

## Limites importantes

- La durée visée des segments est de cinq minutes par défaut ; la coupure
  dépend des images clés du flux, donc peut être plus tardive. Le dernier
  segment peut être endommagé ou perdu après un arrêt brutal.
- Pas de récupération automatique ni de commande utilisateur. Une fonction
  expérimentale, réservée aux développeurs et nécessitant une confirmation
  explicite, essaie d'assembler des segments après interruption. Elle refuse
  les processus éventuellement encore actifs ou un état incertain, exclut
  par prudence le dernier segment sauf session en pause, conserve tous les
  originaux et nomme le résultat « recupere-incomplet ». Les vérifications
  ne garantissent ni la lecture complète ni la synchronisation ; un processus
  réutilisant un ancien numéro peut bloquer la récupération par prudence.
  Un verrou de récupération laissé après plantage exige une inspection
  manuelle ; ne pas le supprimer si une opération peut être en cours.
- Pas de reconnexion automatique, surveillance d'espace libre, notification,
  bibliothèque utilisateur ni interface. Le choix de qualité dépend des
  métadonnées du résolveur ; la résolution mesurée n'est connue qu'après la
  vérification d'une partie fermée ou du fichier final.
- Le fonctionnement sur un live TikTok, la performance sur l'OptiPlex,
  une panne réelle du PC et les changements de codecs restent à tester.
- L'assemblage ne réencode pas. Des parties incompatibles ou invérifiables
  sont conservées et provoquent une erreur ; aucune vidéo finale n'est publiée.
- Sur Windows, les prérequis du prototype incluent **ffmpeg et ffprobe** dans
  le PATH. L'utilisateur a confirmé ffmpeg, mais pas encore ffprobe.

## Tests développeur

Les tests FFmpeg réels sont volontairement ignorés si leurs chemins ne sont pas
fournis. Avec deux binaires locaux :

```sh
FFMPEG_TEST_BIN=/chemin/ffmpeg FFPROBE_TEST_BIN=/chemin/ffprobe \
  npx vitest run tests/local-recorder.test.ts
```

Ils fabriquent des vidéos et sons synthétiques, vérifient pause/reprise, une
sortie unique, l'absence de son, les formats incompatibles et cinq sessions en
parallèle, la segmentation, une interruption forcée simulée et l'API. Le workflow Windows correspondant effectue les mêmes essais dans
une machine temporaire. Ces essais ne sont pas une validation d'un live réel.


## API locale expérimentale (développeurs)

Le contrat est décrit dans [`LOCAL-RECORDER-API-FR.md`](LOCAL-RECORDER-API-FR.md).
Le service de laboratoire ne lit qu'un fichier de test local explicitement
configuré par le développeur. Un service distinct pour les lives publics est
expérimental et désactivé par défaut ; aucun ne doit être exposé sur le réseau
ni utilisé pour une capture importante.


## Essai court Windows séparé

Le workflow Windows fabrique l'artefact `Essai-Enregistreur-Windows`, un ZIP
non signé contenant une interface de test temporaire et uniquement le code
nécessaire au diagnostic. Il ne s'installe pas et ne touche pas aux données ou
à la configuration BLR. Extraire entièrement le ZIP, puis lancer
`Essai-live.vbs` : une petite fenêtre apparaît sans console CMD visible.

L'essai exige la confirmation de l'autorisation du créateur et du respect des
conditions applicables, puis capture une seule source pendant environ 30 s.
Il demande 500 Mo libres avant capture et tente de s'arrêter si l'espace passe
sous 100 Mo. La recherche, les vérifications et la finalisation peuvent durer
plus longtemps ; un arrêt bloqué ou une panne ne peut pas garantir ce délai.
Le dossier est `%LOCALAPPDATA%\Essai-Enregistreur\essais`, distinct de BLR.
Un verrou empêche plusieurs essais simultanés ; après une panne, un verrou
restant doit être inspecté, jamais supprimé si un processus est encore actif.

L'outil exige Node.js, FFmpeg, FFprobe et yt-dlp dans le PATH. Il affiche quel
outil manque ; ne pas supposer qu'il faut tout réinstaller. Les fichiers
intermédiaires restent conservés ; l'échantillon audio et la résolution sont
contrôlés mais l'utilisateur doit lire et écouter la vidéo. Aucun vrai live
ni l'interface Windows interactive sur le PC cible n'a encore été testé. Les
DNS, redirections et playlists distantes ne sont pas isolés complètement :
ne pas utiliser de sources non fiables ni un environnement sensible.
