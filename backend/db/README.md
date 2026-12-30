# Athlyon – Fundação relacional Fase 6 (local)

**Estado:** implementação e validação local da camada de persistência,
29/12/2026. Esta camada foi implementada após aprovação da
arquitetura, separadamente do spike e da interface. Não publicada.

## O que existe

- Migrações ordenadas (`0001_foundation.sql`, `0002_authorization_and_audit.sql`,
  `0003_domain_invariants.sql`), aplicadas individualmente em transação e
  registradas com SHA-256 em schema privado `athlyon_meta.migration`.
  O runner recusa versões desconhecidas ou checksum modificado.
- Schema relacional privado `athlyon`, 16 tabelas com RLS habilitada e forçada;
  referências compostas incluem tenant e, quando necessário, unidade. Estrutura
  de empresa/CNPJ/unidade, vínculo por papel/escopo, aluno por tenant, plano
  por unidade, matrícula, contrato, fatura, pagamento e entitlement separados.
- Chaves, vínculos e dados comerciais protegidos por colunas autorizadas e
  estado; não há exclusão física de alunos/planos pelo papel comum. A versão
  da linha e updated_at são mantidas pelo banco. A matrícula preserva versão,
  valor e periodicidade do plano selecionado.
- Fatura inicial só quando contrato aceito e matrícula aguardando pagamento,
  com valor da matrícula. Entitlement pendente não concede acesso. A transição
  simulada para ativo exige contrato assinado e fatura confirmada, com duração
  da periodicidade originalmente contratada contada a partir da confirmação.
  Reembolso sintético revoga o direito. Restrições deferidas no commit
  impedem alterações parciais incompatíveis desse ciclo.
- Eventos de pagamento sintéticos deduplicados por tenant+event_id, valor
  comparado à fatura, um pagamento no máximo por fatura inicial; idempotência
  de comandos em api_idempotency com tenant, unit, principal, operação,
  chave e hash, e atualização atômica no mesmo contexto.
- Trilha básica de alterações de domínio e inserts de eventos sintéticos via
  triggers com papéis dedicados, sem conteúdo de documentos ou cartão.
- Banco local em memória por padrão, persistência opcional em diretório local
  explícito, fixture determinística para dois tenants e quatro unidades.

## Executar testes

Da raiz do artefato:

    node --test backend/db/foundation.test.mjs

Dependência fixada no manifesto do artefato: `@electric-sql/pglite@0.6.4`.
Node 24.24.0; engine observada PostgreSQL 19.0/PGlite 0.6.4. **13 testes
aprovados, 0 falhas** em execução local de 29/12/2026: migrações, fixture,
isolamento entre empresas/unidades, cadastro e inativação com versão,
FKs compostas, matrícula/snapshot, aceite/fatura, confirmação e duração,
rollback por refund incompleto, refund/revogação, idempotência/rollback,
RLS/privilégios, domínio opt-in, reabertura persistente.

## Contrato backend / API

Exportações de `index.mjs` (tipos em `index.d.mts`):

    const db = await createDb({allowDevDomain:true}); // somente dev/test
    const fixture = await seedDemo(db); // dados integralmente fictícios
    await db.withContext(
      {tenantId:fixture.tenantId, actorId:fixture.actorId, unitId:fixture.unitId},
      async tx => tx.query(
        'SELECT id,display_name,version FROM student WHERE tenant_id=$1 AND home_unit_id=$2',
        [fixture.tenantId, fixture.unitId]
      )
    );
    await db.close();

A API canônica é responsabilidade da camada de HTTP. Todas as consultas
de dados do cliente usam parâmetros. A camada HTTP valida inputs e converte
conflitos e falhas para respostas sem detalhes internos.

- `withContext({tenantId,actorId,unitId?}, callback)`: transaction com
  role `athlyon_app` sem login/bypass, contexto local e validação do vínculo.
  `unitId` limita linhas também para owner quando fornecida; agregação sem
  `unitId` permanece limitada ao vínculo legítimo de tenant/unidades.
- `withDomainContext(...)`: role adicional, sem superuser/login/bypass;
  apenas local, opt-in, owner tenant-wide e identificador de unidade exigido.
  Destina-se à prova sintética de aceite e eventos financeiros; deve
  ser substituído por serviço autorizado após desenho/homologação real.
- `query()` e `transaction()` no objeto db são privilégios de
  manutenção/migração/fixture; **não são operações para request handlers**.
  Nunca expor esses métodos a clientes ou SQL fornecido pelo cliente.
- `DbScopeError` indica contexto/vínculo negado. Na camada API, distinguir
  autenticação ausente de autorização negada e preservar a não divulgação de
  existência de recursos externos ao escopo.
- O retorno do driver é `{rows,affectedRows}`; timestamps são tratados
  como datas e centavos como inteiros. O DB não aceita números fora do
  intervalo seguro definido nos CHECKs do modelo.

## Dados principais

| Tabela | Colunas relevantes |
|---|---|
| tenant/company/unit | id, tenant_id, company_id, name/legal_name, cnpj, timezone |
| principal/membership | id/auth_subject UUID (futura associação Auth), enabled, tenant_id, unit_id opcional, role_name |
| student/student_unit | tenant_id, id, home_unit_id, display_name, member_ref, status, version, created_at/updated_at; vínculos por tenant/aluno/unidade |
| plan | tenant_id, unit_id, id, name, amount_minor, BRL, period, status, version |
| enrollment | tenant_id, unit_id, id, student_id, plan_id, plan_version, amount_minor_snapshot, period_snapshot, status, starts_on/ends_on, version |
| contract | tenant_id, unit_id, id, enrollment_id, template_version, acceptance_ref, signed_at, status, version |
| invoice | tenant_id, unit_id, id, enrollment_id, amount_minor, currency, due_on, cycle_key, status, version; apenas ciclo inicial |
| entitlement | tenant_id, unit_id, id, enrollment_id, invoice_id, valid_from, valid_until, status, version |
| payment | tenant_id, unit_id, id, invoice_id, amount_minor, currency, merchant_account_ref, status, version |
| payment_event | tenant_id, unit_id, invoice_id, id, event_id, type, amount_minor, received_at |
| api_idempotency | tenant_id, unit_id, principal_id, operation, idempotency_key, request_hash, response_status/body, expires_at |
| audit_event | tenant_id, unit_id, principal_id, id, entity, entity_id, action, occurred_at |

A fixture usa IDs explicitamente sintéticos, não contém e-mail, senha,
dados reais de cartão, saúde, biometria ou menores.

## Limites e próximos gates

1. **Autenticação não implementada neste módulo.** Os parâmetros de contexto
   representam saída de um adaptador confiável de sessão. Em produção,
   verificar sessão/identidade e resolver principal por auth_subject
   confirmado pelo servidor; conferir escopos de empresa/unidade. O
   escritor SQL não deve ser acessível publicamente. O contexto de transação
   não autentica ninguém; RLS pressupõe o serviço confiável na atribuição
   do contexto e não protege contra conexão privilegiada entregue ao cliente.
2. Nenhum projeto Supabase foi ligado, nenhuma credencial foi usada. A
   versão real de Postgres e os controles Supabase Auth, JWT, sessões,
   schemas expostos, pool e credenciais necessitam validação com ambiente
   autorizado e revisão de migração. Não aplicar diretamente estas
   migrações a um banco real. O adaptador local recusa NODE_ENV produção.
3. Usuários administrativos e vínculos são preparados por fixtures. A
   matriz parcial de papéis não equivale ao sistema completo de permissões
   nem papéis de aluno/professor; futuros dados de saúde e biometria exigem
   classificação e segregação mais rigorosas. CNPJ valida apenas formato,
   não dígitos verificadores.
4. Pagamentos e aceite são **simulados**, não oficial confirmação de crédito
   ou assinatura jurídica. Motor recorrente, captura, estorno parcial,
   ledger, conciliação com recebedor, webhooks, outbox, integração de
   parceiro e catraca estão pendentes. Vigência pendente é apenas
   registro preliminar; interface não pode interpretá-la como acesso.
   Períodos datados suportados neste fluxo: diário, mensal, trimestral,
   semestral, anual; pacotes/personalizado exigem outro modelo.
5. Idempotência de comandos dispõe de expires_at (72h, proposta sandbox),
   mas limpeza e retenção do payload ainda não implementadas; respostas
   de produção exigem minimização e proteção. A unicidade de eventos nesta
   prova não comprova conciliação/idempotência junto a provedores.
6. Testes locais incluem rollback e reabertura persistente, não concorrência
   real em múltiplas conexões, carga, recuperação de desastre, restauração
   de backup, resiliência de rede ou auditoria criptograficamente imutável.
   A auditoria não contém dados clínicos e não cobre administração de
   identidades/roles, leitura, configuração e operações privilegiadas.
7. Implementação relacional separada do frontend/API; não equivale à
   plataforma comercial completa. Produção exige decisão/autorização
   específica, verificação real de gates e dados não sintéticos legítimos.

Fontes oficiais consultadas (29/12/2026):
- https://supabase.com/changelog.md
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- https://www.postgresql.org/docs/current/ddl-constraints.html

### Incremento 0004 — equipe e perfis de acesso
A migração 0004 acrescenta `team_profile` (por unidade; nome, ações e habilitação),
`team_principal` (diretório elegível tenant-scoped preparado somente por fixture)
e `team_invite` (registro local de convite); também adiciona `membership.profile_id`.
As migrações anteriores permanecem inalteradas. Há 19 tabelas de domínio, todas
RLS FORCE. O aplicativo chama operações de equipe em `withContext({tenantId,actorId})`
sem escopo unitário; o SQL restringe o proprietário ativo à empresa e as
consultas da API ainda devem filtrar tenant/unit conforme a rota.

Ações personalizáveis: `read`, `student.write`, `plan.write`,
`enrollment.write`, `invoice.read`, `invoice.write`, `audit.read`.
`read` é leitura geral operacional nesta versão (salvo perfil puro de auditoria);
escrita financeira requer leitura financeira. Permissões de vínculos somam-se;
para substituir papéis anteriores, desabilitar seus vínculos explicitamente.
Não se pode conceder owner, administração da plataforma,
`identity.link` ou `domain.simulate` por perfil personalizado.
A revogação desabilita o vínculo; a desabilitação do perfil elimina seus
direitos sem apagar registros. O proprietário não altera a si próprio,
outro proprietário ou pessoa fora de seu diretório. Nenhum usuário recebe
papel customizado com escopo global; vínculo e perfil compartilham a unidade.

Convite é mero registro sintético: referência de teste, perfil, unidade,
expiração (no máximo 7 dias), status pending/revoked/expired. Não usar endereço
real, transmitir e-mail, token ou simular autenticação. Aceite pela API está
indisponível: ainda faltam identidade verificada via Supabase Auth,
vinculação segura, prova de posse, processamento de expiração, idempotência
de convites, retenção e entrega, procedimento de desligamento/transferência
e revisão de sessões. Auditar eventos por unidade (perfil, convite, vínculo),
sem dados de contato na trilha.

Evidência local: `node --test backend/db/foundation.test.mjs` 13/13;
`node --test backend/db/team.test.mjs` 1/1 (vários cenários positivos e
negativos sintéticos). Nenhuma conexão com Supabase, dados/convites reais,
carga concorrente, operação em produção ou homologação.

### Incremento 0005 — central de integrações (inventário local)
Registra um item por provedor/unidade em `integration_registry`, com escopo
tenant/unit e acesso exclusivo do proprietário por `withContext`. Catálogo:
pagarme, stone, athlyon_api, athlyon_webhooks, wellhub, totalpass, access_iot,
controlid, topdata, henry, digicon. Registro contém somente três marcadores
de checklist (requisitos, plano de sandbox, escopo de dados revisados).
São declarações de revisão do administrador, não resultados técnicos nem
aprovação comercial. O status é calculado pelo banco: not_started,
local_checklist ou awaiting_homologation, jamais conectado/homologado.
Diagnóstico local cria um `integration_diagnostic` contendo snapshot do checklist
e resultado local_checklist_complete/incomplete, sem poder editar ou remover o
histórico. Não executa chamada externa, conexão com catraca, teste de rede,
autenticação, API externa ou envio de webhook. Não registra URL, credenciais,
tokens, IP, identificador de equipamento ou segredo. O controle de estado e
auditoria é local; nenhuma homologação real foi realizada.

Operações parametrizadas: INSERT no registry (tenant_id,id,unit_id,provider);
UPDATE apenas requirements_reviewed,sandbox_plan_reviewed,data_scope_reviewed;
INSERT no diagnóstico (tenant_id,id,unit_id,registry_id), com dados e resultado
obtidos do registro automaticamente no banco. SELECT nas duas tabelas para
proprietário. Nenhum papel operacional ou personalizado pode gerenciar a central.
Auditoria de INSERT/UPDATE no registro e INSERT no histórico (sem segredos).
Evidência: 15/15 testes em conjunto de fundação/equipe/integração, com
21 tabelas RLS FORCE e cinco migrações locais checksummed.

### Incremento 0006 — ciclo administrativo
Aluno: `access_blocked` independente do estado financeiro, somente proprietário
pode bloquear/desbloquear, ajustar referência ou arquivar (inativo + bloqueado,
terminal). Nome continua editável por `student.write`. Acesso nominal e
acesso efetivo são separados: `effective_access(tenant,unit,entitlement)`
exige aluno registrado e desbloqueado, contrato assinado, matrícula ativa,
fatura paga e período vigente. Após pagamento durante bloqueio, estado
financeiro pode avançar mas a autorização efetiva permanece negada. A função
invoker é para visão autorizada owner/finance; demais usuários falham fechado.

`manage_enrollment(tenant,unit,id,version,action)` é comando transacional owner
com freeze (ativo → trancado e direito suspenso), reactivate (trancado → ativo,
somente direito suspenso ainda válido, aluno registrado/desbloqueado e contrato
assinado/fatura paga) ou cancel (terminal, revogação de todos os direitos sem
apagar histórico). Período original imutável após confirmação, sem extensão ou
nova cobrança. Estorno tardio preserva matrícula trancada/cancelada; pagamento
não restaura direito terminal ou suspenso. Nenhuma integração de acesso físico,
assinatura real, cobrança real ou exclusão física. Auditoria captura entidade,
autor e ação técnica, não motivo em texto livre. Retenção/descarte legal e
regras comerciais de suspensão/fidelidade ficam pendentes.

### Incremento 0007 — política comercial configurável
Plano: preço e periodicidade (existentes), tipo contratual
(fixed_term/recurring/package/day_pass, **metadado, não motor recorrente**),
capacidade de matrículas reservadas por plano/unidade, limite de entradas com
período day/week/month, dias ISO (1–7) e horário local de início inclusivo e
fim exclusivo, sem janelas atravessando meia-noite. Configuração avançada
owner-only. Capacidade inclui draft/pending_contract/pending_payment/active/
frozen; canceladas/expiradas liberam vaga. Redução abaixo de reservas é
recusada. O banco usa trava transacional por tenant/plano e READ COMMITTED
para serialização; a validação funcional foi executada em PGlite (não é
evidência de concorrência PostgreSQL multi-sessão; exige teste antes de prod).
Cada matrícula registra snapshot dos termos e políticas; edição posterior do
plano não altera matrícula existente. Escopo de direito continua unidade
única, não compartilhado em rede. Lotação refere-se às reservas/matrículas,
não ocupação física em tempo real.

A verificação de horário usa timezone da unidade, padrão America/Sao_Paulo.
Prévia de limite de entradas aceita contagem hipotética e não constitui
autorização de entrada. Para limites configurados, effective_access nega
até existir fonte confiável de uso e reserva atômica de entrada. Não há
registro físico/contador de acessos, catraca, check-in real, contrato real,
renovação automática nem acesso multiunidade. Nenhum serviço externo acionado.

Testes: 17/17 no conjunto node --test backend/db/*.test.mjs incluindo
fundação, equipe, integrações, lifecycle e política comercial. Evidência local
de lotação, cancelamento, snapshots e prévia de janela/uso; sem teste remoto.

### Incremento 0008 — consumo de entradas exclusivamente sintético
Substitui o fail-closed absoluto da prévia 0007 por um contador confiável
**somente na simulação local**. Nenhum evento indica entrada física, nenhum
equipamento/comando/integração externa ou endpoint HTTP de ingestão.
A função interna record_synthetic_entry(tenant,unit,entitlement,event_ref,kind)
é executável apenas por contexto domain local opt-in do proprietário. Tipos
confirmed_entry, exit, decision, denied; só confirmed_entry consome o limite.
A data é do banco na transação, não do chamador. Registro imutável e
auditável; referência de evento única por tenant, replay idêntico devolve
registro anterior até com o limite atingido, referência conflitante rejeitada.
Trava transacional por tenant/matrícula + READ COMMITTED e verificação de
elegibilidade no INSERT, inclusive no registro direto do papel domain.
Rollback elimina evento e auditoria juntos; nenhuma garantia de concorrência
multi-instância/real PostgreSQL foi comprovada. Deve passar testes concorrentes
autorizados antes de eventual projeto de produção.

Período civil da unidade: dia local, semana iniciando segunda-feira, mês
iniciando dia 1; limites temporais [início, fim) convertidos pelo timezone
configurado. Contagem por evento de entrada confirmada, não por dias
distintos. Escopo tenant/unidade/matrícula. Entradas simuladas de outros
períodos não consomem o atual; saídas, decisões, negativas e replays não
consomem. effective_access é agora elegibilidade sintética do proprietário,
não direito real, considerando o contador; perfis sem leitura do contador
continuam fail-closed para entradas limitadas. Nenhuma alegação de controle
físico, integração homologada ou concessão de acesso real.

Validação local: suite synthetic-entry.test.mjs inclui os três períodos,
capacidade de duas entradas, rollback, replay ao atingir o teto, referência
conflitante, eventos não consumidores, isolamento e auditoria.
