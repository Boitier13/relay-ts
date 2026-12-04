Option Explicit
Dim fso, shell, env, dir, scriptPath, command, code, smoke
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
Set env = shell.Environment("PROCESS")
smoke = (env("ESSAI_ENREGISTREUR_GUI_SMOKE") = "1")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
scriptPath = fso.BuildPath(dir, "essai-live.ps1")

If Not fso.FileExists(scriptPath) Then
  If Not smoke Then MsgBox "Le fichier essai-live.ps1 est introuvable. Extrayez tout le contenu du ZIP dans un dossier avant de relancer l'essai.", vbExclamation, "Essai enregistreur"
  WScript.Quit 1
End If

command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File """ & scriptPath & """"
On Error Resume Next
' Keep the host alive while the window is open, so an early PowerShell failure is visible.
code = shell.Run(command, 0, True)
If Err.Number <> 0 Then
  On Error GoTo 0
  If Not smoke Then MsgBox "Impossible de lancer la fenetre d'essai. Verifiez que le ZIP a ete entierement extrait, puis partagez ce message pour obtenir de l'aide.", vbExclamation, "Essai enregistreur"
  WScript.Quit 1
End If
On Error GoTo 0
If code <> 0 Then
  If Not smoke Then MsgBox "La fenetre d'essai n'a pas pu demarrer. Verifiez que tous les fichiers du ZIP sont presents dans le meme dossier. BLR est une application distincte.", vbExclamation, "Essai enregistreur"
  WScript.Quit 1
End If
WScript.Quit 0
