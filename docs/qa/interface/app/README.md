# Capturas do aplicativo no Chromium

Foram usados viewports de 390 × 844 e 1024 × 768 pixels CSS, escala 1, em claro e escuro. O Playwright abriu um contexto isolado para cada combinação no Chromium 156.0.8078.4. A rota Início aguardou a consulta mensal; cada captura aguardou a tela de destino, as fontes e as imagens. Os nomes dos PNGs indicam dimensão, tema e tela.

## Como o app foi renderizado

A versão de produção declara somente Android. Para inspecionar a composição dos componentes da branch `qa/interface-validation`, baseada em `f444c56` e com os ajustes locais da Home e da navegação no navegador, a QA exportou uma cópia isolada do código com Expo e React Native Web. Os pacotes web já estavam disponíveis no projeto de referência. A exportação incluiu o WASM do Expo SQLite e o servidor local enviou os cabeçalhos COOP e COEP. A aplicação usou as migrações, as consultas, os repositórios e os componentes reais. No ponto de entrada exclusivo da QA, cada chamada a `withExclusiveTransactionAsync` foi encaminhada a `withTransactionAsync` na mesma conexão SQLite. O Expo rejeita a API exclusiva na plataforma web. Os cenários foram executados em sequência e essa execução não mede o isolamento de escritas concorrentes no dispositivo.

O HTML de QA carregou via `@font-face` os mesmos arquivos Manrope 400, 600 e 700 configurados para o aplicativo. Essa medição cobre a fonte no navegador. Os scripts locais da execução estão no diretório ignorado `build/interface-app-web-qa` do checkout principal.

## Dados e passos de reprodução

1. Abra o aplicativo com armazenamento local vazio, em novembro de 2026, e edite o nome do perfil local para QA. Confira saldo zero, ausência de categorias e cartões e responsável próprio identificado como Você. Abra o botão de ações, Transações, Faturas, Categorias, Responsáveis e Configurações.
2. Cadastre Mercado, edite seu orçamento para R$ 300 e salve. Cadastre a responsável Ana, edite seu nome e abra o extrato. Cadastre um cartão, abra a edição e salve como Cartão QA com limite de R$ 700 e vencimento no dia 10.
3. Pelo menu de ações, crie Mercado QA, despesa de R$ 85 com vencimento em 28/11/2026, responsável próprio, categoria Mercado e Cartão QA. Recarregue a página e confira os cadastros, a compra, o orçamento e a fatura.
4. Em Transações, busque um nome inexistente e depois Mercado. Edite a descrição, quite a parcela e estorne. Confira o retorno do controle de quitação e restaure a descrição original.
5. Em Faturas, confira os R$ 85 pendentes e pague R$ 35. A fatura passa para R$ 50 pendentes. Quite o restante e confira a indicação Fatura paga. Em Configurações, oculte os valores, volte à fatura e confira a máscara. Revele os valores e confira o saldo de R$ 0.
6. Exclua a categoria e a responsável mediante confirmação e confira que desapareceram da listagem.

Os PNGs com `populated` registram os dados após a recarga. O sufixo `invoices-partial` indica o estado intermediário do pagamento. A compra foi lançada pela interface em cada execução.

## Achados da primeira execução

Na largura de 1024, antes do ajuste, o fundo e o primeiro plano do destino selecionado na lateral tinham a mesma cor. A área de Início aparece como um bloco azul sem nome ou ícone legível. [Captura anterior ao ajuste](before-1024x768-dark-home.png)

Na largura de 390, os rótulos de Categorias, Responsáveis e Configurações aparecem com reticências na barra inferior; os seus nomes completos permanecem na árvore de acessibilidade. [Captura em celular](390x844-light-home.png)

## Conferência após os ajustes

A pasta contém 52 capturas finais e uma captura anterior do defeito de contraste. Os dois viewports passaram pelos fluxos acima nos temas claro e escuro. A seleção de Início agora exibe rótulo e ícone na barra lateral. Em 1024 × 768, a lateral ocupa 232 px e o botão de ações no cabeçalho da Home mede 46 px, em x=958 e y=22. Na barra inferior, o botão central continua com 56 px.

Na Home sem lançamentos, o retângulo de filtros, saldo e contas pendentes registrou a seguinte fração de pixels idênticos à captura do PWA (RGB, sem tolerância). O cálculo usou caixas no formato `(esquerda, topo, direita exclusiva, base exclusiva)`.

| Viewport | Recorte em pixels CSS | Claro | Escuro |
| --- | --- | ---: | ---: |
| 390 × 844 | (20, 94, 370, 635) | 99,46% | 99,47% |
| 1024 × 768 | (252, 94, 620, 643) | 99,50% | 99,50% |

O resultado se aplica apenas ao recorte em navegador. As capturas de novembro com a compra mostram saldo previsto de −R$ 85 e R$ 85 pendentes; nas capturas de pagamento parcial a fatura mostra R$ 50 pendentes. Em Para pagar, o app exibe a data civil de vencimento de 28 de novembro. O PWA exibe 27 de novembro para a mesma data da fixture.

### Comparação final da área de conteúdo

Após o ajuste de espaçamento e legenda do gráfico, as oito capturas da Home foram geradas novamente a partir do bundle `index-f00410ffb4e52fc25fa20cb4a81b2002.js`. A medição abaixo cobre toda a largura do conteúdo, da primeira linha após o cabeçalho até o limite visível acima da navegação ou da margem inferior. Em tela larga inclui a coluna do gráfico. O cabeçalho e a navegação possuem ações específicas do aplicativo.

| Viewport | Recorte | Mês vazio, claro / escuro | Compra de R$ 85, claro / escuro |
| --- | --- | ---: | ---: |
| 390 × 844 | (20, 80, 370, 760) | 99,29% / 99,29% | 98,80% / 98,80% |
| 1024 × 768 | (252, 80, 1004, 748) | 99,53% / 99,53% | 99,38% / 99,39% |

Nos quatro cenários preenchidos, a automação aguardou a compra pendente Mercado QA e o responsável QA antes de capturar. No desktop, a legenda mostra Mercado, 100% e R$ 85,00 abaixo da rosca.
