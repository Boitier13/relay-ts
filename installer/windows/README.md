# Lanceur MSI Windows — expérimental

Le MSI installe un raccourci dans le menu Démarrer. Il ne contient pas encore
l'application : au premier lancement, le raccourci clone la branche de travail
et installe ses dépendances dans `%LOCALAPPDATA%\RELAY\app`. L'ordinateur doit
avoir Git pour Windows, Node.js 22+, FFmpeg et yt-dlp dans le PATH et disposer
d'Internet. Le démarrage, la diffusion et le MSI n'ont pas été validés sur la
machine de l'utilisateur. Le MSI n'est pas signé numériquement.

Le dossier du clone, les clés et les réglages ne font pas partie des fichiers
MSI et ne sont pas supprimés par la désinstallation du raccourci. Après le
premier lancement, l'onglet Système → Mise à jour explique comment exécuter
`%LOCALAPPDATA%\RELAY\app\scripts\update-windows.cmd` après l'arrêt de RELAY.
La mise à jour reste manuelle ; elle utilise Git et ne réinstalle les
bibliothèques que si nécessaire.

Le workflow `Build Windows MSI` compile le lanceur avec WiX 4 sur Windows et
publie un artefact GitHub Actions. Pour construire localement avec WiX 4 :

```
wix build installer/windows/relay.wxs -arch x64 -o RELAY-Windows.msi
```
Test de compilation Windows.
