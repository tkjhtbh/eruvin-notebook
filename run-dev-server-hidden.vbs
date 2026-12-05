' Starts the notebook server in the background (no window) from this folder.
' Used by the Windows Startup shortcut so http://localhost:5173/ always answers.
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
shell.Run "cmd /c npm run dev", 0, False
