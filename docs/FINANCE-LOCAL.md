# Financeiro persistente local — 0010

**Estado:** implementado e testado no ambiente PGlite local, sem operações financeiras reais. Não é contabilidade formal, DRE fiscal, gateway, motor de cartão ou conciliação bancária automática.

## Modelo e evidência

- A fatura e o pagamento de matrícula continuam nos agregados existentes `invoice` e `payment`. A tabela `finance_posting` é livro imutável de **movimentos de caixa sintéticos**, não um segundo livro de pagamentos. Aprovação da fatura não gera lançamento de caixa.
- `finance_obligation` registra contas manuais a pagar/receber, com competência, vencimento, valor em centavos, categoria, baixas parciais. Estado e saldo são derivados dos lançamentos. Cancelamento somente quando valor líquido baixado é zero; não apaga histórico.
- `finance_account` identifica caixa/banco fictício, sem números de conta ou credenciais. Movimento acumulado é soma líquida do livro; contagem inicial de uma gaveta é dado da sessão, não lançamento nem saldo bancário.
- `finance_cash_session` tem contagem inicial, fechamento contado, valor esperado e diferença; caixa exige sessão aberta, banco não aceita sessão de caixa. Fechamento terminal preserva histórico; reversão de baixa original é lançamento oposto de mesmo valor, na conta original, com nova sessão aberta se caixa.
- Liquidação da fatura é comando explícito local ligado à confirmação preexistente do pagamento, única por fatura, requer conta banco fictícia. Valor bruto vem da fatura e tarifa explicitamente informada gera crédito líquido. Devolução de caixa só se houver pagamento/fatura estornados e liquidação original previamente registrada, debita bruto na conta original; nenhuma devolução real ou promessa de tarifa devolvida. Se o estorno antecedeu liquidação, não inventamos crédito/devolução.
- `finance_reconciliation` preserva comprovante fictício por referência DEMO-, valor e direção exatos da postagem bancária. Reutilizar referência ou conciliar duas vezes é bloqueado; não importa extratos, não busca PSP e não confirma repasse real. Divergência é rejeitada, não alterada silenciosamente.
- `finance_recurrence` registra agenda mensal de contas manuais (não assinatura ou autorização de débito). Geração explícita por mês, intervalo inicial/final e dia 1–31, último dia do mês quando necessário, dedupe por ciclo. Revogação impede novas ocorrências e preserva as existentes.
- Relatório por período civil da unidade separa caixa (entradas, saídas, net, tarifas), competência das obrigações manuais ativas e faturas não canceladas/estornadas por vencimento. Competência manual não representa DRE integral. Não soma fatura nominal e liquidação como receita dupla.

## Endpoints locais e autorização

Base `/api/v1/tenants/:tenantId/units/:unitId`; todos exigem owner fixture, contexto transacional RLS tenant/unidade e Idempotency-Key nas escritas. GET lista retorna `{items,page:{nextCursor:null}}` (limite local de 100); GET detalhe de entidade disponível. Não existe DELETE.

- GET/POST `finance-accounts` (name, kind cash/bank).
- GET/POST `finance-obligations` (direction payable/receivable, label, category, amountMinor, competenceOn, dueOn); POST `/:id/settle` (accountId, cashSessionId opcional, amountMinor); POST `/:id/cancel` (`{}`).
- GET/POST `finance-cash-sessions` (accountId, openingCountMinor); POST `/:id/close` (closingCountMinor).
- GET `finance-postings`; POST `/:id/reverse` (cashSessionId opcional, somente baixa manual original).
- POST `finance-invoice-settlements` (invoiceId, accountId, feeMinor); POST `/:invoiceId/refund` (`{}`), somente estorno integral previamente confirmado sintético.
- GET/POST `finance-reconciliation` (postingId, statementRef DEMO-, amountMinor, direction, statementOn).
- GET/POST `finance-recurrences` (direction, label, category, amountMinor, monthlyDay, startsOn, endsOn); POST `/:id/generate` (month YYYY-MM); POST `/:id/revoke` (`{}`).
- GET `finance-reports?start=YYYY-MM-DD&end=YYYY-MM-DD`.

Frontend `FinanceWorkspace`, BFF `/api/finance-demo` restrito a loopback, local dev, origem e ações allowlist, identidade fictícia owner definida no servidor. Montantes validados em centavos, sem dados bancários, cartão ou documento real.

## Evidências e limites

`node --test backend/api/finance.test.ts`: RLS/grants imutáveis e fluxo HTTP real local aprovados (2 testes). O caso HTTP comprova baixa parcial, dedupe, recusa de sobrepagamento, fechamento com diferença, reversão, cancelamento, fevereiro não bissexto com dia 31, revogação recorrência, conciliação exata, fatura confirmada sem crédito no banco, liquidação e devolução sintéticas e relatório segregado. TypeScript frontend `npx --no-install tsc --noEmit` aprovado. Dados inteiramente sintéticos.

Não comprovado: concorrência real multi-conexão PostgreSQL, atomicidade distribuída, partidas dobradas, livro geral, impostos, DRE contábil, receita de serviço reconhecida por vigência, chargeback/disputa/outros fees, parcelamento e repasse de múltiplos PSP, pagamentos reais, integração fiscal, emissão de documento, importação de extratos, captura real de gaveta, operação offline, scheduler, ERP externo ou produção. Necessitam fases adicionais com testes/decisões específicas e homologação. Nenhuma operação de dinheiro real ou uso de credencial.

### Teste de interface integrado
Chromium 158 em Next dev + HTTP loopback + PGlite: criação da conta fictícia, obrigação de R$ 100, baixa parcial de R$ 40, saldo R$ 60, troca de unidade sem registro indevido, quatro larguras sem overflow e sem erros JS. Script `frontend/finance-browser-test.cjs`; log `evidence/fase7/financeiro-browser.txt`; capturas desktop e mobile em `evidence/screens-react`. A baixa é exclusivamente sintética e não movimenta dinheiro.


## Incremento validado localmente — competência manual por categoria
O mesmo GET finance-reports retorna manualCategoryBreakdown: categoria exata da obrigação, quantidade de contas não canceladas, valores nominais a receber/a pagar e diferença. Inclui contas baixadas, parciais e abertas pelo período de competência civil; exclui canceladas e todas as faturas de matrícula/repasse. Soma dos grupos deve coincidir com o relatório nominal existente. Limite local de 500 categorias, sem atribuir uma categoria inexistente. Nenhuma migração, escrita financeira ou alteração de cobrança. Não equivale a centro de custo gerencial estruturado, DRE contábil ou fluxo de caixa. O teste HTTP existente foi ampliado para verificar filtro de período, unidade, autorização e cancelamento. Após restauração do checkout, 3/3 testes passaram (RLS e livro caixa imutável, HTTP financeiro incluindo grupos, teste de transformação de resultado com Tx controlado); typecheck backend/frontend aprovados. Teste Chromium 158 também aprovado: entrada de conta e obrigação fictícia de R$100; baixa parcial R$40, saldo R$60; relatório mantém categoria DEMO com valor nominal R$100 e explicita que não é caixa, isolamento da outra unidade, quatro larguras desktop/mobile sem overflow e sem erros de JavaScript. Nenhum pagamento ou lançamento real.
