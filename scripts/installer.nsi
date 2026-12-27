Unicode true
RequestExecutionLevel user
ManifestSupportedOS all
SetCompressor zlib
CRCCheck force
Name "Luneta Universal"
OutFile "${SETUP}"
!define DEST "$LOCALAPPDATA\Programs\Luneta Universal"
!define ARP "Software\Microsoft\Windows\CurrentVersion\Uninstall\LunetaUniversal"
!define OWNER "$INSTDIR\.luneta-universal"
InstallDir "${DEST}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1045 "ProductName" "Luneta Universal"
VIAddVersionKey /LANG=1045 "FileDescription" "Instalator Lunety Universal"
VIAddVersionKey /LANG=1045 "LegalCopyright" "Luneta · 2026"
VIAddVersionKey /LANG=1045 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1045 "ProductVersion" "${VERSION}"
BrandingText "Luneta Universal ${VERSION}"

!include MUI2.nsh
!include FileFunc.nsh
!include WinVer.nsh
!include x64.nsh
!include Win\COM.nsh
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEPAGE_TITLE "Zainstaluj Lunetę Universal ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Luneta i Codex CLI zostaną zainstalowane dla bieżącego użytkownika w folderze $INSTDIR.$\r$\n$\r$\nSkróty znajdziesz na pulpicie i w menu Start. Przy pierwszym uruchomieniu wybierzesz własnego dostawcę i sposób połączenia.$\r$\n$\r$\nJeżeli aktualizujesz aplikację, zamknij wcześniej Lunetę Universal."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Luneta.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Uruchom Lunetę Universal"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Deinstalator usunie Lunetę Universal, dołączony Codex CLI i skróty aplikacji. Dane użytkownika oraz profile CLI pozostaną na komputerze. Przed kontynuowaniem zamknij Lunetę Universal."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Polish"

Var Mode
Var WaitRetries
Var DesktopLink
Var MenuLink

!macro Fail reason
  MessageBox MB_ICONSTOP|MB_OK "${reason}" /SD IDOK
  SetErrorLevel 2
  Abort
!macroend

!macro CheckClosed relative
  ${If} ${FileExists} "$INSTDIR\${relative}"
    !define WaitLabel "retry_${__LINE__}"
    ${WaitLabel}:
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${relative}", i 0x40000000, i 1, p 0, i 3, i 0, p 0) p .r0'
    ${If} $0 P= -1
      ${If} $WaitRetries > 0
        IntOp $WaitRetries $WaitRetries - 1
        Sleep 250
        Goto ${WaitLabel}
      ${EndIf}
      !insertmacro Fail "Zamknij Lunetę Universal oraz jej procesy CLI i spróbuj ponownie."
    ${EndIf}
    !undef WaitLabel
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
!macroend

!macro Init
  SetShellVarContext current
  SetRegView 64
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/ISOLATED" $1
  ${If} ${Errors}
    ${If} $INSTDIR != "${DEST}"
      !insertmacro Fail "Nieprawidłowy folder programu."
    ${EndIf}
    StrCpy $Mode "installed"
    StrCpy $DesktopLink "$DESKTOP\Luneta Universal.lnk"
    StrCpy $MenuLink "$SMPROGRAMS\Luneta Universal.lnk"
  ${Else}
    ; Automated smoke test. Keep even the two shortcut fixtures inside its private directory.
    ${IfNot} ${Silent}
    ${OrIf} $INSTDIR == "${DEST}"
    ${OrIf} $INSTDIR == ""
      !insertmacro Fail "Podaj oddzielny katalog próby."
    ${EndIf}
    StrCpy $Mode "isolated"
    StrCpy $DesktopLink "$INSTDIR\test-desktop.lnk"
    StrCpy $MenuLink "$INSTDIR\test-menu.lnk"
  ${EndIf}
  ClearErrors
  ${If} ${FileExists} "${OWNER}"
    StrCpy $1 ""
    FileOpen $0 "${OWNER}" r
    FileRead $0 $1
    FileClose $0
    ${If} $1 != "Luneta Universal $Mode"
      !insertmacro Fail "Ten folder jest używany przez inną instalację."
    ${EndIf}
  ${ElseIf} ${FileExists} "$INSTDIR\*.*"
    !insertmacro Fail "Folder jest już zajęty. Sprawdź jego zawartość przed instalacją."
  ${EndIf}
  !insertmacro CheckClosed "Luneta.exe"
  !insertmacro CheckClosed "resources\cli\bin\codex.exe"
  !insertmacro CheckClosed "resources\cli\bin\codex-exec-server.exe"
  !insertmacro CheckClosed "resources\cli\bin\codex-code-mode-host.exe"
!macroend

Function .onInit
  ${IfNot} ${AtLeastWin11}
  ${OrIfNot} ${IsNativeAMD64}
    !insertmacro Fail "Luneta Universal wymaga Windows 11 x64."
  ${EndIf}
  ; The update launches while the app and CLI are still shutting down.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $WaitRetries 80
  ${EndIf}
  !insertmacro Init
FunctionEnd

Function un.onInit
  !insertmacro Init
  ${IfNot} ${FileExists} "${OWNER}"
    !insertmacro Fail "Brak potwierdzenia instalacji w tym folderze."
  ${EndIf}
FunctionEnd

; Leave an existing shortcut to another application alone, even if the name matches.
!macro Shortcut link action
  StrCpy $4 ""
  ${If} ${FileExists} "${link}"
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${If} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${If} $1 P<> 0
        ${IPersistFile::Load} $1 '("${link}",0).r2'
        ${If} $2 = 0
          ${IShellLink::GetPath} $0 '(.r4,${NSIS_MAX_STRLEN},0,4)'
        ${EndIf}
        ${IUnknown::Release} $1 ""
      ${EndIf}
      ${IUnknown::Release} $0 ""
    ${EndIf}
  ${EndIf}
  !if "${action}" == "install"
    ${If} $4 == "$INSTDIR\Luneta.exe"
    ${OrIfNot} ${FileExists} "${link}"
      CreateShortCut "${link}" "$INSTDIR\Luneta.exe" "" "$INSTDIR\Luneta.exe" 0
    ${EndIf}
  !else
    ${If} $4 == "$INSTDIR\Luneta.exe"
      Delete "${link}"
    ${EndIf}
  !endif
!macroend

Section "Luneta Universal"
  SetOutPath "$INSTDIR"
  ClearErrors
  FileOpen $0 "${OWNER}" w
  FileWrite $0 "Luneta Universal $Mode"
  FileClose $0
  ${If} ${Errors}
    !insertmacro Fail "Nie udało się zapisać plików w folderze programu."
  ${EndIf}
  !include install.nsh
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} ${Errors}
    !insertmacro Fail "Instalacja nie powiodła się. Sprawdź dostępne miejsce i zamknij aplikację."
  ${EndIf}
  ${If} $Mode == "installed"
    WriteRegStr HKCU "${ARP}" "DisplayName" "Luneta Universal"
    WriteRegStr HKCU "${ARP}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${ARP}" "Publisher" "Luneta"
    WriteRegStr HKCU "${ARP}" "DisplayIcon" "$INSTDIR\Luneta.exe"
    WriteRegStr HKCU "${ARP}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${ARP}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${ARP}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${ARP}" "EstimatedSize" ${SIZE_KB}
    WriteRegDWORD HKCU "${ARP}" "NoModify" 1
    WriteRegDWORD HKCU "${ARP}" "NoRepair" 1
  ${EndIf}
  !insertmacro Shortcut "$DesktopLink" "install"
  !insertmacro Shortcut "$MenuLink" "install"
SectionEnd

Section "Uninstall"
  SetOutPath "$TEMP"
  ClearErrors
  !include remove.nsh
  ${If} ${Errors}
    !insertmacro Fail "Nie udało się usunąć wszystkich plików. Zamknij aplikację i ponów próbę."
  ${EndIf}
  !insertmacro Shortcut "$DesktopLink" "uninstall"
  !insertmacro Shortcut "$MenuLink" "uninstall"
  ${If} $Mode == "installed"
    ReadRegStr $0 HKCU "${ARP}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      DeleteRegKey HKCU "${ARP}"
    ${EndIf}
  ${EndIf}
  Delete "$INSTDIR\Uninstall.exe"
  Delete "${OWNER}"
  !include cleanup.nsh
  RMDir "$INSTDIR"
SectionEnd
