Option Explicit
Dim shell, fso, localDir, appDir, logFile, cmd, result, quote
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
quote = Chr(34)
localDir = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\RELAY"
If Not fso.FolderExists(localDir) Then fso.CreateFolder localDir
appDir = fso.GetParentFolderName(WScript.ScriptFullName)
logFile = localDir & "\launcher.log"
cmd = quote & shell.ExpandEnvironmentStrings("%ComSpec%") & quote & " /d /c " & quote & quote & appDir & "\start-relay.cmd" & quote & " > " & quote & logFile & quote & " 2>&1" & quote
MsgBox "BLR demarre en arriere-plan. Patientez : votre navigateur s'ouvrira quand BLR sera pret.", vbInformation, "BLR"
result = shell.Run(cmd, 0, True)
If result = 0 Then
  shell.Run "http://127.0.0.1:3000", 1, False
Else
  If MsgBox("BLR n'a pas pu demarrer. Voir le journal pour comprendre l'erreur ?" & vbCrLf & "Ne partagez pas les cles ou informations privees.", vbYesNo + vbExclamation, "BLR") = vbYes Then
    shell.Run "notepad.exe " & quote & logFile & quote, 1, False
  End If
End If
