# Control plane Athlyon SaaS — fixture local

Estado: **validado localmente**, não publicado. Este serviço não faz parte das
rotas administrativas da academia, não concede ao proprietário uma função
de plataforma e não usa Stripe/Supabase remoto.

## Como rodar o teste

Instalar as dependências do projeto e as dependências fixadas em backend/auth:
```bash
npm ci --ignore-scripts
npm --prefix backend/auth ci --ignore-scripts
node --test backend/admin/platform.test.mjs
```

O teste abre servidor HTTP em 127.0.0.1 porta efêmera e encerra ao terminar;
banco PGlite e identidades são sintéticos. Não há emissão/registro de
administradores pela API nem login real. A inicialização explícita
`seedPlatformFixture(db,subject)` só aceita sujeito sintético escolhido pela
rotina confiável, distinto dos existentes em principal da academia. Não é
um procedimento de onboarding de administrador real ou persistência de
sessões. Tokens assinados são emitidos por createSyntheticAuth apenas em
memória para fixtures.

## Fronteira de autorização e estado

A migração 0016 cria schema privado **athlyon_platform**, papel
athlyon_platform_admin (NOLOGIN, NOSUPERUSER, NOBYPASSRLS), papel de auditoria
narrow e três tabelas com RLS FORCE: admin_principal, organization_control e
control_audit. O papel de plataforma lê somente identificação mínima da
organização (nome/id) e contagem de unidades. Não lê principal/membership,
aluno, contrato, fatura, recibo, financeiro ou detalhes de unidade.
O papel athlyon_app não acessa o schema de plataforma. Função de escrita
da auditoria possui papel separado que só insere registros autorizados;
não há UPDATE/DELETE no histórico acessível ao administrador.

O serviço recebe autorização criptograficamente verificada e exige AAL2
**de fixture** e principal ativo explicitamente cadastrado no schema.
Não responde a metadados de usuário, tenant/owner de academia, header de
demo ou role passado por cliente. O callback de DB é interno e SQL fixo,
sem query livre. A autoridade é conferida em transação.

## Interface local (não deploy)

- GET /platform/v1/organizations: lista de até 100 organizações registradas,
  nome/id, quantidade agregada de unidades, estado de preparação, módulos
  selecionados, estado de readiness de faturamento e versão.
- PATCH /platform/v1/organizations/:id: If-Match com versão (etag entre
  aspas), JSON restrito a localStatus, modules e billingReadiness. Rejeita
  valor fora dos enums, módulo duplicado, campos extras e versão antiga.
- GET /platform/v1/organizations/:id/audit: até 100 eventos mais recentes,
  ator de plataforma, estado/version/timestamp. Estado anterior recuperável
  do evento imediatamente anterior, sem conteúdo operacional dos tenants.

Estados de preparação: draft / ready_for_review / paused / archived.
São **metadados locais**, não ativam/desativam academias de verdade,
não revogam sessões e não bloqueiam entrada de aluno. Módulos selecionados
são registro de intenção/configuração futura, não catálogo comercial nem
feature flags operacionais. Readiness: not_configured /
requirements_reviewed / awaiting_homologation. Não existe estado pagamento
confirmado, "conectado", valor, preço, cartão ou cobrança.

## Resultado e pendências

1/1 suíte HTTP com cenários positivos/negativos: duas organizações sintéticas
com duas unidades cada, proprietário sem acesso de plataforma, admin sem
vínculo na academia, AAL1 recusado, sessão ausente/revogada e demo recusados,
status/módulo/readiness atualizados com versão e auditoria, conflito 412,
campo/preço inventado e readiness conectado rejeitados. ACL confirma que
papel de plataforma não lê aluno/fatura e que papel de academia não lê
controle de plataforma. Estado local não altera cadastro real/local do aluno.

Pendentes antes de disponibilização real: login administrativo separado,
MFA real, onboarding e revogação persistentes, política de aprovação de
mudanças operacionais, gerenciamento/paginação de organizações, UI e
BFF segura sem emissão de credenciais no navegador, auditoria/monitoramento
operacional, cobrança SaaS e catálogo aprovados, isolamento e concorrência
em PostgreSQL nativo, testes E2E e autorização/homologação. Nenhum preço
ou recurso pago foi aprovado ou criado. Não há tela ligada automaticamente
ao painel de academia: o serviço é independente e fixture-only.

## Interface web fixture-only (incremento do painel)

A área “Plataforma SaaS” renderiza PlatformAdminWorkspace somente no perfil
visual admin. A seleção de perfil da demonstração não autentica ninguém:
a BFF só funciona quando **um processo de teste confiável** provisiona a sessão
administrativa sintética separada. O frontend nunca recebe JWT nem escolhe
identidade, tenant de autenticação ou papel. A BFF rejeita headers Authorization
ou x-demo-session vindos do navegador e exige ambiente development e origem
local (Origin loopback de mesmo protocolo/porta; quando o navegador omite
Origin, exige Sec-Fetch-Site same-origin e cabeçalho explícito de intenção
fixture, sem CORS). Configuração exclusivamente server
env, sem NEXT_PUBLIC_, sem defaults:

- ATHLYON_PLATFORM_DEMO_PORT: porta do servidor local de plataforma.
- ATHLYON_PLATFORM_DEMO_AUTHORIZATION: valor Bearer da fixture emitida no
  processo de teste; nunca publicar, persistir em navegador ou usar token real.

Servidor Next dev **deve** executar com hostname 127.0.0.1 quando esses valores
forem provisionados. O hostname/Origin no request por si só não comprova IP do
cliente; não expor esse ambiente por túnel, proxy ou host externo.
O token de fixture é autorização do processo local, não login/segurança
multiusuário de produção. Sem token configurado, API offline, sessão inválida
ou revogada, a UI informa indisponibilidade e não exibe dados inventados.
Resposta da origem deve ter marcador synthetic e DTO esperado; campos extras
não são encaminhados, conexão só ao backend loopback, sem redirect/no-store.

Operações: lista agregada, edição explícita de estado/módulos/readiness com
controle otimista de versão, histórico consultado na API. Nenhum valor
financeiro, preço, suspensão operacional ou habilitação real é executado.

Teste integrado: `node --test backend/admin/platform-bff.test.mjs`
gera token de fixture no processo e usa handler BFF com servidor HTTP
local real, testa listagem/mutação/auditoria, conflito de versão, rejeição de
origem/credencial fornecida pelo navegador, ausência/revogação, produção e
não exposição do token. **1/1 aprovado**. Typecheck Next aprovado.
Esse teste chama diretamente o handler comum da route.ts, não inicia Next.

Harness opcional real Next + browser (requer Playwright/Chromium e slot
exclusivo do servidor dev, sem outros processos no mesmo .next):
```
ATHLYON_RUN_PLATFORM_BROWSER_TEST=1 node backend/admin/platform-next-smoke.mjs
```
Gera identidade e token sintético dentro do test process, repassa credencial
apenas ao env do filho Next explicitamente loopback, testa UI persistida no DB,
auditoria, revogação e quatro viewports; encerra processos. **Harness Next + Chromium executado e aprovado:** listagem autenticada, alteração
e auditoria conferidas no banco, quatro viewports sem overflow, revogação
resultando em indisponibilidade e ausência de credencial no DOM/storage.
