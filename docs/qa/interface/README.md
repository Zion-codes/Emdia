# Homologação do novo visual do Em Dia

A tarefa 9 foi executada na branch `qa/interface-validation`, a partir da integração de Transações e Faturas em `f444c56`. A referência foi o PWA em `19186b4`. As mudanças da Início e do menu desktop estão no worktree desta tarefa.

## Resultado

O Início reúne saudação, seletor de mês, filtro de categoria, fluxo de caixa, contas a pagar, meta mensal, gráfico de gastos e orçamentos. No desktop, os cartões ficam em duas colunas e o menu de ações abre pelo botão no alto à direita. No celular, o menu mantém o botão central elevado. A validação também identificou e corrigiu a falta de contraste no item ativo da lateral.

No navegador, conferimos as duas interfaces a 390 × 844 e 1024 × 768 em temas claro e escuro. O cenário vazio e o cenário preenchido usaram novembro de 2026, perfil QA e valores em reais. Com uma compra de R$ 85, o saldo previsto foi −R$ 85. O pagamento de R$ 35 reduziu a fatura para R$ 50 e a quitação a levou a zero. Os cadastros e os valores persistiram após recarregar a aplicação de QA.

| Evidência | Referência | App |
| --- | --- | --- |
| Início em celular, claro | [PWA](pwa/mobile-light-sample-home.png) | [App](app/390x844-light-populated-home.png) |
| Início em celular, escuro | [PWA](pwa/mobile-dark-sample-home.png) | [App](app/390x844-dark-populated-home.png) |
| Início em tela larga, claro | [PWA](pwa/wide-light-sample-home.png) | [App](app/1024x768-light-populated-home.png) |
| Início em tela larga, escuro | [PWA](pwa/wide-dark-sample-home.png) | [App](app/1024x768-dark-populated-home.png) |
| Fatura após pagamento parcial | [PWA](pwa/mobile-light-partial-invoices.png) | [App](app/390x844-light-populated-invoices-partial.png) |

A coincidência exata de pixels RGB na área de conteúdo da Início variou de 98,80% a 99,53%. A medição exclui a navegação e o cabeçalho. O menu de ações do app segue a decisão de produto. Na conta da fixture, o app exibe o vencimento civil em 28 de novembro e o PWA o mostra no dia 27. No navegador móvel, os rótulos longos da barra usam reticências. Os nomes completos continuam disponíveis à acessibilidade. [Metodologia e coordenadas da comparação](app/README.md)

O app de produção usa SQLite nativo. A comparação em navegador usou SQLite WASM com adaptação de transação apenas na cópia de QA. O PWA usou dados sintéticos de plano Plus em transporte local. A suíte integrada e os percursos automatizados estão detalhados no [relatório funcional](functional.md).

## Android

Foi compilado um APK local de variante release, ABI x86_64, com JDK 17, e instalado em perfil temporário de um Pixel API 35. A compilação utilizou `assembleRelease -x lintVitalRelease`. TypeScript, ESLint e Jest foram executados separadamente. SHA-256 do APK final: `8cc66fb4946ac263172db3d9c9ab4daa95cf1ed214fe267b7fccdb2d4fb03304`.

O APK contém e registra a família Manrope. Os arquivos correspondentes aos pesos 400, 600 e 700 dentro do APK têm o mesmo SHA-256 dos TTFs originais. A tela foi aberta com a Manrope configurada e inspecionada em execução. As capturas mostram o resultado visual. A verificação não instrumentou o rasterizador para identificar a fonte de cada glifo.

| Tela nativa | Captura |
| --- | --- |
| Início no celular, com compra de R$ 85 | [Tema claro](native-android/mobile-light-populated-home.png) · [Tema escuro](native-android/mobile-dark-populated-home.png) |
| Início em tela larga, com compra de R$ 85 | [Tema claro](native-android/wide-light-populated-home.png) |
| Menu de ações em tela larga | [Tema escuro](native-android/wide-dark-actions.png) |

No APK, o perfil QA foi gravado e persistiu após reinstalar a build. O cadastro da categoria Mercado e do cartão, a criação da compra de R$ 85 pelo menu, o pagamento parcial e a quitação foram percorridos pela interface nativa. O texto acessível da fatura confirmou R$ 50 pendentes e, ao final, R$ 0 e “Fatura paga”. [Pagamento parcial](native-android/mobile-dark-partial-invoices.png) · [Fatura quitada](native-android/mobile-dark-settled-invoices.png)

As capturas nativas foram feitas a 390 × 844 e 1024 × 1366, densidade de 160 dpi. O aplicativo declara orientação retrato. Em um display 1024 × 768, o Android 15 enquadrou a atividade em uma área mais estreita. A validação da lateral nativa usou uma tela de 1024 px de largura em retrato. As barras do sistema e as áreas seguras afetam as coordenadas nativas.

O ambiente Linux permitiu exportar o bundle iOS e verificar os recursos de fonte gerados para Xcode. A renderização em simulador iOS ou iPhone e os testes em aparelho físico permanecem pendentes.
