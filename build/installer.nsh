; Halo installer: a "Licence key" page after choosing the folder and before anything is installed.
; The key is checked online (build\activate.ps1) and the licence it returns is saved for Halo, so Halo opens
; already activated and never asks. A computer that already has a licence skips the page (updates, reinstalls).
!include MUI2.nsh
!include nsDialogs.nsh
!include LogicLib.nsh
!define HALO_SERVER "https://halo-keys.halo-keys.workers.dev"

!macro customPageAfterChangeDir
  Page custom HaloKeyPage HaloKeyLeave
!macroend

!ifndef BUILD_UNINSTALLER
Var HaloKeyBox
Var HaloKeyMsg

Function HaloKeyPage
  ${If} ${FileExists} "$APPDATA\halo\licence.json"
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Licence key" "Enter the 16-character key you were given to install Halo."
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 20u "Type or paste your Halo licence key. It is checked online, so this computer needs an internet connection."
  Pop $0
  ${NSD_CreateText} 0 28u 100% 15u ""
  Pop $HaloKeyBox
  SendMessage $HaloKeyBox ${EM_SETLIMITTEXT} 24 0
  CreateFont $1 "Consolas" 13 700
  SendMessage $HaloKeyBox ${WM_SETFONT} $1 1
  ${NSD_CreateLabel} 0 50u 100% 28u ""
  Pop $HaloKeyMsg
  ${NSD_CreateLabel} 0 118u 100% 12u "Don't have a key? Ask the person who gave you Halo for one."
  Pop $0
  ${NSD_SetFocus} $HaloKeyBox
  nsDialogs::Show
FunctionEnd

Function HaloKeyLeave
  ${NSD_GetText} $HaloKeyBox $1
  ${If} $1 == ""
    ${NSD_SetText} $HaloKeyMsg "Please enter your licence key."
    Abort
  ${EndIf}
  GetDlgItem $6 $HWNDPARENT 1
  EnableWindow $6 0
  ${NSD_SetText} $HaloKeyMsg "Checking the key..."
  InitPluginsDir
  File "/oname=$PLUGINSDIR\activate.ps1" "${BUILD_RESOURCES_DIR}\activate.ps1"
  nsExec::ExecToStack 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\activate.ps1" -Key "$1" -Server "${HALO_SERVER}" -Out "$APPDATA\halo\licence.json" -Ver "${VERSION}"'
  Pop $2
  Pop $3
  EnableWindow $6 1
  StrCpy $4 $3 2
  ${If} $4 == "OK"
    Return
  ${EndIf}
  StrCpy $4 $3 4
  ${If} $4 == "ERR:"
    StrCpy $5 $3 "" 4
    ${NSD_SetText} $HaloKeyMsg "$5"
  ${Else}
    ${NSD_SetText} $HaloKeyMsg "Couldn't reach the licence server. Check the internet connection and press Next again."
  ${EndIf}
  Abort
FunctionEnd
!endif
