# BLR — lanceur Windows expérimental

Le MSI installe les raccourcis « BLR » et « Arreter BLR » dans le menu Démarrer.
Au premier démarrage le lanceur clone le dépôt sous `%LOCALAPPDATA%\RELAY\app`,
installe les dépendances et compile. Les prérequis sont Git, Node.js 22+, FFmpeg,
yt-dlp et Internet. La fenêtre CMD est masquée ; le navigateur s'ouvre lorsque
le serveur répond. Le raccourci d'arrêt demande confirmation et sollicite un
arrêt propre de BLR et de ses processus ; vérifier aussi YouTube Studio.

Les notifications Windows couvrent les interruptions/reprises de source et de
sortie, les erreurs et l'enregistrement local. Elles ne prouvent pas la fin du
live ni la réception par YouTube. Les notifications peuvent être bloquées par
les réglages Windows ou l'assistant de concentration. Leur fonctionnement n'a
pas encore été testé sous Windows. Un message est inscrit dans
`%LOCALAPPDATA%\RELAY\app\logs\blr-background.log` si leur lancement échoue.
Le son dépend des réglages Windows. Pas de démarrage automatique avec Windows.

L'ancien lanceur MSI doit être mis à niveau une fois pour installer ces nouveaux
raccourcis. D'abord arrêter le live, RELAY et vérifier YouTube Studio, puis
mettre à jour le clone avec `%LOCALAPPDATA%\RELAY\app\scripts\update-windows.cmd`.
Installer ensuite le nouveau MSI sans supprimer le clone ou les données. Les
mises à jour suivantes du code restent possibles via le même script. Le clone,
les clés et les réglages ne sont pas supprimés par la désinstallation du MSI.

Journaux : `%LOCALAPPDATA%\RELAY\launcher.log` (lancement),
`%LOCALAPPDATA%\RELAY\app\logs\blr-background.log` (serveur) ; ils peuvent
contenir des informations privées, à vérifier avant partage. Si l'application
ne démarre pas, le lanceur propose d'ouvrir le premier journal.

Le MSI n'est pas signé. La compilation ne remplace pas un essai complet sous
Windows : raccourcis, mise à niveau, notifications, arrêt et rediffusion doivent
être validés. Le workflow construit un artefact téléchargeable. Avec WiX 4 :

```
wix build installer/windows/relay.wxs -arch x64 -o BLR-Windows.msi
```
