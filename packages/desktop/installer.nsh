; The program's own firewall rule: phones on the local
; subnet only, on private and public networks, since Windows often calls a home network public.
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Twentide"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Twentide" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" protocol=TCP profile=private,public remoteip=localsubnet enable=yes'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Twentide"'
!macroend
