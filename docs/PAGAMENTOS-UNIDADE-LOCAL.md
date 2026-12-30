# Central de recebimentos dos alunos — fixture local 0025

## Escopo e fronteiras
O responsável da academia escolhe contas comerciais por unidade, vinculadas ao CNPJ da empresa dona da unidade (ID derivado da tabela unit, nunca fornecido pelo cliente). Canais separados: online (escolha administrativa futura de recorrência) e presencial (terminais fictícios). É possível registrar mais de uma conta/provedor, selecionar padrão distinto por canal e preservar as demais. O cadastro não constitui abertura de conta em adquirente, homologação, disponibilidade de produto ou aprovação de credenciais. O catálogo identifica fornecedores para pesquisa: recursos, preços, TEF, Pix, terminal e recorrência dependem de produto e autorização.

Esta fatia é dos recebimentos de estudantes; não cria/renova assinatura SaaS Athlyon, não altera contrato/matrícula/direito de acesso, não liquida fatura, não posta ledger, não envia comando a dispositivo, não movimenta dinheiro. Não há cartão, PAN, CVV, token, segredo, NSU real, dispositivo, endpoint PSP, callback, comunicação externa ou identificação real de estudante. Apenas IDs internos e referências explícitas DEMO-. A estrutura de pagamento é evidência independente; ainda não prova recebimento bancário.

## Rotas locais
Sob /api/v1/tenants/:tenant/units/:unit (sessão fixture somente, owner autorizado por identity.link; proteção RLS em unidade/tenant). GET coleção ou ID retorna DTO synthetic:true; lista {items,page:{nextCursor:null},synthetic:true}, máximo 100 itens nesta fatia. POST requer Idempotency-Key da camada comum. Referências DEMO- em maiúsculas/números/hífen/underscore.

| Recurso / ação | Corpo JSON | Efeito |
|---|---|---|
| POST merchantpay-accounts | provider, channel, accountRef | conta de exemplo no CNPJ derivado |
| POST merchantpay-accounts/:id/readiness | status | not_started/local_checklist/awaiting_homologation, nunca homologado |
| POST merchantpay-accounts/:id/default | {} | único padrão no canal; não desvincula as outras contas |
| POST merchantpay-terminals | accountId, terminalRef | apenas conta in_person da unidade |
| POST merchantpay-terminals/:id/disable | {} | terminal desativado, histórico preservado |
| POST merchantpay-orders | terminalId, orderRef, amountMinor, method | pedido fictício pending, BRL centavos positivos (credit/debit/pix) |
| POST merchantpay-orders/:id/outcome | eventRef, outcome | evento sintético ambiguous/confirmed/declined |
| POST merchantpay-orders/:id/reconcile | receiptRef, amountMinor | conciliação exata de pedido confirmado, sem criar lançamento |
| POST merchantpay-quotes | accountId,quoteRef,method,basisPoints,fixedMinor,payoutDays,sampleAmountMinor | proposta manual hipotética, sem preço PSP |

A conta não aceita troca de CNPJ, provedor ou canal. Default tem índice único por canal/unidade, e escolha concorrente usa bloqueio transacional. Terminal não pode ser reativado nesta fatia. Pedido só surge de terminal habilitado; o histórico de pedidos permanece consultável se terminal desativado. Estado pending → ambiguous (pode receber novas evidências ambíguas) → confirmed ou declined; pending também pode ir diretamente a confirmed/declined. Confirmado e recusado são terminais, sem transição automática posterior. Um evento repetido com mesma referência e conteúdo retorna evidência existente; conteúdo diferente é conflito, referência única no tenant (evita outro pedido). Não repetir cobrança após ambiguidade: só registrar novo resultado sintético. Estorno/chargeback e conciliação de PSP real exigem fluxo dedicado, não estão implementados aqui.

Receipt exige confirmação e valor exato; replay idêntico retorna a mesma evidência; uma referência por tenant e um receipt por pedido. Não representa liquidação bancária, taxa, recebível real ou valor líquido de adquirência. FK compostas e RLS preservam escopo; guardas DB impedem mudança terminal pós confirmação e recibo sem correspondência. Histórico de eventos/receipts/quotes append-only, auditoria de inserções e mudanças de configuração.

## Simulação de custos
Proposta manual merchantpay-quotes usa pontos-base (100 bps = 1%), valor fixo em centavos, prazo informado de recebimento 0–365 dias e valor hipotético positivo. Estimativa:
- taxa em centavos = arredondar metade para cima (valor × bps / 10.000) + fixo;
- líquido estimado = valor - taxa (pode ser negativo; indica hipótese antieconômica, não dívida).
- source = manual_hypothetical. Comparar somente propostas de mesmo valor e método; não pressupor produto disponível, taxa oficial, D+ útil, parcelamento, mínimo, antecipação, impostos, estorno, chargeback, tarifas de conta/terminal. Nenhuma proposta real foi coletada.

## Homologação pendente
Mapear erros, timeout/resultado inconclusivo, reinício e consulta de estado oficial; vincular conta comercial legítima a empresa/unidade após contrato e autorização; validar credenciais e callbacks exclusivamente ambiente de homologação autorizado; validar disponibilidade por canal e política PSP, requisitos de dispositivo/TEF/PIX/recorrência, conciliação de valores brutos/líquidos/taxas/repasse, reversões e cartão tokenizado oficial. Integração posterior deve reutilizar ledger/invoice e idempotência existentes por contrato revisado, sem dupla contabilização. Provas sintéticas não equivalem homologação, certificação ou disponibilidade comercial.

## Evidências
Módulo backend/api/modules/merchant-payments.ts; migração backend/db/migrations/0025_merchant_payments_local.sql; testes node --test backend/api/modules/merchant-payments.test.ts. Testa RLS local, padrões separados, terminal inválido, isolamento tenant/unidade, replay, resultado terminal, valor de receipt e ausência de alteração de invoice/finance_obligation; HTTP local verifica sessão, escopo e whitelist. Não atesta competição concorrente em PostgreSQL real nem disponibilidade PSP.
