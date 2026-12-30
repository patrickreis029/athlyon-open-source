# CRM persistente — Fundamento local Athlyon

**29/12/2026 | sandbox de dados sintéticos.** Módulo de leads, oportunidades, tarefas planejadas, histórico e métricas. Não há envio de mensagem, campanha, conector, autenticação real, integração oficial, pagamento ou criação automática de aluno. Nomes devem seguir prefixo de demonstração; não incluir CPF, telefone, e-mail nem mensagem livre.

## Dados e regras

- `0012_crm.sql`: crm_lead, crm_opportunity, crm_task, crm_activity. Registros por tenant + unidade, chaves compostas para relações internas, isolamento via RLS e `can_unit(...,'identity.link')` (owner fixture). Atividade append-only gerada pelo próprio banco, audit_write registra ator/ID/operação. Sem DELETE para runtime.
- Lead tem origem recepção, indicação, site, redes sociais ou outra. Uma pessoa/leads pode ter mais de uma oportunidade. Conversão vincula a um cadastro de aluno existente na mesma unidade e situação registered; não cria pessoa, aluno, matrícula, contrato, fatura, direito de entrada nem venda. Vínculo do lead imutável; oportunidades subsequentes não podem vincular outro cadastro. A oportunidade encerrada é terminal.
- Etapas: novo → contato registrado → qualificado → proposta; perda a partir de fase aberta; oportunidade qualificada/proposta pode converter vinculando aluno existente; proposta pode voltar a qualificado. A etapa won não pode ser atribuída sem vinculação.
- Tarefa tem tipo predefinido (contato inicial, retorno, visita, negociação, retenção), data UTC e status planejada/concluída. Registrar conclusão é atividade interna, não confirmação de envio/entrega/resposta/presença/recebimento. Tarefa não é disparada nem agendada por serviço externo.
- Métricas consultam fatos persistidos no escopo: leads, oportunidades abertas/ganhas/perdidas, tarefas planejadas/vencidas/concluídas, contagem SQL por etapa e origem; conversão = ganhas / (ganhas + perdidas) na unidade e em todos os registros históricos, null se denominador zero. Esse indicador não é taxa de pagamento, aquisição líquida ou receita. Recortes por período, carteira, coorte e vendas são próximos requisitos.
- Listas de sandbox retornam até 100 itens mais recentes com indicador truncated; métricas consideram todos. Paginação completa, atribuição de responsável, alçadas de comercial/recepção, perfis próprios, consentimento, cadência e integrações oficiais de comunicação são pendências antes de uso real.

## Rotas previstas na API de demonstração local

Prefixo `/api/v1/tenants/:tenantId/units/:unitId`, owner fixture. Idempotency-Key em todas as escritas, tratado no roteador local e transação. Nenhuma API externa. Retorno GET coleção `{items,page:{nextCursor:null,truncated}}`, métricas objeto agregado.

|Rota|Método|Payload/comportamento|
|---|---|---|
|crm-leads|GET/POST|criar `{name,origin}`|
|crm-opportunities|GET/POST|criar `{leadId,title}`|
|crm-opportunities/:id/stage|POST|`{stage}` transição|
|crm-opportunities/:id/convert|POST|`{studentId}` existente, escopo validado|
|crm-tasks|GET/POST|criar `{opportunityId,title,dueAt}`, data UTC|
|crm-tasks/:id/complete|POST|`{}`|
|crm-activities|GET|eventos imutáveis|
|crm-metrics|GET|totais reais da unidade, contagens por etapa/origem, definição e denominador|

BFF exclusivo `/api/crm-demo` local, recusa NODE_ENV production, guarda de localhost, actions allowlist. Exportação manual local CSV autorizada pelo contexto owner: até 100 oportunidades recentes, lead/origem/etapa e indicador cadastro vinculado, sem ID de aluno/ator; texto protegido contra fórmulas CSV. Interface CrmWorkspace apresenta funil, leads, atividades e histórico, estado de falha sem fallback fictício e métricas originadas do backend. Geração de tarefas apenas local. Se visual comercial estiver habilitado como readOnly, não confundir com RBAC real: BFF usa fixture owner até auth efetivo.

## Evidências

Teste direto: `node --test backend/api/modules/crm.test.ts` executado, 2/2 PASS, valida vínculo, múltiplas oportunidades, transições inválidas, tarefa, conversão, 50% conversão de duas encerradas, histórico/auditoria, isolamento de unidade/tenant, recusa recepção e tentativa de fabricar/deletar atividade e persistência após fechamento/reabertura explícita de dataDir temporário. Typecheck frontend PASS. Teste HTTP integrado `node --test backend/api/modules/crm-http.test.ts` 1/1 PASS: idempotência/replay, conflito de chave, conversão única, escopo unidade e recusa de recepção. Logs evidence/crm-domain-tests.log e evidence/crm-http-tests.log. Teste inicial de trigger em INSERT lead falhou porque uma expressão referenciava campo stage de outro tipo; corrigido com branches específicas e novo teste aprovado.

Testes complementares: `node --test backend/api/modules/crm-http.test.ts` (idempotência HTTP e escopo) e `ATHLYON_CHROMIUM_PACKAGE=/caminho/chromium/build/index.js node frontend/crm-browser-test.cjs` (servidores 8790 e 3100/3101 locais), após integração do roteador e navegação. Não declarar testes executados se resultado não registrado.

**Segurança:** nenhum serviço externo, dado pessoal, e-mail, WhatsApp/SMS ou conta real. Migração aplicada somente a bancos sintéticos locais de teste.

**E2E local 29/12/2026:** Chromium 158.0.8127.0, frontend 3101 → BFF → API 8790 → PGlite, PASS criação lead/origem, oportunidade e avanço de etapa, tarefa planejada/concluída, vinculação controlada a aluno existente, métricas por etapa/origem, CSV escopado sem ID aluno, histórico e isolamento Jardins/Centro; 16 vistas (4 larguras × 4 abas), zero erro JS/overflow. Primeiro teste interrompeu-se por seletor de Origem durante reload; rótulo aria-label explícito adicionado e teste integral rerodado com sucesso. Evidência `evidence/crm-browser-tests.log`, `evidence/screens-react/desktop-crm-local.png`, `mobile-crm-historico.png`; API agregada 3/3 PASS em `evidence/crm-all-api-tests.log`. Sem ação externa.
