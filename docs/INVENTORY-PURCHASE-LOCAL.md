# Fornecedores e compras recebidas — local 0035
Fatia sintética e isolada por tenant/unidade. Cadastro de fornecedor imutável, referência DEMO única por unidade. Compra recebida representa uma única linha de produto existente, quantidade e custo unitário de aquisição em centavos, fornecedor e referência únicos por unidade, CNPJ/empresa derivado da unidade. Não há pedido em aberto, nota fiscal, conta a pagar, pagamento, conciliação, provisão financeira, DRE ou alteração de custo de catálogo. O custo de aquisição informa o fato de compra; relatório existente utiliza custo de catálogo. Não rotular essa relação como média ponderada ou custo contábil.

## Dados e segurança
- inventory_supplier e inventory_purchase_receipt RLS FORCE, escopo identity.link (gestor local), FK composta tenant/unidade, audit_write e privilégios select/insert somente.
- Compra grava entrada no mesmo journal inventory_movement, com identificação purchase:UUID exclusiva da compra. Trigger valida empresa, produto, quantidade, movimento, referência/motivo e ator. Constraint deferred exige que entrada reservada tenha recibo na mesma transação. Movimento e recibo atômicos; referência duplicada aborta transação inteira, mesmo com nova chave. Idempotência HTTP existente replay do mesmo comando sem duplicar entrada. Não modifica o mecanismo de movimentação avulsa ou carrinho.
- Custo catalogado do produto permanece snapshot do journal. Custo de compra explícito no receipt e total derivado quantidade × custo. Sem mutação financeira ou venda. Recebimento local não comprova entrega real.
- Histórico sem edição/exclusão ou reversão automática. Retorno a fornecedor e correção de lançamento exigem fatia própria, com snapshot, estoque e revisão fiscal; não oferecemos exclusão que rompa o journal.
- Não há CNPJ/contato pessoal de fornecedor nesta etapa; cadastro com Fornecedor Exemplo ... e referência DEMO-. Só fixtures.

## API e UI
Rotas local-only /api/v1/tenants/:tenantId/units/:unitId:
- GET /inventorypurchase-suppliers, /:id; POST {supplierRef,name}.
- GET /inventorypurchase-receipts, /:id; POST {supplierId,productId,receiptRef,quantity,acquisitionUnitMinor}.
- Coleções 100 itens recentes, cursor por id referenciado com ordem created_at e id descendente; sem consulta fora do escopo. Idempotency-Key nas escritas.
- BFF /api/inventory-purchase-demo, gate preview/loopback, campos estritos DEMO, no-store, operação sem dinheiro. UI Estoque e PDV → Fornecedores e compras, cadastro e busca local, seleção e entrada de produto, custo total informativo, histórico e paginação. Métricas/filtragem restringem-se a itens carregados, produto lista até 500.
- PGlite local: não comprova concorrência real PostgreSQL, homologação fiscal, nem autorização de produção.

## Testes
`node --test backend/api/modules/inventory-purchase.test.ts`: 2/2 PASS; HTTP cria fornecedor e receipt, replay, conflito de conteúdo, ref duplicada, rollback, cross-unit/tenant, recepção negada, saldo e snapshot, sem vendas; DB rejeita prefixo reservado órfão, imutabilidade do fornecedor, receipt real sintético sem alterações em finance_posting/finance_obligation/invoice e trilha de 3 eventos.
`frontend/inventory-purchase-browser-test.cjs`: PASS em Chromium local, criação de produto/fornecedor, buscas, compra qty4, conflito de referência sem aumentar saldo, replay BFF qty2 alcança saldo6 uma única vez, custo de catálogo preservado, sem venda, outra unidade isolada, reload e quatro larguras 320/390/768/1440, zero overflow do documento ou erros JS. Capturas locais desktop-fornecedores-compras.png e mobile-fornecedores-compras.png.

**Evidência navegador:** PASS Chromium/Next + API localhost: criação de produto e fornecedor pela interface, buscas, entrada 4 unidades, tentativa com mesma referência recusada e saldo inalterado, replay idempotente de outra entrada (2 un., total 6), custo do catálogo preservado, histórico persistido após reload, unidade Jardins isolada, 320/390/768/1440, zero JS/overflow. Capturas `evidence/screens-react/desktop-fornecedores-compras.png` e `mobile-fornecedores-compras.png`. Nenhum pagamento ou serviço externo.
