; O Windows guarda o icone pelo caminho do executavel. Depois de instalar ou atualizar, o shell
; pode continuar mostrando o icone antigo no atalho e na barra de tarefas. SHChangeNotify com
; SHCNE_ASSOCCHANGED manda o Explorer recarregar os icones, sem reiniciar o processo.
!macro customInstall
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
