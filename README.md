# Athlyon — plataforma aberta de gestão fitness

ERP modular para academias, estúdios, centros esportivos e redes de unidades. O objetivo é reunir operação, relacionamento com alunos, contratos, agenda, treinamento, finanças e administração em uma experiência web responsiva, mantendo separação de dados, regras de negócio e integrações.

Este repositório disponibiliza a fundação técnica para quem quiser estudar, adaptar e continuar o projeto. O código é reutilizável sob os termos do arquivo [LICENSE](LICENSE). A edição aberta não inclui contas de clientes, credenciais, contratos comerciais particulares, dados de empresas ou configurações de infraestrutura de terceiros.

> **Estado do projeto:** base de desenvolvimento e homologação local, não um serviço SaaS pronto para receber clientes reais. A demonstração usa exclusivamente exemplos sintéticos. Nenhuma cobrança, assinatura jurídica, entrada física ou integração comercial está habilitada por padrão. A publicação do código não significa autorização para operar dados, serviços ou equipamentos de terceiros.

## Índice

- [O que existe hoje](#o-que-existe-hoje)
- [Arquitetura](#arquitetura)
- [Como executar localmente](#como-executar-localmente)
- [Testes e qualidade](#testes-e-qualidade)
- [Homologação vazia versus demonstração](#homologação-vazia-versus-demonstração)
- [API e integrações](#api-e-integrações)
- [Próximos passos para operar com clientes reais](#próximos-passos-para-operar-com-clientes-reais)
- [Contribuições](#contribuições)

## O que existe hoje

Esta é uma base funcional em desenvolvimento, com componentes, modelos relacionais, testes e fluxos locais. O grau de implementação varia por módulo.

| Área | Fundação disponível neste código | O que falta para operação real |
|---|---|---|
| Organização e equipes | Escopo multiempresa/unidade, permissões, perfis e convites demonstrativos | Identidade real, administração autorizada, revisão de papéis e provisionamento seguro |
| Alunos | Cadastro, ficha complementar, vínculos, busca, ciclo de vida e histórico | Dados reais sob controles LGPD e políticas operacionais aprovadas |
| Planos, contratos e matrículas | Catálogo versionado, capacidade/regras de acesso, documentos e matrícula com fatura pendente | Assinatura jurídica, regras comerciais completas e validação de pagamentos |
| Financeiro | Obrigações, caixa, lançamentos, conciliação e indicadores locais | Cobranças, liquidação, conciliação bancária e fiscal homologadas |
| Gestão SaaS | Modelo separado de contrato, trial, licença e condições comerciais demonstrativas | Processo de aquisição, aprovação, aceite, recibos oficiais e licenças persistidas em produção |
| CRM | Leads, oportunidades, funil, tarefas e histórico local | Canais oficiais de comunicação, consentimento, SLAs e automações aprovadas |
| Agenda e aulas | Modalidades, turmas, sessões, reservas, lista de espera, recorrência e políticas de cobertura/créditos | Operação com clientes e parceiros, conciliação de frequência e concorrência em produção |
| Treinos | Fichas, sessões, biblioteca/modelos e acompanhamento demonstrativo | Aplicação real, conteúdo autorizado e supervisão profissional |
| Estoque e PDV | Produtos, estoque, vendas/pedido, compras, devolução e contagem física local | Integração fiscal e comercial, pagamentos e operação com hardware |
| Acesso e benefícios | Direito lógico de acesso, checklist de integração, registros sintéticos de parceiros | Catracas, QR utilizável, check-in oficial, operação offline e homologações |
| Gestão e BI | Indicadores de unidade e rede com consultas e definições explícitas | Qualidade de dados, histórico real, desempenho e relatórios de produção |
| Administração e privacidade | Fluxos administrativos, auditoria, importação/exportação, privacidade e incidentes locais | Infraestrutura, política de tratamento/retenção, suporte e processos jurídicos/operacionais |

Os portais de aluno, professor e gestor são experiências web. Não representam aplicativos móveis nativos publicados. Campos ou ações que dependem de integração externa podem estar desativados, em demonstração ou aguardando implementação.

## Arquitetura

- **Frontend:** Next.js App Router, React, TypeScript e CSS com design responsivo, tema claro/escuro e componentes modulares.
- **API:** TypeScript sobre Node.js, com rotas HTTP e comandos de domínio independentes.
- **Banco:** PostgreSQL como modelo relacional; PGlite fornece um ambiente descartável de desenvolvimento. Migrações SQL, transações, restrições, RLS e auditoria fazem parte da fundação.
- **Identidade:** fronteira de sessão assinada, associação a principal e membership e gates de licença com testes locais. O adaptador de identidade real é um requisito de homologação, não uma configuração pronta para produção.
- **Integrações:** adaptadores e contratos locais isolados dos serviços externos. Estados de pagamento, autorização, passagem física e entrega de mensagens são distintos.

```text
frontend/
  app/                Interface Next.js e route handlers
  components/         Módulos operacionais e componentes visuais
  lib/                Clientes e utilitários de frontend/BFF
backend/
  api/                API HTTP, domínio e módulos de negócio
  db/                 Migrações SQL, adaptador local e harness de testes
  auth/               Identidade, contexto verificado e barreiras operacionais
  admin/              Gestão da plataforma e candidatura empresarial
  identity/           Validação, contrato, assinatura e trial
  integrations/       Adaptadores de integração exclusivamente locais
  connect/            Contratos/recibos de integração local
docs/                 Contratos e catálogos da API
preview/              Entradas separadas para teste e homologação vazia
spike/                Estudos técnicos auxiliares
```

### Princípios

O identificador de uma empresa/unidade enviado pelo cliente é um alvo da operação, nunca uma prova de permissão. O servidor deve resolver a identidade autenticada e autorizar cada ação no escopo adequado; o banco aplica RLS e integridade relacional. As funções de administração, migração, execução operacional e integrações sensíveis não devem compartilhar um login privilegiado. Operações financeiras e de acesso devem depender de evidências verificadas, não de estados da interface.

## Como executar localmente

### Pré-requisitos

- Node.js **24 ou superior** (o backend usa remoção nativa de tipos TypeScript).
- npm compatível com a versão do Node.
- Ambiente local de desenvolvimento com terminal e um navegador atualizado.
- Portas locais `8790` (API) e `3100` (frontend) disponíveis.

Não é necessário criar conta em um provedor, contratar serviços, conectar a banco remoto ou cadastrar credenciais para executar a demonstração local.

### 1. Instalar dependências

Clone seu próprio fork ou use os arquivos baixados do repositório. A partir da raiz, execute em Bash, PowerShell ou terminal equivalente:

```sh
node --version
npm --version
npm ci
npm --prefix backend/auth ci --ignore-scripts
npm --prefix frontend ci
```

Os comandos instalam as dependências fixadas pelos lockfiles. Esta edição pública foi preparada para uma instalação nova: os exemplos comerciais foram neutralizados, portanto os checksums de migração não devem ser misturados com alguma instalação anterior de outra edição. Não restaure bancos antigos sem um plano de migração próprio e revisado. Reserve acesso à internet para a instalação inicial dos pacotes oficiais. Não adicione chaves, senhas ou arquivos de configuração privados ao Git.

### 2. Iniciar a API de demonstração

No primeiro terminal, a partir da raiz:

```sh
npm run dev:api
```

A API local escuta em `http://127.0.0.1:8790`, usa PGlite e carrega dados fictícios. Por padrão, o banco é descartável em memória. Não a exponha à internet ou use com dados de pessoas reais.

Para verificar que está respondendo:

```sh
curl http://127.0.0.1:8790/api/v1/health
```

No Windows PowerShell, se necessário, use `curl.exe` ou abra esse endereço no navegador.

### 3. Iniciar a interface

Em outro terminal, na raiz:

```sh
npm --prefix frontend run dev -- --hostname 127.0.0.1 --port 3100
```

Abra [http://127.0.0.1:3100](http://127.0.0.1:3100). Explore os perfis, navegação e fluxos demonstrativos. A troca de perfil nessa interface **não autentica uma pessoa real**.

O backend e o frontend devem permanecer em execução simultaneamente. Encerre ambos com Ctrl+C quando terminar. Se modificar a porta do backend, revise também a configuração server-side dos handlers frontend; somente mudar a variável da API não altera o endereço esperado no cliente local.

### 4. Persistência local opcional

Para ensaios de desenvolvimento, é possível indicar um diretório **absoluto, descartável e vazio** em `ATHLYON_LOCAL_DB_DIR`. Nunca aponte para bases existentes, dados reais ou um banco remoto. O banco sintético não tem política de retenção de produção.

Exemplo em Bash:

```sh
export ATHLYON_LOCAL_DB_DIR="/caminho/absoluto/athlyon-dados-de-teste"
npm run dev:api
```

Exemplo em PowerShell:

```powershell
$env:ATHLYON_LOCAL_DB_DIR = "C:\dev\athlyon-dados-de-teste"
npm run dev:api
```

## Testes e qualidade

Com as dependências instaladas, execute na raiz:

```sh
npm run typecheck:backend
npm --prefix frontend run typecheck
npm run test:all
npm test
```

**Validação desta edição aberta (30/12/2026): 202/202 testes automatizados, checagens TypeScript, build e smoke HTTP local aprovados**, após instalação limpa das dependências fixadas. As 47 migrações também foram executadas em PostgreSQL 17.12 descartável, com replay sem novas aplicações e teste independente de backup/restauração. Não é certificação de produção, nem substitui seus próprios testes e revisão de segurança. Veja [validação e limites](docs/VALIDACAO-EDICAO-ABERTA.md).

Para rodar suítes específicas:

```sh
npm run test:foundation
npm run test:api
npm run test:auth
node --test backend/identity/*.test.mjs
```

Para verificar o frontend sem gerar banco de fixtures:

```sh
npm --prefix frontend run build
```

Para a verificação integrada do ambiente descartável de teste (as portas 3100, 8790 e 10000 devem estar livres):

```sh
npm run verify:local
```

Esse comando inclui checagens TypeScript, suíte backend, build de fixture e smoke test local. O build de fixture recria seu próprio diretório de banco de teste; não o utilize para arquivos importantes. Os scripts de navegador em `frontend/*-browser-test.cjs` requerem Playwright e Chromium compatíveis, instalados separadamente em ambiente de teste. Eles não são necessários ao build.

Existe também um harness PostgreSQL 17 nativo descartável em `backend/db/pg-native-runtime-harness.mjs`. Ele exige binários oficiais instalados localmente e um ambiente sem privilégios de root. Informe o diretório absoluto dos binários (e, quando necessário, o diretório share correspondente à mesma instalação). **Nunca** o direcione a um banco existente ou gerenciado.

```sh
node backend/db/pg-native-gate.mjs manifest
node backend/db/pg-native-runtime-harness.mjs /caminho/absoluto/pg17/bin /caminho/absoluto/pg17/share
```

O teste nativo local não comprova concorrência, capacidade, configuração de segurança ou disponibilidade do ambiente de produção. Toda alteração de migração, papel e regra financeira deve ser revalidada.

## Homologação vazia versus demonstração

| Ambiente | Entrada | Comportamento |
|---|---|---|
| Desenvolvimento local | `npm run dev:api` e frontend em modo dev | API loopback com dados sintéticos. Perfis visuais, comandos locais e testes. |
| Teste interno integrado | `npm run build:web` e `node preview/smoke.mjs` | Banco de fixtures descartável, gateway de teste e teste HTTP automatizado. |
| Homologação vazia | Build padrão do frontend; entrada separada `preview/server.mjs` | Interface protegida e somente leitura, sem API operacional, banco de fixtures ou contas reais. |

A homologação vazia não deve ser confundida com a aplicação autenticada. O gateway de preview depende de configuração explícita e proteção de acesso; não é um login operacional. Seu uso em hospedagem exige isolamento de rede, TLS, configuração própria e revisão antes de exposição. Não hospede o servidor de fixtures como produto para clientes.

Para abrir a homologação vazia local em Bash, faça primeiro o build sem fixtures e configure uma credencial *própria* (não use senha de exemplo).

```bash
npm --prefix frontend run build
export ATHLYON_PREVIEW_USERNAME="local-owner"
export ATHLYON_PREVIEW_ORIGIN="http://127.0.0.1:10000"
export PORT=10000
read -rsp "Crie uma senha forte para a prévia local: " PREVIEW_PASSWORD; printf "\n"
export ATHLYON_PREVIEW_PASSWORD_HASH="$(printf %s "$PREVIEW_PASSWORD" | node -e 'const c=require("node:crypto");const h=c.createHash("sha256");process.stdin.on("data",d=>h.update(d));process.stdin.on("end",()=>process.stdout.write(h.digest("hex")))')"
unset PREVIEW_PASSWORD
node preview/server.mjs
```

Abra `http://127.0.0.1:10000`, usando o usuário configurado e a senha escolhida. Veja [configuração da prévia](preview/README.md). Não exponha a prévia HTTP local ou o hash ao público.

## API e integrações

- [Contrato e limites da API](docs/api-contract.md)
- [OpenAPI preliminar](docs/openapi.json)
- [OpenAPI da superfície verificada local](docs/openapi-verified-local.json)
- [Catálogo local](docs/API-LOCAL-CATALOG.json)
- **[Guia completo de contatos oficiais e homologação](docs/INTEGRACOES-E-HOMOLOGACAO.md)** — Wellhub, TotalPass, fabricantes de catracas, PSPs, e-mail, identidade, banco e hospedagem, com etapas e critérios de aceitação.
- [Segurança e reporte responsável](SECURITY.md)

As operações descritas na documentação precisam ser confrontadas com a implementação e os testes. Rotas de demonstração podem utilizar rótulos sintéticos de sessão, mas esses rótulos **não são autenticação**, não devem ser expostos em produção nem usados como credenciais.

Os adaptadores locais permitem estudar requisitos de integração sem enviar pedidos reais a serviços de pagamento, plataformas de benefícios, serviços de e-mail ou fabricantes de equipamentos. A homologação de cada parceiro exige documentação oficial, autorização, credenciais próprias, contrato e testes específicos. Não há promessa de parceria, aprovação comercial ou compatibilidade com um modelo de equipamento.

## Próximos passos para operar com clientes reais

A edição aberta não obriga um modelo comercial, provedor ou assinatura paga. Cada operador pode definir seus próprios requisitos, custos e ofertas. Se escolher comercializar serviços, deve configurar as regras explicitamente, com aprovação jurídica e técnica.

### 1. Infraestrutura e banco PostgreSQL

- Escolher ambiente próprio de desenvolvimento, staging e produção, separados e provisionados com orçamentos aprovados.
- Preparar PostgreSQL 17 ou uma versão futura revisada, conectividade privada/TLS, armazenamento persistente e migrações versionadas.
- Isolar usuário de migração do runtime; remover acesso administrativo, superuser, bypass de RLS e privilégio indevido do caminho de requisição.
- Provar rollback, replay, locks, isolamento multiempresa, concorrência e recuperação com testes nativos; revisar todos os grants e funções de segurança.
- Não importar dados de terceiros sem autorização e plano de migração validado.

### 2. Identidade, onboarding e permissões

- Implementar autenticação real com provedor autorizado, sessão verificável, MFA, convidar usuários pelo administrador legítimo e revogar sessões/acessos.
- Criar fluxo de candidatura empresarial, análise manual de identidade e poderes de representação; deduplicar documentos por identidade canônica.
- Vincular sujeito autenticado ao principal e membership do tenant por procedimento auditado; uma candidatura ou criação de conta por si só não concede licença.
- Substituir as chamadas de desenvolvimento dos BFFs por contexto autenticado server-side. Proteger cookies, CSRF, redirects, limites de requisição e páginas/consultas sem cache privado.
- Aplicar o mesmo gate de autorização a cada rota, consulta, relatório e recurso privado, com testes negativos de escopo.

### 3. Contratos, assinatura e acesso ao SaaS

- Preparar termos comerciais, política de privacidade e contratos adequados ao operador e à legislação aplicável, com revisão profissional.
- Identificar versões imutáveis, hash de documento, signatário autorizado, comprovação de integridade, validade e poderes de representação; usar serviço de assinatura oficialmente autorizado caso exigido.
- Persistir validação e aceite com auditoria. Não considerar texto de exemplo, envio de PDF ou aceite de interface uma assinatura jurídica validada.
- Se houver período de teste gratuito, iniciá-lo somente após aprovação, ativação efetiva e condições aceitas. Impedir duplicação, expiração indevida e conversão automática sem autorização prévia.
- Conectar a verificação de licença aos endpoints operacionais e ao frontend sem permitir bypass por usuários expirados; suporte, cancelamento e consulta restrita de cobrança precisam de tratamento separado.

### 4. Pagamentos e financeiro

- Separar cobrança do próprio SaaS da cobrança de mensalidades dos alunos. A operacionalização real de pagamento é responsabilidade do prestador autorizado, com reconciliação por empresa/unidade.
- Escolher provedores oficiais, revisar condições comerciais e requisitos, sandbox, onboarding, identidade de recebedores, tokenização, recorrência, Pix e cartões conforme aplicável. Nunca armazenar número completo de cartão ou CVV.
- Identificar pagamentos por eventos oficiais autenticados, idempotência, estados assíncronos e reconciliação; tratar valores, moeda, competência, taxas, estornos e chargebacks. Não liberar acesso por simples retorno visual do checkout.
- Caso queira oferta paga após trial, calcular preço a partir de condições comerciais aprovadas e mandato explícito; permitir cancelamento e revogação e impedir cobranças duplicadas.
- Validar fiscalidade, emissão de documentos e relatórios com orientação profissional. Dados financeiros precisam de rastreabilidade e controle de acesso.

### 5. Equipamentos e parceiros

- Homologar integrações de catraca, QR, NFC, RFID, biometria e reconhecimento facial somente em equipamentos e ambientes autorizados, pela documentação do fabricante/OEM.
- Separar identidade, direito de acesso, check-in e passagem física. Adotar revogação, offline limitado, sincronização, auditoria, recuperação e procedimento seguro de contingência. Não comprometer saída de emergência.
- Integrar plataformas de benefícios por processos oficiais de parceria, credenciais de homologação, configurações por unidade e confirmação dos check-ins e repasses.
- Assinar e validar webhooks, limitar seus escopos, retries e idempotência; não registrar dados de cartão, credenciais, ou payloads pessoais em logs.

### 6. E-mail e comunicação

- Configurar um domínio de envio próprio, transporte SMTP ou API de e-mail transacional legítima, autenticação de domínio (SPF, DKIM e DMARC), filas e confirmação de entrega.
- Definir templates, finalidades, preferências de comunicação e limites de envio. Não reutilizar remetentes de terceiros nem disparar mensagens sem autorização apropriada.
- Para login e convites, utilizar tokens seguros, expiração, revogação e fluxo de recuperação; não enviar senhas permanentes em texto aberto.

### 7. Privacidade, segurança, disponibilidade e custos

- Definir papéis de controlador/operador, base legal, minimização, retenção, portabilidade, exclusão quando aplicável e resposta a incidentes. Avaliar especialmente dados de saúde, biometria, menores e dados financeiros.
- Validar criptografia e gestão de segredos; logs sem dados pessoais, tokens ou senhas; monitorar incidentes, dependências e permissões; realizar auditorias exclusivamente autorizadas.
- Implementar backups versionados e testar restauração/recuperação, alertas, observabilidade, CI/CD, rollback, filas e capacidade. Definir RPO/RTO e revisar riscos de indisponibilidade.
- Medir desempenho e custo reais antes de prometer escala. Planos gratuitos de infraestrutura podem ter expiração, suspensão, limites, indisponibilidade ou ausência de backup. Não presumir que uma oferta comercial de hospedagem permaneça gratuita.

### 8. Lançamento controlado

Execute testes de aceitação em staging isolado: cadastro/convite/login/MFA, aprovação e assinatura, isolamento de duas empresas, permissões e revogação, trial vencido, cobrança idempotente e estorno, conciliação, cancelamento, falhas de equipamento, recuperação de backups, experiência mobile, acessibilidade e operação offline quando aplicável. Realize piloto com clientes e equipamentos autorizados. Configure suporte e incidentes antes de abrir acesso público.

A arquitetura permite adaptar a hospedagem ao contexto: frontend e BFF em Next.js, API em serviço Node, banco PostgreSQL gerenciado ou autogerido e workers/filas conforme necessidade. Também é possível usar ambientes containerizados próprios. Nenhum provedor, contrato pago ou conta específica é pré-requisito imposto pela edição aberta. Não aponte a demonstração para a infraestrutura de produção.

## Contribuições

- Trabalhe em branch separada e mantenha alterações pequenas, revisáveis e documentadas.
- Use dados sintéticos, referências genéricas e segredos efêmeros somente para testes locais.
- Escreva testes para novas regras, inclusive falhas, concorrência e escopos inválidos; preserve compatibilidade e histórico de migração.
- Não declare um módulo real/homologado com base em mock, checklist ou interface visual.
- Não publique dados pessoais, credenciais, arquivos de banco, capturas de clientes ou artefatos privados.
- Em issues de segurança, não publique segredos ou dados de terceiros; solicite um canal privado de manutenção apropriado.

Consulte [LICENSE](LICENSE) para as condições de cópia, uso, alteração e redistribuição do código.
