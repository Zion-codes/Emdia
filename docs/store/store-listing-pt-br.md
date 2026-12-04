# Metadados das Lojas (pt-BR) — Em Dia v2.0.0

- **Nome do aplicativo:** `Em Dia`
- **Identificador (Android / iOS):** `app.zioncodes.emdia`
- **Versão:** `2.0.0`
- **Política de Privacidade (arquivo fonte):** [docs/privacy-policy.md](../privacy-policy.md)
- **Política de Privacidade (página estática):** [docs/privacy-policy/index.html](../privacy-policy/index.html)
- **URL pública da Política de Privacidade:** `https://emdia-privacidade.netlify.app`

---

## Google Play Console

- **Título do app (máx. 30 caracteres):** `Em Dia`
- **Descrição curta (máx. 80 caracteres):**
  `Controle financeiro 100% local: gastos, cartões, faturas, metas e orçamentos.`
- **Categoria:** `Finanças`
- **Classificação indicativa:** Livre (preencher questionário padrão sem conteúdo restrito / sem anúncios / sem compras no app)
- **Descrição completa (máx. 4000 caracteres):**

```text
Organize suas finanças pessoais com privacidade total e sem depender de internet ou cadastro.

O Em Dia é um aplicativo de controle financeiro pessoal 100% local (offline-first). Todos os seus lançamentos, cartões, orçamentos e metas ficam salvos apenas no seu aparelho.

Principais recursos:
• Visão geral clara do mês: saldo, receitas, despesas, contas em aberto ou atrasadas e acompanhamento rápido dos seus gastos por categoria.
• Cartões de crédito e faturas: cadastre cartões com limite e dia de vencimento e acompanhe faturas em aberto ou pagas (parcial ou totalmente).
• Lançamentos, parcelamentos e recorrências: registre receitas e despesas, compras parceladas com detalhe por parcela e despesas com recorrência mensal.
• Categorias e orçamentos: organize seus gastos por categoria, defina limites mensais por categoria e acompanhe o percentual utilizado.
• Meta de gastos mensal: defina um teto mensal de despesas e acompanhe sua evolução na tela inicial.
• Responsáveis: associe lançamentos a responsáveis e consulte o extrato individual de cada um.
• Backup local sob seu controle: exporte e restaure um arquivo de backup local protegido por biometria ou senha do dispositivo, com senha opcional para criptografar o arquivo, sem depender de nuvem. O banco de dados do aplicativo também é criptografado no aparelho.
• Privacidade, segurança e aparência: oculte valores na tela com o modo privacidade, proteja o acesso com bloqueio biométrico e escolha entre tema automático, claro ou escuro.

Privacidade em primeiro lugar:
• Sem criação de conta ou login obrigatório.
• Sem envio de dados financeiros para servidores externos.
• Sem anúncios e sem rastreamento.
```

- **Notas da versão (`2.0.0`):**

```text
Lançamento do Em Dia 2.0:
• Arquitetura 100% local em SQLite com visão geral mensal, lançamentos de receitas e despesas, categorias, orçamentos e meta de gastos.
• Controle de cartões e faturas com pagamento parcial ou total, compras parceladas e despesas com recorrência mensal.
• Cadastro de responsáveis com extrato individual de lançamentos.
• Exportação e restauração de backup local com proteção por biometria ou senha do dispositivo e senha opcional para criptografar o arquivo.
• Bloqueio biométrico, modo privacidade para ocultar valores e temas automático, claro e escuro.
```

- **Checklist de Assets (Play Store):**
  - Ícone do app: `assets/icon.png` (1024×1024) e `assets/adaptive-icon.png` (1024×1024).
  - Recurso gráfico (Feature Graphic): `1024 × 500` PNG/JPG (gerar antes da publicação).
  - Capturas de tela (Phone): mínimo 2 imagens em proporção 9:16 (ex.: `1080 × 1920`), recomendadas 4–6 telas (Início, Lançamentos, Cartões/Faturas, Categorias, Responsáveis, Configurações).

- **Questionário Data Safety (Play Console):**
  - O app coleta ou compartilha algum dos tipos de dados de usuário obrigatórios? **Não**.
  - Todos os dados financeiros são processados e armazenados apenas localmente no dispositivo do usuário.

---

## Apple App Store Connect

- **Nome (máx. 30 caracteres):** `Em Dia`
- **Subtítulo (máx. 30 caracteres):** `Finanças pessoais offline`
- **Categoria principal:** `Finanças`
- **Texto promocional (máx. 170 caracteres):**
  `Controle gastos, cartões, faturas, orçamentos e metas com privacidade total: 100% local no seu iPhone, sem conta e sem anúncios.`
- **Palavras-chave (máx. 100 caracteres):**
  `finanças,gastos,orçamento,cartão,fatura,controle financeiro,offline,metas,despesas,parcelas`
- **Descrição:** usar a mesma descrição completa em `pt-BR` da seção Google Play Console acima.
- **Notas da versão (`2.0.0`):** usar as mesmas notas da versão `2.0.0` acima.
- **URL de Política de Privacidade:** `https://emdia-privacidade.netlify.app`
- **URL de Suporte:** `<PREENCHER_COM_URL_SUPORTE_ZION_CODES>`
- **Conformidade de Criptografia (`app.json`):** `ITSAppUsesNonExemptEncryption: false` já configurado em `expo.ios.infoPlist`.
- **Declaração App Privacy:** selecionar **No, we do not collect data from this app** (*Data Not Collected*).
- **Checklist de Screenshots (App Store):**
  - iPhone 6.9" (`1320 × 2868` ou `1290 × 2796`): mínimo 3 telas (recomendado 5–6).
  - iPhone 6.5" (`1284 × 2778` ou `1242 × 2688`): opcional se 6.9" estiver preenchido, recomendado validar no App Store Connect.
