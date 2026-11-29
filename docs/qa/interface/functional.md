# Verificação funcional e tipografia nativa

Em 28/11/2026 foi verificado o commit `f444c567092ba921eb0f889b5b8736b4eccb8c5f` de `develop`, com Node 26.13.1 e Expo CLI 57.0.35.

## Linha de base integrada

| Verificação | Resultado |
| --- | --- |
| `npm run typecheck` | Passou |
| `npm run lint` | Passou |
| `npm test -- --runInBand --silent --forceExit --coverageReporters=text-summary` | Passaram 242 testes em 59 suítes, com o preset Jest Android |
| Cobertura | 2.643/2.643 statements, 1.758/1.758 branches, 621/621 functions e 2.578/2.578 lines |

O Jest executou com encerramento forçado. A suíte usa o renderizador de testes do React Native e um adaptador SQLite para os fluxos integrados.

| Fluxo | O que a suíte verificou |
| --- | --- |
| Navegação | O menu abre Novo lançamento, Transações e Faturas. Categorias e Responsáveis têm acesso direto. A navegação muda para a lateral em 900 pixels lógicos. |
| Categorias | Cadastro, alteração de orçamento, persistência entre conexões SQLite e exclusão confirmada. |
| Responsáveis | Identificação de “Você”, criação, renomeação, exclusão confirmada e extrato paginado. |
| Início | Despesas e teto mensal acompanham a mudança de mês. |
| Transações | Pelo menu, criação, busca, edição, quitação e estorno. O fluxo executa nos temas claro e escuro com valores visíveis e ocultos. |
| Faturas | Pelo menu, cadastro e edição de cartão. Um pagamento parcial de R$ 35 reduz uma fatura de R$ 85 para R$ 50. Após o pagamento integral, o SQLite registra R$ 85 pagos e saldo zero. |
| Configurações | O perfil editado persiste no SQLite. A alternância de privacidade afeta as três telas financeiras. |

## Fluxos da linha de base em duas larguras

As suítes de Categorias, Responsáveis, Configurações, menu de Transações e menu de Faturas passaram também em quatro execuções separadas. Cada execução completou 13 testes em cinco suítes. O adaptador de teste forneceu `Dimensions.get` de 390 × 844 ou 1024 × 768 e `useColorScheme` claro ou escuro. O teste de Transações alterna a aparência e a privacidade durante sua própria matriz. Essas execuções exercitam navegação, dados e ações na árvore React. Posição em pixels, corte de texto, tipografia desenhada e alvos físicos exigem inspeção da tela.

## Manrope nos projetos nativos

A exportação local de produção pelo Metro concluiu os bundles Hermes de Android (1.125 módulos) e iOS (1.122 módulos) com `expo export --platform android --platform ios --max-workers 2 --dump-assetmap`. O plugin `expo-font` incorpora a fonte pelo projeto nativo. O mapa de imagens do Metro não contém os TTFs.

Um prebuild local, em uma cópia isolada da configuração e dos assets com o template da versão instalada do Expo, gerou ambos os projetos com `expo prebuild --platform all --no-install --template ./node_modules/expo/template.tgz`.

| Plataforma | Evidência |
| --- | --- |
| Android | Os três TTFs em `android/app/src/main/res/font` têm SHA-256 idêntico ao respectivo TTF do pacote Manrope. O XML da família associa os pesos 400, 600 e 700, e a classe `MainApplication` registra `Manrope` no `ReactFontManager`. |
| iOS | O `Info.plist` contém as três entradas em `UIAppFonts`. O projeto Xcode inclui os mesmos três arquivos na etapa de cópia de recursos do app. |

O prebuild informou que a personalização `edgeToEdgeEnabled` já não se aplica ao Android 16 e que a configuração nativa de `userInterfaceStyle` no Android e `backgroundColor` no iOS depende de `expo-system-ui`. O efeito da preferência automática de aparência deve ser conferido ao mudar o tema do sistema com o aplicativo instalado.

Esta etapa comprova a geração de bundles e a configuração nativa das fontes. A aparência efetiva de cada peso na tela requer o aplicativo nativo em execução.

## Verificação das mudanças de navegação e da Início

Na largura de 900 pixels ou mais, o menu de ações tem diâmetro de 46 pixels e fica no canto superior direito. Na Início ele ocupa a mesma linha da saudação e acompanha a rolagem. Nas demais telas fica no cabeçalho, fora da área dos controles financeiros. A navegação móvel mantém o botão de 56 pixels elevado na barra inferior.

O teste de navegação verificou nos dois temas que a lateral não contém o botão de ações e que o menu superior abre Faturas e Novo lançamento. O texto e o ícone da aba ativa usam a cor de destaque sobre um fundo translúcido próprio. Pelo cálculo de luminância relativa dos valores da paleta sobre a superfície da lateral, o contraste é de 5,72:1 no tema claro e 4,57:1 no escuro.

Os testes da Início verificaram a alternância entre rosca e barras, seleção de categoria, agrupamento da cauda em “Outras”, ausência de saídas e abertura do cadastro. Com os valores ocultos, a legenda mascara os valores, e o gráfico oculta as proporções. A meta pode ser criada e editada no mês selecionado. O teste com SQLite verificou o mês anterior preservado, a aplicação ao mês seguinte e a recuperação após erro de gravação.

Após os ajustes, a suíte completa passou com **250 testes em 65 suítes**. A cobertura atingiu 100% nas quatro métricas (2.844 statements, 1.975 branches, 679 funções e 2.763 linhas). Também passaram `npm run typecheck`, `npm run lint` e `git diff --check`. TypeScript, lint e Jest rodaram em uma cópia isolada do código para excluir os projetos temporários de captura. A comparação de `src/` e `App.test.tsx` com o worktree não apontou diferenças.

O Metro também exportou o código atualizado nos dois bundles Hermes, com 1.131 módulos Android e 1.128 módulos iOS.
