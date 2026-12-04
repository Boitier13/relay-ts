# RELAY sur Windows (version de travail)

Ce projet n'est pas encore un programme d'installation Windows prêt à l'emploi.
Cette méthode utilise Git, Node.js, FFmpeg et yt-dlp déjà installés et accessibles
sur le PC. La diffusion réelle et les scripts Windows doivent encore être testés
sur la machine cible.

## Première installation

1. Ouvrir l'invite de commandes et vérifier `git --version`. Installer Git pour
   Windows si la commande est introuvable ; Node.js, FFmpeg et yt-dlp sont aussi
   nécessaires. Ne transmettre aucune clé ou cookie dans la conversation.
2. Si `C:\relay-ts` n'existe pas déjà :

   ```bat
   git clone --branch arena/ba6dcfb3-relay-ts https://github.com/Boitier13/relay-ts.git C:\relay-ts
   cd /d C:\relay-ts
   scripts\verify-windows.cmd
   scripts\update-windows.cmd
   scripts\start-windows.cmd
   ```

   Ne pas relancer le clonage sur un dossier existant. Le script de mise à jour
   installe les dépendances au premier lancement et construit l'application.
3. Garder la fenêtre du serveur ouverte et ouvrir `http://127.0.0.1:3000` sur
   ce PC. Le script de démarrage limite l'accès à ce PC.
4. Arrêter le direct, puis arrêter RELAY avec Ctrl+C dans la fenêtre du serveur.

## Mises à jour ultérieures

Dans **Système → Mise à jour**, suivre les instructions : arrêter le serveur,
puis lancer `scripts\update-windows.cmd` depuis l'explorateur ou depuis la racine
du projet. La commande met à jour uniquement la branche indiquée ci-dessus,
en avance rapide, à partir du dépôt GitHub configuré. Elle refuse de continuer
si les fichiers suivis ont été modifiés ou si la mise à jour présente un conflit.
Les fichiers `.env`, `config/streamers.yml`, `config/settings.yml`, `data/` et
`logs/` ne sont pas volontairement supprimés. Les dépendances ne sont
réinstallées que si le fichier de verrouillage a changé ou si leur installation
n'est pas connue. La compilation est effectuée après chaque mise à jour. Enfin,
relancer `scripts\start-windows.cmd`.

L'archive ZIP de GitHub ne contient pas l'historique Git et ne peut pas être
mise à jour par ce script : utiliser le clonage pour les mises à jour ultérieures.
Le bouton dans l'interface copie une commande ; il ne peut pas lancer un script
local directement depuis un navigateur et ne vérifie pas automatiquement si une
mise à jour est disponible.
