Option Explicit
Dim shell, fso, root, script, cmd, result, quote
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
quote = Chr(34)
root = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\RELAY\app"
script = root & "\scripts\desktop-manager.mjs"
If Not fso.FileExists(script) Then
  MsgBox "BLR en arriere-plan est introuvable. Si une fenetre noire est ouverte, arretez-la avec Ctrl+C.", vbExclamation, "BLR"
  WScript.Quit 1
End If
If MsgBox("Arreter BLR et la retransmission en cours ? Verifiez aussi YouTube Studio apres l'arret.", vbYesNo + vbQuestion, "BLR") <> vbYes Then WScript.Quit 0
cmd = quote & shell.ExpandEnvironmentStrings("%ComSpec%") & quote & " /d /c node " & quote & script & quote & " stop"
result = shell.Run(cmd, 0, True)
If result = 0 Then
  MsgBox "BLR est arrete. Verifiez aussi que le direct est termine dans YouTube Studio.", vbInformation, "BLR"
Else
  MsgBox "BLR n'a pas pu etre arrete. Il n'est peut-etre pas lance en arriere-plan. Si une fenetre noire est ouverte, arretez-la avec Ctrl+C.", vbExclamation, "BLR"
End If
