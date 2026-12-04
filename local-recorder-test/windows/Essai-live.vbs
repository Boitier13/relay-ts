Option Explicit
Dim fso, shell, dir, scriptPath, command
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
scriptPath = fso.BuildPath(dir, "essai-live.ps1")
command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File """ & scriptPath & """"
shell.Run command, 0, False
