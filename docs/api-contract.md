# Athlyon — contrato API v1 preliminar (draft.1)

29/12/2026 | **Especificação para revisão, não implementação.** O arquivo `openapi.json` é OpenAPI 3.1/JSON. Nenhum endpoint, ambiente, integração, SLA, autorização comercial ou domínio está declarado disponível. Não contém chaves nem dados reais. Arquitetura aprovada: monólito modular relacional portátil, Vercel frontend/BFF, Supabase Auth/Postgres/Storage SP, futura avaliação Render. Framework final depende de spike.

## Identidade e autorização

- API canônica `/api/v1`. Cada solicitação humana usa JWT de sessão emitido pelo Athlyon/Supabase Auth; verificar emissor, público, validade, sessão e vínculo efetivo. MFA obrigatório para perfis privilegiados e atos sinalizados. Não confiar em claims alteráveis pelo cliente.
- Integrações usam credencial própria Athlyon de duração limitada e revogável, segregada por ambiente e vinculada a tenant, unidades e escopos. Nunca reutilizar token de PSP, parceiro ou serviço de banco. Gateway é tipo especializado de integração; só atua no equipamento/unidade registrada. Emissão, rotação e revogação ainda dependem de modelo operacional.
- `tenantId` da rota é organização SaaS; unidade é subordinada a organização e entidade legal. Validação obrigatória de vínculo, módulo contratado, unidade e recurso antes de qualquer leitura/escrita. Empresa e unidade nunca são autorizadas pelo cabeçalho de origem ou payload.
- Escopo não é autorização por si. Interseção: principal ativo ∩ autorização da organização ∩ unidade concedida ∩ módulo ∩ ação do papel ∩ propriedade/vínculo ao recurso ∩ alçada e estado. Acesso negado por padrão. Servidor aplica em cada chamada, não apenas ocultação na UI. RLS em todas tabelas expostas e políticas em storage; credenciais privilegiadas limitadas ao backend. Testes da matriz de domínio e RLS são requisito.
- Admin da plataforma usa papéis exclusivos e MFA; enxerga metadados SaaS, módulos e estado operacional apenas. Não recebe permissão global de alunos/treino/financeiro; suporte de dados exige autorização legítima, justificativa, escopo delimitado e auditoria. Ações financeiras, estornos e gestão de credenciais exigem alçadas e auditoria; não aceitam bypass por parceiro.
- Para alunos, acesso próprio/dependente legitimamente vinculado, e para professores, alunos vinculados. Papel de responsável não significa acesso irrestrito a saúde de terceiros; finalidade e consentimento onde aplicáveis, autorização jurídica específica. Relatório consolidado apenas para vínculos de rede explícitos. Sem identidade global de aluno deduplicada por CPF entre tenants.

## Mapa resumido de rotas e escopos

Todas as rotas de unidade prefixadas por `/tenants/{tenantId}/units/{unitId}`. Coleções GET paginadas e GET item, POST cria somente onde especificado. Sufixos ":read", ":write" são escopos distintos; permissões de ação não são implicadas por ":write".

| Recursos | Operações propostas | Escopo |
|---|---|---|
| /students | lista, detalhe, cadastro, alteração | students:read/write |
| /plans | lista, detalhe, criação de plano | plans:read/write |
| /enrollments | lista, detalhe, criação, cancelamento | enrollments:read/write/cancel |
| /contracts | lista, detalhe, aceite | contracts:read/sign |
| /invoices | lista, detalhe, gerar obrigação conforme contrato | invoices:read/write |
| /payments | lista, detalhe, iniciar pagamento, pedir estorno | payments:read/initiate/refund |
| /sessions, /bookings | lista, detalhe, turma, reserva, cancelamento | schedule:read/write, bookings:read/write/cancel |
| /workouts | lista, detalhe, prescrição | workouts:read/write |
| /products, /stock-movements | lista, detalhe, criação produto, movimento auditado | inventory:read/write |
| /access-decisions, /access-passages | decisão, consulta, evidência física | access:read/decide/report |
| /partner-checkins | iniciar validação oficial, acompanhar | partners:read/checkin |
| /leads | lista, detalhe, cadastro | crm:read/write |
| /staff | lista, detalhe, cadastro | staff:read/write |
| /webhook-subscriptions | lista, detalhe, cadastro, pausa | webhooks:read/write |
| /reports | leitura por data e escopo | reports:read |
| /tenants/{tenantId}, /tenants/{tenantId}/units | consulta de empresa/unidades, criar unidade | tenant:read, units:read/write |
| /tenants/{tenantId}/audit | consulta filtrada auditoria | audit:read |
| /platform/tenants | metadados SaaS, criação de empresa, alteração de módulos | platform:tenants:read/write, platform:modules:write |

### Exemplos fictícios

Tenant exemplo `10000000-0000-4000-8000-000000000001`; unidade `20000000-0000-4000-8000-000000000001`; aluno `30000000-0000-4000-8000-000000000001`; plano `40000000-0000-4000-8000-000000000001`. Domínio fictício `https://sandbox.athlyon.invalid`.

```http
POST /api/v1/tenants/10000000-0000-4000-8000-000000000001/units/20000000-0000-4000-8000-000000000001/students
Authorization: Bearer <TOKEN_FICTICIO>
Content-Type: application/json
Idempotency-Key: cadastro-exemplo-0001

{"name":"Aluno Exemplo","memberRef":"SYNTH-001"}
```

Criar cadastro não implica matrícula nem direito de acesso. Depois, enviar comando de matrícula com aluno/planId/planVersion concedidos; contrato e fatura têm estado próprio. Pagamento inicia via referência da fatura, método e eventualmente token gerenciado pelo provedor. Em resposta 202, ler o pagamento quando disponível; **não interpretar 202 como confirmação de crédito**. Direito de acesso deve ser derivado de contrato, pagamento confirmado, regras de unidade e validade, não apenas status de cadastro. Não existe endpoint genérico para definir estado "paid" ou liberar fisicamente catraca. Cancelamento e estorno são ações de domínio sujeitas a regras, evitando PATCH arbitrário de estado financeiro.

## Limites, erros, compatibilidade

- Propostas de sandbox: 60 requisições/minuto por principal/tenant, teto de 10 comandos/minuto para operações financeiras; capacidade e quotas de produção NÃO fixadas. Excedente 429 + Retry-After; fila respeita os limites oficiais do parceiro. Medir rajadas, 95/99 percentis e latência por unidade.
- Paginação cursor opaco, vinculada a filtros e escopo; padrão 25, máximo 100 itens. Ordem estável; paginação não é snapshot financeiro. Exportação futura por job + manifesto/checksum. Máximo de corpo JSON proposto 256 KiB para API, uploads via storage privado com autorização e restrição de mídia. Limites maiores de importação/arquivos devem ser validados e não passar por API comum.
- Data/hora ISO 8601 UTC, timezone IANA da unidade para apresentação e regras, datas civis sem inferir timezone. Valores financeiros inteiros em centavos BRL; arredondamento e moeda devem ser decididos na regra de domínio, não por JavaScript float. Preço e montante confiáveis derivados de contrato/fatura. Internacionalização posterior.
- Chaves idempotentes obrigatórias para comandos de escrita: escopo ambiente + tenant + principal + operação + chave. Mesma chave e mesmo conteúdo retornam resultado original; divergência 409. Persistência atômica com estado e outbox. Prazo inicial de 72h no sandbox; finanças preservam a deduplicação por referência durável do negócio/provedor além do TTL. Nunca disparar cobrança duplicada quando resultado externo desconhecido.
- Alterações concorrentes usam ETag/If-Match onde indicadas; ausência 428 e versão divergente 412. HTTP 409 para conflitos de estado; 422 para regra de domínio inválida; 401 autenticação ausente/expirada; 403 permissão de ação; 404 uniforme para objeto ausente/fora do escopo sem revelar sua existência; 429 cota; 503 indisponibilidade. Erros em application/problem+json, mensagem operável e traceId sem dados pessoais/segredos.
- Versionamento: URI major v1 e schemaVersion para eventos. Acrescentar campos opcionais somente se consumidores tolerarem novas propriedades; mudanças incompatíveis exigem v2 e plano de depreciação aprovado. A spec inicial emprega objetos fechados para validação de comandos; clientes de resposta devem tolerar extensões documentadas. OpenAPI é referência, não prova de serviço implantado.

## Eventos, inbox / outbox e entrega

O catálogo de eventos proposto consta no objeto `EventEnvelope`: aluno criado/atualizado; matrícula criada/ativada/cancelada; plano renovado; pagamento confirmado/recusado/estornado; fatura vencida; contrato assinado; check-in realizado; acesso autorizado/negado; reserva criada/cancelada; estoque atualizado; passagem confirmada; validação parceiro.

Envelope com ID único, versão de esquema, tenant/unidade, ID e versão de entidade, instante ocorrido e correlação. Conteúdo mínimo por evento, sem nome, CPF, documento, biometria, saúde, tokens ou credenciais. `data` contém apenas status/código de motivo nesta versão; schemas específicos por tipo ainda exigem aceite. Filtrar eventos por escopo e unidade da assinatura.

Exemplo (fictício):
```json
{"id":"50000000-0000-4000-8000-000000000001","type":"payment.confirmed","schemaVersion":1,"tenantId":"10000000-0000-4000-8000-000000000001","unitId":"20000000-0000-4000-8000-000000000001","entityId":"60000000-0000-4000-8000-000000000001","entityVersion":2,"occurredAt":"2026-12-29T19:00:00Z","correlationId":"70000000-0000-4000-8000-000000000001","data":{"status":"confirmed"}}
```

- Transação de domínio grava alteração, auditoria e outbox. Dispatcher persistente leva ao worker/fila com referência de tenant; consumidor idempotente e dedupe antes de aplicar efeitos. Entrega pelo menos uma vez, possível repetição ou fora de ordem; versão monotônica por agregado e reconciliação. Nunca prometer processamento exatamente uma vez por sistemas externos.
- PSP/parceiro inbound: endpoint distinto, validação oficial dependente de homologação, autenticidade do evento, comparação de tenant/recebedor/unidade/valor/referência, inbox durável, dedupe e reconciliação antes da mudança de estado. Tratar evento tardio/duplicado/desconhecido. Não confundir retorno visual, autorização de acesso, decisão física, presença ou check-in.
- Webhooks de saída: HTTPS validado, autenticação criptográfica assinada com segredo por assinatura, rotação e timestamp/ID para prevenir replays; não transmitir segredo no evento. Contrato de canonização/algoritmo e janela do relógio deve ser decidido em especificação versionada após seleção de biblioteca. Endpoint precisa ser aprovado/verificado, com controle de destinos e risco SSRF; não permitir destinos internos ou redirecionamentos arbitrários.
- Entrega externa em fila separada do estado de negócio, com backoff limitado, jitter, tentativas e falha terminal auditada. Proposta sandbox de até 8 tentativas em 24h, 2xx confirma recebimento, não execução de negócio pelo terceiro; 429/503 temporários respeitam Retry-After. Reprocessamento por operador autorizado, mesma identidade de evento, novo registro de entrega. Atraso/falha não desfaz pagamento confirmado. Aprovar política de retenção e criptografia de logs; sem payload sensível.
- Integração física: acesso autorizado não aciona saída; passagem física só consta confirmada a partir de evidência de equipamento homologado e unidade correta. Estado desconhecido preservado em falhas. Não tratar 422 externo como acesso. Mecanismo local de emergência independente de aplicação.

## Sandbox e critérios verificáveis

- Ambiente isolado (projeto/DB/credenciais/domínios próprios), seed determinístico totalmente fictício com dois tenants, duas unidades cada, papéis variados, um gateway fictício, provedor simulado e eventos repetidos. Não acessar PSP, hardware, cadastro real, enviar e-mail ou contato externo.
- Fixtures: criar cadastro/matrícula/contrato/fatura; pagamento pendente -> confirmado simulado -> acesso segundo regra; erro, duplicidade, reembolso, cancelamento; última vaga concorrente; estoque/estorno; relatório filtrado; integração não vinculada negada; suporte plataforma sem leitura acadêmica. Exercitar cliente e servidor, RLS, storage e jobs.
- Gate: lint OpenAPI por ferramenta específica, validação de cada request/response e exemplos, aderência de implementação ao contrato, autorizações sintéticas por papel/escopo/unidade, idempotência, concorrência, logs seguros, teste de recuperação e métricas. Parser JSON não equivale a servidor implementado.
- Dados fictícios, sem domínio acessível; portal de dev, obtenção e revogação de credenciais, limites por cliente, sandbox e credenciais segregadas ainda não implementados.

## Portabilidade e evolução

API HTTP/OpenAPI independente do runtime. BFF Vercel delega ao núcleo modular, e Postgres guarda estado; autenticação Supabase com adaptador de identidade e validação por domínio. Casos de uso não dependem de Request/Response de provedor. Outbox/inbox e worker por interface; preferir queue Postgres inicial após teste. Artefatos contêiner Docker e configuração externa, sem hardcoding de rota pública. Render candidato de processo contínuo, não substituto automático: regions oficiais sem São Paulo. Medir tráfego/latência/transferências internacionais e revisar LGPD; priorizar núcleo síncrono próximo ao DB SP. [Render](https://render.com/docs/regions), [Supabase](https://supabase.com/docs/guides/platform/regions), [Vercel](https://vercel.com/docs/functions/usage-and-pricing).
Migração com fixtures/sandbox, teste comparativo, canary e rollback; manter mesmo contrato v1 e uma autoridade de escrita por tarefa. Não duplicar webhooks/outbox durante mudança de runtime. Separar workers quando evidência de saturação/latência/falhas justificar. Não implantar produção sem aprovação.

## Lacunas explícitas para revisão de Fase 6+

Esta é uma fatia inicial de contrato, não a API completa da missão: faltam schemas detalhados para assinaturas aluno e SaaS, liquidação/ledger/recebíveis, contratos digitais e congelamento, PDV/venda, treino executado/avaliações, relatórios financeiros, gestão por entidade legal, migração/exportação, suporte e auditoria admin, credenciais e portal, parceiros/PSPs por fornecedor homologado, webhook deliveries/replay/autorização, regras de QR/offline, segregação de domínios sensíveis e LGPD. Falta decidir políticas de retenção, limites reais, assinatura de webhook, autenticação de integração, estados de cada entidade e cobertura de autorização. Os endpoints propostos não autorizam operação nem comprovam integração comercial. Não usar como contrato final com terceiros antes de revisão jurídica, técnica e homologação.

### Adendo da auditoria cruzada

Fatura admite `partial` (pagamento parcial), sem implicar quitação ou direito de acesso; estorno requer montante positivo integral em centavos e não superior ao saldo elegível. Pagamentos incluem referência interna da conta recebedora definida pelo vínculo PSP + entidade legal + unidade; somente a conta original aceita estorno. O vínculo recebedor e verificação de configuração não são escritos pelas rotas públicas propostas. Faturas/pagamentos aluno-academia não incluem cobrança da assinatura SaaS do Athlyon, que terá agregado, recebedor, eventos, reconciliação e escopos separados em versão posterior.

Decisão inclui validade UTC, versão da política e versão do direito de acesso (nula se ausente). Passagem inclui direção e referência do dispositivo vinculada à credencial gateway; estados `confirmed` (evidência de passagem), `not_performed` (evidência de não ocorrência), `unknown` (evidência insuficiente). Saída emergencial segue sempre regras físicas independentes. Não inferir passagem de ausência de retorno nem de decisão.
