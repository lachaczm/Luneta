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
!define MUI_WELCOMEPAGE_TITLE "$(LunetaWELCOMEPAGE_TITLE)"
!define MUI_WELCOMEPAGE_TEXT "$(LunetaWELCOMEPAGE_TEXT)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Luneta.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(LunetaFINISHPAGE_RUN_TEXT)"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "$(LunetaUNCONFIRMPAGE_TEXT_TOP)"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Polish"
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"
!define MUI_LANGDLL_WINDOWTITLE "Luneta Universal"
!define MUI_LANGDLL_INFO "Polski / English / Русский"
!define MUI_LANGDLL_ALLLANGUAGES

LangString LunetaWELCOMEPAGE_TITLE ${LANG_POLISH} "Zainstaluj Lunetę Universal ${VERSION}"
LangString LunetaWELCOMEPAGE_TITLE ${LANG_ENGLISH} "Install Luneta Universal ${VERSION}"
LangString LunetaWELCOMEPAGE_TITLE ${LANG_RUSSIAN} "Установка Luneta Universal ${VERSION}"
LangString LunetaWELCOMEPAGE_TEXT ${LANG_POLISH} "Luneta i Codex CLI zostaną zainstalowane dla bieżącego użytkownika w folderze $INSTDIR.$\r$\n$\r$\nSkróty znajdziesz na pulpicie i w menu Start. Przy pierwszym uruchomieniu wybierzesz język, dostawcę i sposób połączenia.$\r$\n$\r$\nJeżeli aktualizujesz aplikację, zamknij wcześniej Lunetę Universal."
LangString LunetaWELCOMEPAGE_TEXT ${LANG_ENGLISH} "Luneta and Codex CLI will be installed for the current user in $INSTDIR. Shortcuts will be added to the desktop and Start menu. At first launch, choose a language and a connection. Close Luneta before updating."
LangString LunetaWELCOMEPAGE_TEXT ${LANG_RUSSIAN} "Luneta и Codex CLI будут установлены для текущего пользователя в $INSTDIR. Ярлыки появятся на рабочем столе и в меню «Пуск». При первом запуске выберите язык и подключение. Перед обновлением закройте Luneta."
LangString LunetaFINISHPAGE_RUN_TEXT ${LANG_POLISH} "Uruchom Lunetę Universal"
LangString LunetaFINISHPAGE_RUN_TEXT ${LANG_ENGLISH} "Launch Luneta Universal"
LangString LunetaFINISHPAGE_RUN_TEXT ${LANG_RUSSIAN} "Запустить Luneta Universal"
LangString LunetaUNCONFIRMPAGE_TEXT_TOP ${LANG_POLISH} "Deinstalator usunie Lunetę Universal, dołączony Codex CLI i skróty aplikacji. Dane użytkownika oraz profile CLI pozostaną na komputerze. Przed kontynuowaniem zamknij Lunetę Universal."
LangString LunetaUNCONFIRMPAGE_TEXT_TOP ${LANG_ENGLISH} "This removes Luneta Universal, its bundled Codex CLI and shortcuts. Your data and CLI profiles will stay on this computer. Close Luneta before continuing."
LangString LunetaUNCONFIRMPAGE_TEXT_TOP ${LANG_RUSSIAN} "Будут удалены Luneta Universal, встроенный Codex CLI и ярлыки. Данные и профили CLI останутся на компьютере. Перед продолжением закройте Luneta."
LangString LunetaClose ${LANG_POLISH} "Zamknij Lunetę Universal oraz jej procesy CLI i spróbuj ponownie."
LangString LunetaClose ${LANG_ENGLISH} "Close Luneta Universal and its CLI processes and try again."
LangString LunetaClose ${LANG_RUSSIAN} "Закройте Luneta Universal и её процессы CLI и повторите попытку."
LangString LunetaFolder ${LANG_POLISH} "Nieprawidłowy folder programu."
LangString LunetaFolder ${LANG_ENGLISH} "Invalid application folder."
LangString LunetaFolder ${LANG_RUSSIAN} "Неверная папка программы."
LangString LunetaTest ${LANG_POLISH} "Podaj oddzielny katalog próby."
LangString LunetaTest ${LANG_ENGLISH} "Specify a separate test directory."
LangString LunetaTest ${LANG_RUSSIAN} "Укажите отдельную папку для тестирования."
LangString LunetaOwner ${LANG_POLISH} "Ten folder jest używany przez inną instalację."
LangString LunetaOwner ${LANG_ENGLISH} "Another installation uses this folder."
LangString LunetaOwner ${LANG_RUSSIAN} "Папка используется другой установкой."
LangString LunetaBusy ${LANG_POLISH} "Folder jest już zajęty. Sprawdź jego zawartość przed instalacją."
LangString LunetaBusy ${LANG_ENGLISH} "The folder is in use. Check its contents before installing."
LangString LunetaBusy ${LANG_RUSSIAN} "Папка занята. Проверьте её содержимое перед установкой."
LangString LunetaWindows ${LANG_POLISH} "Luneta Universal wymaga Windows 11 x64."
LangString LunetaWindows ${LANG_ENGLISH} "Luneta Universal requires Windows 11 x64."
LangString LunetaWindows ${LANG_RUSSIAN} "Для Luneta Universal требуется Windows 11 x64."
LangString LunetaMissing ${LANG_POLISH} "Brak potwierdzenia instalacji w tym folderze."
LangString LunetaMissing ${LANG_ENGLISH} "No installation record in this folder."
LangString LunetaMissing ${LANG_RUSSIAN} "В папке нет подтверждения установки."
LangString LunetaWrite ${LANG_POLISH} "Nie udało się zapisać plików w folderze programu."
LangString LunetaWrite ${LANG_ENGLISH} "Could not write files to the application folder."
LangString LunetaWrite ${LANG_RUSSIAN} "Не удалось записать файлы в папку приложения."
LangString LunetaFailure ${LANG_POLISH} "Instalacja nie powiodła się. Sprawdź dostępne miejsce i zamknij aplikację."
LangString LunetaFailure ${LANG_ENGLISH} "Installation failed. Check available disk space and close the app."
LangString LunetaFailure ${LANG_RUSSIAN} "Ошибка установки. Проверьте место на диске и закройте приложение."
LangString LunetaUninstall ${LANG_POLISH} "Nie udało się usunąć wszystkich plików. Zamknij aplikację i ponów próbę."
LangString LunetaUninstall ${LANG_ENGLISH} "Could not remove all files. Close the app and try again."
LangString LunetaUninstall ${LANG_RUSSIAN} "Не удалось удалить все файлы. Закройте приложение и повторите попытку."

!macro ChooseLanguage
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/LANG=" $1
  ${If} $1 == "pl"
    StrCpy $LANGUAGE ${LANG_POLISH}
  ${ElseIf} $1 == "en"
    StrCpy $LANGUAGE ${LANG_ENGLISH}
  ${ElseIf} $1 == "ru"
    StrCpy $LANGUAGE ${LANG_RUSSIAN}
  ${Else}
    !insertmacro MUI_LANGDLL_DISPLAY
  ${EndIf}
  ClearErrors
!macroend

Var Stage
Var OTA
Var RestoreError
Var InstalledKB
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
      !insertmacro Fail "$(LunetaClose)"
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
      !insertmacro Fail "$(LunetaFolder)"
    ${EndIf}
    StrCpy $Mode "installed"
    StrCpy $DesktopLink "$DESKTOP\Luneta Universal.lnk"
    StrCpy $MenuLink "$SMPROGRAMS\Luneta Universal.lnk"
  ${Else}
    ; Automated smoke test. Keep even the two shortcut fixtures inside its private directory.
    ${IfNot} ${Silent}
    ${OrIf} $INSTDIR == "${DEST}"
    ${OrIf} $INSTDIR == ""
      !insertmacro Fail "$(LunetaTest)"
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
      !insertmacro Fail "$(LunetaOwner)"
    ${EndIf}
  ${ElseIf} ${FileExists} "$INSTDIR\*.*"
    !insertmacro Fail "$(LunetaBusy)"
  ${EndIf}
  !insertmacro CheckClosed "Luneta.exe"
  !insertmacro CheckClosed "resources\cli\bin\codex.exe"
  !insertmacro CheckClosed "resources\cli\bin\codex-exec-server.exe"
  !insertmacro CheckClosed "resources\cli\bin\codex-code-mode-host.exe"
!macroend

Function .onInit
  !insertmacro ChooseLanguage
  ${IfNot} ${AtLeastWin11}
  ${OrIfNot} ${IsNativeAMD64}
    !insertmacro Fail "$(LunetaWindows)"
  ${EndIf}
  StrCpy $OTA 0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/OTA" $1
  ${IfNot} ${Errors}
    StrCpy $OTA 1
  ${EndIf}
  ; The update launches while the app and CLI are still shutting down.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $WaitRetries 80
  ${EndIf}
  !insertmacro Init
  ${If} $OTA == 1
    ${IfNot} ${FileExists} "$INSTDIR\Luneta.exe"
    ${OrIfNot} ${Silent}
    ${OrIfNot} ${FileExists} "${OWNER}"
      !insertmacro Fail "$(LunetaMissing)"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro ChooseLanguage
  !insertmacro Init
  ${IfNot} ${FileExists} "${OWNER}"
    !insertmacro Fail "$(LunetaMissing)"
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

!macro Backup relative
  ${If} ${FileExists} "$INSTDIR\${relative}"
    Rename "$INSTDIR\${relative}" "$Stage\old\${relative}"
    IfErrors rollback
  ${EndIf}
!macroend

!macro Promote relative
  Rename "$Stage\new\${relative}" "$INSTDIR\${relative}"
  IfErrors rollback
!macroend

!macro Restore relative
  ClearErrors
  ${IfNot} ${FileExists} "$Stage\new\${relative}"
    Delete "$INSTDIR\${relative}"
  ${EndIf}
  ${If} ${FileExists} "$Stage\old\${relative}"
    Rename "$Stage\old\${relative}" "$INSTDIR\${relative}"
  ${EndIf}
  ${If} ${Errors}
    StrCpy $RestoreError 1
  ${EndIf}
!macroend

Section "Luneta Universal"
  SetOutPath "$INSTDIR"
  ClearErrors
  GetTempFileName $Stage "$INSTDIR"
  IfErrors failed
  Delete "$Stage"
  CreateDirectory "$Stage\new\.ota"
  IfErrors failed
  FileOpen $0 "$Stage\new\.luneta-universal" w
  FileWrite $0 "Luneta Universal $Mode"
  FileClose $0
  IfErrors staging_failed
  ; Extract everything on the same volume before touching the running installation.
  SetOverwrite try
  !include install.nsh
  SetOutPath "$INSTDIR"
  WriteUninstaller "$Stage\new\Uninstall.exe"
  IfErrors staging_failed
  System::Call 'kernel32::CopyFileW(w "$EXEPATH", w "$Stage\new\.ota\base.bin", i 1) i .r0'
  ${If} $0 == 0
    Goto staging_failed
  ${EndIf}
  ; Windows reports the installed payload plus the cached installer, in KiB.
  StrCpy $InstalledKB "${SIZE_KB}"
  ClearErrors
  FileOpen $0 "$Stage\new\.ota\base.bin" r
  ${IfNot} ${Errors}
    StrCpy $1 0
    FileSeek $0 0 END $1
    FileClose $0
    ${If} $1 > 0
      IntOp $1 $1 / 1024
      IntOp $InstalledKB $InstalledKB + $1
    ${EndIf}
  ${EndIf}
  ClearErrors
  !include commit.nsh
  RMDir /r "$Stage"
  ${If} $Mode == "installed"
    WriteRegStr HKCU "${ARP}" "DisplayName" "Luneta Universal"
    WriteRegStr HKCU "${ARP}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${ARP}" "Publisher" "Luneta"
    WriteRegStr HKCU "${ARP}" "DisplayIcon" "$INSTDIR\Luneta.exe"
    WriteRegStr HKCU "${ARP}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${ARP}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${ARP}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${ARP}" "EstimatedSize" $InstalledKB
    WriteRegDWORD HKCU "${ARP}" "NoModify" 1
    WriteRegDWORD HKCU "${ARP}" "NoRepair" 1
  ${EndIf}
  !insertmacro Shortcut "$DesktopLink" "install"
  !insertmacro Shortcut "$MenuLink" "install"
  ${If} $OTA == 1
  ${AndIf} $Mode == "installed"
    ClearErrors
    Exec '"$INSTDIR\Luneta.exe"'
    IfErrors failed
  ${EndIf}
  Goto complete
rollback:
  StrCpy $RestoreError 0
  !include rollback.nsh
  ; Preserve any backups Windows could not move back.
  ${If} $RestoreError == 1
    Goto failed
  ${EndIf}
staging_failed:
  SetOutPath "$INSTDIR"
  RMDir /r "$Stage"
failed:
  ${If} $OTA == 1
  ${AndIf} $Mode == "installed"
    MessageBox MB_ICONSTOP|MB_OK "$(LunetaFailure)"
  ${EndIf}
  !insertmacro Fail "$(LunetaFailure)"
complete:
SectionEnd

Section "Uninstall"
  SetOutPath "$TEMP"
  ClearErrors
  !include remove.nsh
  ${If} ${Errors}
    !insertmacro Fail "$(LunetaUninstall)"
  ${EndIf}
  !insertmacro Shortcut "$DesktopLink" "uninstall"
  !insertmacro Shortcut "$MenuLink" "uninstall"
  ${If} $Mode == "installed"
    ReadRegStr $0 HKCU "${ARP}" "InstallLocation"
    ${If} $0 == "$INSTDIR"
      DeleteRegKey HKCU "${ARP}"
    ${EndIf}
  ${EndIf}
  Delete "$INSTDIR\.ota\base.bin"
  RMDir "$INSTDIR\.ota"
  Delete "$INSTDIR\Uninstall.exe"
  Delete "${OWNER}"
  !include cleanup.nsh
  RMDir "$INSTDIR"
SectionEnd
