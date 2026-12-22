; The installer asks whether to put a shortcut on the desktop. The Start menu entry is always made: Windows shows
; the program's notifications only for a program that has one.
!ifndef BUILD_UNINSTALLER
  ; "" while the page was not shown (a silent install or an update), which leaves the shortcuts as they are.
  Var desktopShortcut
  Var desktopShortcutBox
!endif

!macro customPageAfterChangeDir
  !include nsDialogs.nsh

  Function shortcutsPageShow
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ${If} $LANGUAGE == 1040
      !insertmacro MUI_HEADER_TEXT "Collegamenti" "Dove trovare il programma"
      StrCpy $0 "Crea un collegamento sul desktop"
    ${Else}
      !insertmacro MUI_HEADER_TEXT "Shortcuts" "Where to find the program"
      StrCpy $0 "Create a desktop shortcut"
    ${EndIf}
    nsDialogs::Create 1018
    Pop $1
    ${NSD_CreateCheckbox} 0 0 100% 12u "$0"
    Pop $desktopShortcutBox
    ; Ticked, unless an installed copy has none: that was a choice.
    ReadRegStr $2 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $desktopShortcut == "0"
    ${OrIf} $desktopShortcut == ""
    ${AndIf} $2 != ""
    ${AndIfNot} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
      ${NSD_Uncheck} $desktopShortcutBox
    ${Else}
      ${NSD_Check} $desktopShortcutBox
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function shortcutsPageLeave
    ${NSD_GetState} $desktopShortcutBox $0
    ${If} $0 == ${BST_CHECKED}
      StrCpy $desktopShortcut "1"
    ${Else}
      StrCpy $desktopShortcut "0"
    ${EndIf}
  FunctionEnd

  Page custom shortcutsPageShow shortcutsPageLeave
!macroend

; Closes a program that is open before its files are replaced or removed. electron-builder's own check ends it by force
; after a second; `--quit` lets it tell the phones, store everything and write its backup. It is never ended by force.
!define CLOSE_CHECK_MS 500
!define CLOSE_CHECKS 60

!macro findProgram RESULT
  nsExec::Exec '"$SYSDIR\cmd.exe" /C tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /NH | findstr /B /I /C:"${APP_EXECUTABLE_FILENAME}"'
  Pop ${RESULT}
!macroend

!macro customCheckAppRunning
  !insertmacro findProgram $R0
  ${If} $R0 == 0
    ${IfNot} ${isUpdated}
    ${AndIf} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL`
      Quit
    ${EndIf}
    ; The copy that is open may be in another folder than the one just chosen.
    StrCpy $R2 $INSTDIR
    !ifndef BUILD_UNINSTALLER
      ReadRegStr $R3 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${If} $R3 != ""
        StrCpy $R2 $R3
      ${EndIf}
    !endif
    ${Do}
      ; As the user who opened it: the installer runs as administrator, which can be another account.
      ${If} ${FileExists} "$R2\${APP_EXECUTABLE_FILENAME}"
        ${StdUtils.ExecShellAsUser} $R1 "$R2\${APP_EXECUTABLE_FILENAME}" "open" "--quit"
      ${EndIf}
      ${For} $R1 1 ${CLOSE_CHECKS}
        Sleep ${CLOSE_CHECK_MS}
        !insertmacro findProgram $R0
        ${If} $R0 != 0
          ${ExitFor}
        ${EndIf}
      ${Next}
      ${If} $R0 != 0
        ${ExitDo}
      ${EndIf}
      ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDCANCEL`
        SetErrorLevel 2
        Quit
      ${EndIf}
    ${Loop}
  ${EndIf}
!macroend

; The program's own firewall rule: phones on the local
; subnet only, on private and public networks, since Windows often calls a home network public.
!macro customInstall
  ${If} $desktopShortcut == "0"
    WinShell::UninstShortcut "$newDesktopLink"
    Delete "$newDesktopLink"
  ${ElseIf} $desktopShortcut == "1"
  ${AndIfNot} ${FileExists} "$newDesktopLink"
    CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ClearErrors
  ${EndIf}
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Twentide"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Twentide" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP profile=private,public remoteip=localsubnet enable=yes'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Twentide"'
!macroend
