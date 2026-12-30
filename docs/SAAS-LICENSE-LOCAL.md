# Obrigação e projeção de licença comercial SaaS (0038)

**Fixture exclusivamente local**. Não é checkout, recebimento real, callback PSP, documento fiscal, assinatura jurídica, prova de pagamento ou ativação de acesso à plataforma. Não há integração Stripe, cartão, boleto, Pix, token, chaves, e-mail externo, movimentação de fundos nem alteração da administração SaaS global. Não se mistura com contratos dos alunos, invoice, payment ou finance_posting.

## Fluxo

1. Empresa/CNPJ fictício derivado de unidade selecionada e owner efetivo via saas_company_scope (0030); aceite explícito da versão comercial e hash.
2. Apuração manual da competência com unidade e alunos ativos fictícios. Obrigação somente quando sem unidades sob proposta, valor completo positivo e versão aceita congruente.
3. Criar obrigação SaaS fixture uma única vez por empresa/competência/apuração; snapshot imutável de política, versão, hash, CNPJ, competência, valor e período. Não há taxa extra nem preço livre. Agrupamento não substitui apuração fiscal.
4. Confirmação manual fictícia explícita com referência DEMO- e exato valor inteiro em centavos. É possível registrar estorno integral fictício após confirmação; ambos eventos imutáveis. Idempotência comum, referência única por empresa, mesmo evento exato retorna fato existente, referência conflitante ou valor divergente são 409. Não simular cobrança pendente real, tentativa automática ou ação PSP.
5. Projeção de licença por competência UTC: início inclusivo primeiro dia do mês; fim exclusivo primeiro dia seguinte. Antes de confirmar: awaiting_payment_fixture. Confirmado antes da competência: scheduled_fixture; na competência: active_fixture; após: expired_fixture. Estorno: revoked_fixture. Confirmação tardia não renova nem estende. Esta é uma projeção somente de leitura; não concede permissão, não libera usuário e não bloqueia operação real.

## API local

Sob /api/v1/tenants/:tenantId/units/:unitId:
- GET saaslicense-obligations lista, GET /:id detalhe.
- POST saaslicense-obligations {calculationId}. Retorna 201 (replay por apuração retorna mesma obrigação).
- POST saaslicense-obligations/:id/payment {eventRef,kind:'confirmed'|'refunded',amountMinor}. Exige Idempotency-Key e estado coerente.
- DTO obrigação inclui amountMinor/status/licenseState/validFrom/validUntil/asOf/competence/versão/hash/events, synthetic:true, commercialValidity:false, charged:false, grantsRealAccess:false.
- RLS company/tenant, owner fixture; unidade corrente de inserção e empresa correta, mesma empresa pode consultar entre unidades, nenhuma exposição a outra empresa/tenant. Triggers verificam apuração positiva e aceite/hash, valor de evento e ordem de transição. Unique composto e lock xact; escopo por identificadores internos; runtime não pode alterar/excluir. Audit append-only. Limites da concorrência real PostgreSQL não comprovados.

UI BFF /api/saas-license-demo, somente fixture local/private preview sob gate, no workspace Contrato comercial SaaS. A interface mostra apurações elegíveis, obrigações, projeção, eventos e confirmações explícitas; não coleta credenciais e não apresenta botões de checkout.

## Evidências e pendências

Migration smoke aprovado em PGlite. Teste backend/api/modules/saas-license.test.ts: três testes (projeção datas, HTTP real com operação, replay, valor, escopo, cotação pendente, estorno e ausência de fatura/ledger de aluno, grants imutáveis). Typecheck backend/frontend aprovados. Browser E2E atualizado para verificar fluxo fixture e histórico após reload; execução Chromium 141 aprovada: duas competências (500 e 501 ativos), obrigação só para apuração com total conhecido, confirmação manual com licença vigente sem acesso real, estorno com revogação, histórico após reload, quatro larguras sem overflow/erros JS. Landing → contratação fixture e landing independente também passaram (4 larguras, claro/escuro, links). Upgrade local 0037→0040 em banco persistente aprovado pelo coordenador.

Antes de qualquer licença real: publicação e aceite por representantes legitimados, termos jurídicos revisados, identidade fiscal e cobrança/tributação comercial, autenticação e provisionamento real segregado (admin autorizado), integração PSP homologada, callbacks autenticados, tratamento de atrasos, cobrança/disputa/cancelamento, vigência comercial/pró-rata, regras de continuidade e suspensão do serviço, auditoria e segurança de produção. Não definir suspensão automática de academia/serviços de emergência a partir desta projeção.
