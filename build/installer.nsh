!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao Projeção Igreja"
  !define MUI_WELCOMEPAGE_TEXT "O Projeção Igreja organiza e projeta louvores e passagens bíblicas em um monitor auxiliar.$\r$\n$\r$\nNa primeira abertura, conecte à internet para sincronizar a biblioteca mais recente. Depois da sincronização, os conteúdos ficam disponíveis para projeção offline.$\r$\n$\r$\nA instalação é feita para este usuário e não exige escolher uma pasta.$\r$\n$\r$\nClique em Próximo para iniciar."
  !insertmacro MUI_PAGE_WELCOME
!macroend
