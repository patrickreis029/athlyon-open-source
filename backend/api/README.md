# Athlyon — backend local Fase 6

Ambiente de desenvolvimento com **API HTTP TypeScript + PGlite**, migrations e
RLS do banco local; não é API disponível na internet nem release comercial.
Node 24 executa TypeScript por remoção nativa de tipos. Fastify não estava
instalado; usamos `node:http` para esta fatia, sem dependência externa adicional.
Não mudar runtime de produção sem decisão e revisão.

## Executar

Desde `athlyon-next`:

```sh
npm ci
node backend/api/server.ts
node --test backend/api/server.test.ts
```

Servidor escuta somente `127.0.0.1:8790`. Porta alternativa:
`ATHLYON_API_PORT=8791`. Recusa `NODE_ENV=production`.
PGlite em memória por padrão; opcionalmente use um diretório **local e
absoluto**, separado de dados reais, pela variável `ATHLYON_LOCAL_DB_DIR`.
Não aceita URL de banco externo. Não confundir rótulos públicos de sessão
fixture com segredos, autenticação ou JWT reais.

GET `/dev/session` com header `x-demo-session: demo-a-owner` fornece
tenantId e unitIds fictícios. Outras sessões: `demo-b-owner`,
`demo-a-reception`, `demo-a-finance`. O servidor resolve o escopo e
intersecta com unidade/tenant da rota, papel fixture e RLS do banco.
Nenhum payload permite escolher principal ou estado financeiro arbitrário.
Fixture owner assina contrato e envia eventos de pagamento sintético.
Recepção cria cadastro e matrícula, financeiro cria faturas. As demais
permissões reais (MFA/auditoria individual, prova jurídica do aceite,
autorizações de aluno, professor e parceiro) ainda não existem.

## API

Prefixo `/api/v1/tenants/{tenantId}/units/{unitId}`.
GET lista usa `{items,page:{nextCursor}}`, GET item retorna recurso direto.
POST cria recurso e retorna o objeto. POST ordinário requer
`Idempotency-Key`; o hash e resultado ficam na mesma transação de banco
que a alteração. Mesmo payload/chave devolve resultado anterior; divergência 409.

| Operação | Estado |
|---|---|
| GET/POST /students | Local: cadastro / lista |
| GET /students/:id | Local |
| GET/POST /plans | Local |
| GET /plans/:id | Local |
| GET/POST /enrollments | Local: matrícula + contrato pendente atômicos |
| GET /enrollments/:id | Local |
| GET /contracts, /contracts/:id | Local |
| POST /contracts/:id/sign | Local: aceite explícito sintético (owner) |
| GET/POST /invoices, GET /invoices/:id | Local: contrato assinado e valor da snapshot do plano |
| GET /entitlements, /entitlements/:id | Extensão local não prevista no draft OpenAPI |
| GET /api/v1/health | Local |
| PATCH, cancelamento, pagamentos reais, demais rotas da spec | Não implementadas |

Corpo de aluno: `{name,memberRef?}`.
Plano: `{name,priceMinor,currency:"BRL",period:"monthly"}`.
Matrícula: `{studentId,planId,planVersion}`.
Contrato: `{acceptanceRef}`.
Fatura: `{enrollmentId,dueDate}` (data civil ISO).

POST `/dev/tenants/{tenantId}/units/{unitId}/payment-events` com
`{invoiceId,eventId,type:"pending"|"confirmed"|"refund"}`.
Exclusivo para a fixture local; owner. Tipo refund é estorno integral
sintético. Valor e unidade são derivados da fatura; nenhum dado de cartão,
credencial externa, montante arbitrário ou confirmação de provedor aceito.
Evento deduplicado por referência fixture. Evento pendente tardio não
reverte confirmação. Refund anterior ao confirmado permanece sem acesso
e impede ativação após confirmação. Na primeira confirmação, a validade
ativa inicia na data/hora da confirmação e usa o período calendário
gravado na matrícula (daily, monthly, quarterly, semiannual, annual). O cálculo de mês calendário PostgreSQL preserva o horário e limita ao último dia do mês subsequente quando necessário (ex.: 31/01 → 28/02 em ano comum). UTC no ambiente local.
Pack/custom, renovação, políticas de congelamento e parcial não foram
implementados nesta fatia.

## Limites e divergências de contrato

- Dados locais sintéticos, sem contatos externos, real PSP, catraca, API
  pública, autenticação JWT, sessão de usuário, cobrança SaaS ou deploy.
- O fluxo integra cadastro/matrícula/contrato/fatura/direito de acesso.
  Direito ativo ancora validade; não representa passagem física.
- Aceite fixture não constitui assinatura legal nem evidência de identidade.
- Idempotência por transação PGlite; a tabela tem validade prevista, mas
  não existe job de expiração. Sem alegação de exactly-once distribuído.
- Cursor inicial UUID simples (não opaco vinculado aos filtros);
  erros Problem Details e health na forma do draft; ETag nos GETs sem If-Match
  (não há PATCH). Aderência completa OpenAPI não demonstrada.
- Corpo máximo 8KiB. Sem rate limiter multi-instância, monitoramento,
  auditoria de todos os endpoints, outbox/distribuição de eventos,
  liquidação, reconciliação, chargeback, pagamentos parciais nem homologação.
- RLS e grants verificáveis em PGlite no ambiente local; não substituem
  testes com PostgreSQL produtivo, conexões concorrentes e autenticação real.
- Proxy frontend deve ser restrito a ações locais autorizadas; não repassar
  URL, principal ou headers de privilégio arbitrários do navegador.

## Gestão de equipe (incremento Fase 6)

Rotas locais adicionais sob o prefixo canônico de tenant/unidade:

| Rota | Método | Corpo |
|---|---|---|
| /team-permissions | GET | — |
| /team-candidates | GET | — |
| /team-profiles | GET, POST | `{name,permissions:[key,...]}` |
| /team-members | GET, POST | `{principalId,profileId}` |
| /team-invites | GET, POST | `{recipientRef,profileId}` |
| /team-profiles/:id/revoke | POST | `{}` |
| /team-members/:id/revoke | POST | `{}` |
| /team-invites/:id/revoke | POST | `{}` |
| /team-audit | GET | — |

GET retorna `{items,page:{nextCursor:null}}` (máximo 100 registros, sem
paginação de equipe nesta fatia). POST retorna objeto com o estado alterado,
requer `Idempotency-Key`. Somente owner fixture. A autorização também é
validada pelo RLS do banco em contexto de tenant sem unidade pré-selecionada;
toda consulta/comando limita explicitamente a unidade da rota. Candidatos
são principais fictícios já vinculados ao catálogo elegível do tenant,
nunca lista global de identidades nem dados de contato. Convite é apenas
registro local `DEMO-...` com expiração de sete dias, sem envio, credencial
ou aceite. O registro pode ser revogado, não cria acesso automaticamente.

Permissões disponíveis de fato nesta API: `read` (leitura de alunos,
planos, matrículas, contratos e direitos), `student.write`,
`plan.write`, `enrollment.write`, `invoice.read`, `invoice.write`.
`read` é pré-requisito e `invoice.write` requer `invoice.read`.
A permissão `audit.read` existe no modelo de DB, mas não está no catálogo
delegável desta API; a trilha de equipe é exclusiva do owner. Não é
possível delegar ownership, operações de plataforma, edição de
perfis, aceite contratual ou eventos de pagamento simulados.

Permissões efetivas são verificadas no banco a cada operação de
funcionário (incluindo replay, antes da idempotência), não copiadas de
um header, cache ou token de privilégio. Rótulos `demo-a-employee` e
`demo-b-employee` identificam fixture sem vínculo inicialmente.
A concessão cria membership custom exclusivamente na unidade e habilita
a operação; a revogação de membership ou a desativação do perfil retira
o acesso na requisição seguinte. Papéis existentes são aditivos: para
substituir um papel por conjunto mais restrito, revogue explicitamente
o vínculo anterior. Perfil custom revogado fica histórico, um novo
vínculo pode ser concedido. Um perfil desativado não pode receber novo
vínculo. Nenhuma alteração é feita em ownership.

Trilha de auditoria registra entidade, operação, instante e principal
responsável; não expõe conteúdo privado do payload. Não há autorização
de equipe nas demais rotas ainda não implementadas, identidade real,
gestão de usuários externos, registro de aceite de convite, MFA,
separação de alçadas por valor, integração de e-mail ou login real.
Rotas `/team-*` são extensão local, não declaradas no draft OpenAPI
original. A rota `/staff` desse draft permanece não implementada.

## Inventário de integrações (incremento 0005)

Rotas locais adicionais, owner-only por unidade, sob o prefixo canônico de
tenant/unidade:

| Rota | Método | Corpo / retorno |
|---|---|---|
| /integrations | GET | Catálogo e estado local por unidade; `{items,page}` |
| /integrations | POST | `{provider}`, cria registro local |
| /integrations/:id | GET | Registro local |
| /integrations/:id | PATCH | `{requirementsReviewed,sandboxPlanReviewed,dataScopeReviewed}`, três booleanos |
| /integrations/:id/diagnostics | GET | Histórico de snapshots locais (até 100) |
| /integrations/:id/diagnostics | POST | `{}`, novo snapshot de checklist |

Catálogo fixo: Pagar.me, Stone, API Athlyon, Webhooks Athlyon, Wellhub,
TotalPass, Acesso IoT, Control iD, Topdata, Henry, Digicon. A descrição
de cada item é apenas a categoria planejada de integração. Cadastro
ausente tem `id:null`, não significa serviço instalado. O banco deriva o
estado exclusivamente do checklist: `not_started` (nenhuma marcação),
`local_checklist` (revisão parcial), `awaiting_homologation` (três
marcações). O usuário não escolhe estado nem informa segredos, credenciais,
URLs, endereços ou parâmetros de dispositivos. Um checklist completamente
marcado não constitui teste técnico, aprovação comercial ou homologação.

O diagnóstico é um snapshot **local** dos três booleanos, armazenado
como histórico com resultado calculado `local_checklist_complete` ou
`local_checklist_incomplete`. Não testa conectividade nem acessa terceiros.
O banco produz eventos de auditoria das alterações. POST/PATCH requerem
`Idempotency-Key`; repetição do mesmo diagnóstico com mesma chave não cria
novo snapshot. O teste HTTP usa diretório temporário exclusivamente
sintético, reinicia o processo de API/banco e verifica a persistência do
registro e de ambos os snapshots, sem alterar dados reais.

Nenhuma rota cria comando de dispositivo, abre/fecha acesso, envia e-mail,
consulta fornecedor, registra webhook externo ou guarda segredo. Nenhuma
integração foi ativada ou homologada. Rotas são extensão local fora do
draft OpenAPI inicial; sem publicação, histórico paginado, validação
externa, MFA ou concorrência distribuída.

## Ficha e ciclo de vida do aluno (incremento 0006)

Rotas sob o prefixo canônico de tenant/unidade. Nesta fatia, owner fixture
é exigido para consultar o estado efetivo e executar as ações administrativas.

| Rota | Método | Corpo |
|---|---|---|
| /students/:id | PATCH | `{name?,memberRef?}` (mínimo um campo) |
| /students/:id/block | POST | `{}` |
| /students/:id/unblock | POST | `{}` |
| /students/:id/archive | POST | `{}` |
| /students/:id/access-state | GET | — |
| /enrollments/:id/freeze | POST | `{}` |
| /enrollments/:id/reactivate | POST | `{}` |
| /enrollments/:id/cancel | POST | `{}` |
| /payment-method-readiness | GET | — |

Cada escrita exige `Idempotency-Key` e `If-Match: "<version>"` (versão
obtida no GET/DTO). Ausência da versão: 428; versão divergente: 412.
O hash idempotente inclui a versão; o replay legítimo retorna resultado
já persistido. Não há campo livre motivo (não armazenado nesta fatia).
O banco registra trilha entidade/operação/ator/data.

O bloqueio é overlay independente, não altera contrato/fatura; mesmo um
pagamento confirmado não remove `accessBlocked`. Direitos nominais
podem constar ativos mas acesso efetivo é falso. `access-state` calcula
autorização com função SQL que verifica aluno registrado e desbloqueado,
matrícula ativa, contrato assinado, pagamento quitado e validade atual.
Não aciona equipamento, check-in ou passagem.

Trancamento de matrícula ativa suspende o direito sem alterar o intervalo
original. Reativação exige matrícula trancada, aluno elegível, cobertura
original ainda válida e paga; não estende ou renova o período. Estorno
durante trancamento revoga o direito e não reativa matrícula. Cancelar é
terminal, revoga direitos e preserva contrato, fatura, pagamento e histórico;
pagamento tardio é registrado financeiramente sem reativar matrícula
cancelada. Arquivar aluno representa estado inativo e bloqueado,
sem exclusão física e sem restauração nesta fatia. A consulta conserva
cadastro e históricos. Não existe rota DELETE. O status bruto do direito
não pode ser apresentado como autorização efetiva.

Readiness de cartão recorrente informa `awaiting_official_provider`,
sem cadastro de cartão, coleta de PAN/CVV, credencial, token real ou
fictício, provedor ou cobrança real. Contratação futura requer integração
e tokenização oficial homologada, autorização e revisão de segurança.

## Planos de contrato e políticas comerciais (incremento 0007)

POST `/plans` continua requerendo `name,priceMinor,currency,period`
(preço inteiro BRL). O owner fixture pode incluir parâmetros opcionais:
`contractType` (fixed_term/recurring/package/day_pass),
`maxEnrollments` (1–100000 ou null), `entryLimit` (1–100000 ou null),
`entryPeriod` (day/week/month ou null, sempre pareado ao limite),
`scheduleDays` (dias ISO 1–7, sem repetição),
`scheduleStart`/`scheduleEnd` (HH:mm, ambos null ou janela no mesmo dia,
fim posterior ao início). Defaults: prazo fixo, sem limite, todos os
dias, sem janela de horário.

PATCH `/plans/:id` aceita atualização parcial dos campos, owner-only,
`If-Match: "<version>"` + `Idempotency-Key`. O GET/lista e respostas
incluem campos de política e `seatsOccupied`, `seatsAvailable`
(null quando ilimitado). A unidade é a da rota; não existe extensão
de direito multiunidade nesta fatia. A contagem de disponibilidade é
fotografia da leitura; a transação DB verifica capacidade novamente.
Matrículas não terminais reservam vaga, inclusive pagamento pendente
e trancamento. Cancelar libera a vaga. Redução abaixo das reservas é
recusada. Teste local não comprova concorrência PostgreSQL distribuída.

Ao criar matrícula, DB grava snapshot da política (tipo contrato,
capacidade, limite/frequência de entrada, dias/janela) e preço/período do
plano. Nova versão não altera matrícula anterior nem o valor faturado
com base na snapshot. Tipo recorrente é apenas configuração, não inicia
cobrança real ou autorização de pagamento. Pack/custom continuam sem
cobrança automática no fluxo inicial.

Horário e dia são avaliados no fuso da unidade, padrão America/Sao_Paulo,
limite inferior inclusivo, fim exclusivo; janelas que atravessam a
meia-noite não suportadas. O estado efetivo do aluno usa o snapshot.
Em 0008, a leitura owner usa contador exclusivamente sintético do banco
(quantidade de registros confirmados na janela civil diária/semanal/mensal;
semana começa segunda-feira). Ausência de permissão de leitura do contador
falha fechado para planos limitados. O DTO access-state inclui synthetic:true
e cada matrícula limitada apresenta usage {source:'synthetic_local',count,
limit,period,remaining}. A elegibilidade não representa passagem física
nem validação por hardware. Não existe endpoint HTTP para registrar
entradas sintéticas ou reais; a função de registro está restrita às
provas locais do módulo DB. A UI deve distinguir contagem sintética
de produção e não oferecer comando/controle de dispositivo.
