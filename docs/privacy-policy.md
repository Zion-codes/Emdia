# Política de Privacidade — Em Dia

**Última atualização:** 3 de dezembro de 2026  
**Versão do aplicativo:** 2.0.0  
**Desenvolvedor:** Zion Codes (`app.zioncodes.emdia`)

O **Em Dia** é um aplicativo de controle financeiro pessoal projetado com arquitetura **100% local (offline-first)**. Sua privacidade é garantida por design: todos os seus dados permanecem exclusivamente no seu dispositivo.

## 1. Dados armazenados e local de armazenamento

Todas as informações registradas no aplicativo — incluindo categorias, responsáveis, cartões, lançamentos (receitas e despesas), parcelas, faturas, orçamentos por categoria, meta mensal de gastos, preferências de tema/privacidade/bloqueio biométrico e perfil local — são gravadas **exclusivamente no armazenamento interno do seu aparelho** (banco de dados local SQLite e armazenamento chave-valor do sistema).

- Não exigimos criação de conta, login ou cadastro de e-mail/CPF.
- Não mantemos servidores remotos para receber, processar ou armazenar seus dados financeiros.
- Não enviamos, vendemos, alugamos ou compartilhamos qualquer dado com terceiros.
- No Android, o backup automático em nuvem do sistema operacional é desativado (`allowBackup: false`) para evitar cópias não autorizadas dos dados financeiros locais.
- O banco de dados local é criptografado (SQLCipher). A chave de criptografia é gerada no próprio aparelho e guardada no armazenamento seguro do sistema (Keychain no iOS, Keystore no Android), restrita àquele aparelho, e não é incluída em backups do iCloud nem transferida para outro aparelho. Assim, uma cópia do arquivo do banco em um backup do sistema não pode ser lida sem essa chave.
- O aplicativo oferece exportação e restauração manual de backup local em arquivo JSON; o arquivo gerado fica inteiramente sob controle do usuário, no destino que ele escolher, e ambas as operações exigem confirmação por biometria ou senha do dispositivo. Antes de restaurar um arquivo, uma cópia de segurança local temporária é criada no dispositivo.
- Ao exportar, você pode proteger o arquivo com uma senha opcional (criptografia AES-256-GCM, com chave derivada da senha por PBKDF2-SHA256). A senha não é armazenada nem enviada a lugar algum: sem ela não é possível restaurar o backup protegido. Backups exportados sem senha ficam em texto legível e devem ser guardados com cuidado.

## 2. Coleta automática, telemetria e publicidade

O **Em Dia** **não** utiliza:
- Ferramentas de analytics, rastreamento de uso ou telemetria;
- SDKs de publicidade ou redes de anúncios;
- Cookies ou identificadores de rastreamento entre aplicativos.

## 3. Biometria e segurança no dispositivo

O aplicativo oferece bloqueio opcional por autenticação biométrica (Face ID, Touch ID ou impressão digital) e exige reautenticação por biometria ou senha do dispositivo antes de exportar ou restaurar backups locais, por meio da API nativa do sistema operacional (`expo-local-authentication`).

- A verificação biométrica é realizada inteiramente pelo sistema operacional (Android ou iOS).
- O **Em Dia** **não** acessa, captura, armazena ou transmite dados biométricos.

## 4. Retenção e exclusão de dados

Como todos os dados ficam apenas no seu aparelho, você tem controle total sobre eles a qualquer momento:
- Ao limpar os dados do aplicativo nas configurações do sistema ou desinstalar o **Em Dia**, todas as informações armazenadas localmente são removidas de forma permanente.

## 5. Alterações nesta política

Eventuais atualizações desta Política de Privacidade serão publicadas nesta página com a respectiva data de revisão.

## 6. Contato

Em caso de dúvidas sobre esta Política de Privacidade ou sobre o funcionamento do **Em Dia**, entre em contato com a **Zion Codes** através dos canais oficiais listados na página do aplicativo na Google Play Store ou Apple App Store.
