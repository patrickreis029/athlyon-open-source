# Athlyon — frontend ERP em React e TypeScript

**Ambiente local de demonstração**, não sistema homologado ou publicado. O HTML anterior permanece somente como referência histórica no checkpoint histórico da Fase 5, fora deste repositório.

Next.js App Router + React + TypeScript foi escolhido para a UI porque permite componentes tipados, build verificável, route handlers server-side e futura integração com hospedagem aprovada na Vercel; não vincula o backend ao provedor. CSS próprio com tokens, tema claro padrão/escuro opcional, navegação operacional, tabelas compactas e calendário semanal/agenda diária mobile.

## Executar localmente (Node 24+)
Na raiz de Athlyon, instale as dependências documentadas do backend independente. Em outro terminal:
```sh
cd frontend
npm ci
npm run typecheck
npm run build
npm run dev -- --port 3100 --hostname 127.0.0.1
```
Em outro terminal na raiz de Athlyon:
```sh
node backend/api/server.ts
```
Abra `http://127.0.0.1:3100`. O handler `/api/demo` recusa execução em produção, utiliza somente a API loopback local e fixture server-side. Use nome no formato **Aluno Exemplo D** e e-mail fictício (o e-mail não é persistido pelo backend atual).

## Escopo demonstrado
- Sete perfis e unidades fictícias, seleção de perfil apenas visual, não autenticação.
- Jornada cadastro, plano, contrato aceito, fatura pendente, confirmação de evento sintético do pagamento e consulta ao direito de acesso da unidade e validade retornadas pelo servidor local. Sem autenticação real, sem cobrança real, sem catraca.
- Calendário, reserva/cancelamento, listagens e métricas de exemplo; **reserva é estado React local**, estoque, CRM, BI, conciliação, treino, admin e demais módulos são exemplos visuais sem persistência integral.
- A matrícula retorna o modelo local; direito por unidade/validade. O plano rede neste demonstrador não prova acesso entre unidades.
- Sessão de UI em memória; DB PGlite local conforme configuração do backend. Não é produção. Não use dados reais.
- Teste browser executado com Playwright e Chromium local instalado, servidor frontend e backend no mesmo ambiente, comando a partir da raiz:
```sh
ATHLYON_CHROMIUM_PACKAGE=/caminho/para/chromium/build/index.js node frontend/browser-test.cjs
```
A variável é opcional quando o Chromium padrão do Playwright está instalado. Capturas em `../evidence/screens-react/`; resultado 0 erros JS e 0 overflow de página nas vistas testadas (4 tamanhos, sete perfis). Não comprova dispositivos físicos, acessibilidade completa, testes de carga, segurança de produção ou homologação.

Para repetir o teste em uma máquina sem Playwright, instale a versão de teste observada (Playwright 1.62.1) no ambiente de desenvolvimento e Chromium compatível; o runtime desta validação já oferecia Playwright. Uma opção é `npm install --no-save --ignore-scripts playwright@1.62.1` e, se permitido, `npx playwright install chromium`. A instalação offline desse pacote no projeto não tinha cache disponível; o lock do produto não foi alterado. O build e a checagem TypeScript não dependem do navegador de testes.

### Temas
Claro (padrão), Escuro (grafite/azul-marinho) e Sistema (preferência do dispositivo) são opções explícitas. A escolha é gravada no armazenamento local do navegador; script pré-pintura define o tema antes da interface e o componente sincroniza após hidratação. Verde Athlyon é reservado à identidade e ações pontuais; dados em azul/violeta, alertas em âmbar, sucesso verde, erros vermelho. As superfícies são neutras. Em 29/12/2026, Chromium verificou persistência Claro e Escuro após reload, tema Sistema em media queries dark/light, jornada local e ausência de erros JS/overflow nos cenários testados. Capturas claras e escuras de dashboard/agenda disponíveis. Nenhuma auditoria WCAG completa foi realizada.

Amostra de contraste calculada por luminância relativa (WCAG): claro texto/fundo painel 14,70:1, secundário/painel 6,29:1, botão 6,72:1, seleção navegação 6,65:1; escuro texto/painel 13,53:1, secundário/painel 7,54:1, botão 8,43:1, seleção navegação 7,21:1. Gráfico (barras vs painel) claro azul 4,42:1, violeta 3,56:1; escuro azul 6,03:1, violeta 6,25:1. São pares amostrados, não validação AA integral.

### Central de integrações e identificação
O módulo Integrações contém 11 entradas de catálogo (Pagar.me, Stone, Wellhub, TotalPass, Catracas/IoT, Control iD, Topdata, Henry, Digicon, API Athlyon e webhooks). Filtro por categoria/busca, unidade, requisitos, links oficiais e checklist local persistido. A API `/api/integrations-demo` local verifica origem localhost, recusa produção e limita ações a catálogo/flags booleanas/diagnóstico de checklist. Não aceita URL arbitrária, credenciais, configuração de webhook externo, cartão ou comandos de equipamento. O diagnóstico HTTP local é disponibilidade do backend compartilhado, não homologação ou conectividade de terceiro. Registro/checklist/diagnóstico persistem na fixture DB local conforme configuração do backend; nenhum provedor foi contatado.
O cadastro demonstrativo inclui preferências independentes de impressão digital e reconhecimento facial, sem captura de biometria, câmera, template ou envio ao backend. Alternativa sem biometria está sempre apresentada como caminho previsto (sem QR funcional). No pagamento, opção de cartão para recorrência via Pagar.me está explicitamente desativada até homologação e checkout tokenizado. Nenhum número completo/CVV/token é solicitado.

### Ficha de aluno e estado efetivo
A aba Alunos usa registros reais do backend **local de demonstração**, escopo por unidade e ficha administrativa do ciclo de vida. Alterações disponíveis ao perfil Gestor de demonstração (owner fixture) não constituem autorização de produção. Recepção é visualização sem comandos administrativos. Consulta de acesso no perfil aluno/acessos recarrega estado efetivo (GET access-state) e nega quando não consegue confirmar; o teste integrado validou bloquear/desbloquear na ficha e observar negação/permissão no mesmo aluno da matrícula feita no navegador. A aprovação não registra passagem física. Arquivamento administrativo não é apagamento de dados; cartão externo permanece indisponível.

### Catálogo e condições contratuais
Planos e contratos usa cadastro, edição por versão e capacidade do backend de demonstração. A matrícula agora consulta o catálogo real por unidade, seleciona ID e versão, e não cria plano automaticamente nem permite fallback fictício. Se não houver opção faturável/disponível, é preciso cadastrar plano na unidade. Pacotes/personalizados sem faturamento e planos lotados não podem ser selecionados. A requisição usa preço do servidor (não confia em preço do frontend), versão e regras; a fatura usa snapshot. Teste do navegador criou um plano de R$132,50, matriculou no plano, confirmou pagamento sintético e depois alterou preço de catálogo para R$159,50; aluno manteve fatura R$132,50. Recorrência tipo contratual é metadado sem motor real. A matrícula orquestrada em vários comandos locais ainda precisa de compensação transacional e tratamento de falhas parciais antes de produção.
