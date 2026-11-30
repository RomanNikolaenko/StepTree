; Хуки інсталятора NSIS (tauri.conf.json → bundle.windows.nsis.installerHooks).

; Встановлення в один клік, без жодного «Next»: сторінки привітання, вибору теки, меню «Пуск»,
; перевстановлення й фінішу пропускаються, вікно показує лише прогрес і закривається само.
; Шаблон Tauri уже має такий «пасивний» режим (ключ /P, ним користується вбудований оновлювач) —
; тут ми вмикаємо його й для звичайного запуску інсталятора. Ярлик на робочому столі пасивний
; режим створює сам.
!define MUI_CUSTOMFUNCTION_GUIINIT StepTreeOneClick

; Функція звертається до $PassiveMode, а шаблон оголошує цю змінну вже після цього файла,
; тож саму функцію визначаємо в хуку, який шаблон вставляє пізніше (перед сторінкою фінішу).
!macro NSIS_HOOK_PREFINISHPAGE
  Function StepTreeOneClick
    StrCpy $PassiveMode 1
  FunctionEnd
!macroend

; Сторінки фінішу з галочкою «Запустити» в пасивному режимі немає — запускаємо StepTree самі.
; Під час оновлення з застосунку його перезапускає оновлювач, а тихе встановлення (/S) нічого
; не запускає, тож у цих двох випадках — ні.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $UpdateMode <> 1
  ${AndIfNot} ${Silent}
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
  ${EndIf}
!macroend
