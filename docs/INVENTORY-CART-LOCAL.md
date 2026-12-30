# Athlyon — carrinho PDV (incremento local 0034)

**Escopo:** carrinho de 1–20 produtos diferentes da mesma unidade, baixa de estoque em uma transação, valor em centavos, histórico imutável e devolução integral da quantidade de linhas selecionadas. Uma linha pode representar várias unidades do mesmo produto; a devolução integral da linha não é devolução parcial de sua quantidade. Nenhuma venda é pagamento recebido, nota fiscal, receita liquidada, comissão ou lançamento bancário. Dados explicitamente fictícios.

## Integridade
- `inventory_cart` vincula empresa (ID derivado do CNPJ/unidade), unidade, ator, referência DEMO e número de linhas. `inventory_cart_line` associa cada produto a uma única baixa de estoque existente. FK compostas por tenant/unidade, RLS, grupo de permissões owner e auditoria. A tabela de cabeçalho/linhas não permite atualização ou exclusão. Constraint trigger diferido exige todas as linhas na mesma transação. 
- A API ordena locks de estoque pelos IDs dos produtos usando as mesmas chaves de bloqueio do journal existente. Cada baixa de item é verificada pelo trigger da migração 0013; falta de qualquer produto/saldo rejeita todo o carrinho. Preço/custo final vêm do movimento imutável gerado pelo backend, nunca do navegador.
- Devolver linha cria uma compensação `cancel_sale` com referência ao movimento original, quantidade/preço/custo copiados pelo trigger 0013; não altera a venda original nem registra estorno bancário. Retorno de uma ou várias linhas inteiras em transação; não é permitido retornar a mesma linha duas vezes. A rota antiga de cancelamento unitário também aparece como devolução no histórico de carrinho porque o estado é derivado da compensação verdadeira.
- Idempotência do router comum para todos os POST. Repetir o mesmo comando com a mesma chave recupera o recibo inicial; GET consulta estado atual após devoluções. Chave igual com conteúdo diferente causa conflito. Identificação da unidade/categoria é feita no servidor.
- O relatório legado de vendas conta movimentos por item (e não número de carrinhos); valores líquidos descontam retornos existentes. O novo histórico agrupa linhas por carrinho com total bruto, devolvido e líquido registrado. 

## API local
Prefixo `/api/v1/tenants/:tenant/units/:unit` (sessão local fixture owner, não autenticação de produção). 
- GET `/inventorycart-carts[?cursor=UUID]`: lista paginada, até 100, `{synthetic:true,items,page:{nextCursor}}`. IDs ordenados lexicograficamente.
- GET `/inventorycart-carts/:id`: `{id,cartRef,unitId,companyId,reason,actorId,createdAt,items,grossMinor,returnedMinor,netMinor,status,paymentStatus:null,synthetic:true}`. Itens incluem SKU/nome, movimento, quantidade, centavos, indicador de devolução e referência/ator/motivo/hora da compensação.
- POST `/inventorycart-carts`: `{cartRef:"DEMO-CART-REF",reason:"DEMO-VENDA",items:[{productId,quantity}, ...]}`; 201. Idempotency-Key. Sem preço fornecido pelo cliente. Até 20 produtos distintos, quantidades inteiras 1–100.000.
- POST `/inventorycart-carts/:id/return`: `{movementIds:[...],reason:"DEMO-DEVOLUCAO"}`; 200. Idempotency-Key. Seleção deve conter movimentos originais pertencentes ao carrinho ainda não compensados.

Frontend: Estoque e PDV → Carrinho PDV, BFF local `/api/inventory-cart-demo`, integrado ao estoque já existente. Preço/estoque mostram consulta local; confirmação revalida saldo em transação. Comando não encaminhado a nenhum PSP.

## Testes
```sh
node --test backend/api/modules/inventory-cart.test.ts backend/api/inventory.test.ts
npm run typecheck:backend
npm --prefix frontend run typecheck
# Em ambiente local isolado, com API e Next dev:
ATHLYON_FRONTEND_URL=http://127.0.0.1:3100 node frontend/inventory-cart-browser-test.cjs
```
HTTP/domínio: 4/4 aprovados (inclui os três do estoque existente): múltiplos itens, insuficiência sem débito parcial, confirmação/replay, conflito de chave, concorrência local de duas requisições pela última quantidade disponível, retorno seletivo integral, repetição recusada, retorno legado refletido, isolamento de unidade/papel, faturas inalteradas e saldo restaurado. Typecheck backend e frontend aprovado. PGlite é banco local single instance; não garante concorrência distribuída em produção. Browser efetivamente aprovado em Chromium 158.0.8127.0: dois produtos e total R$22,90, seleção duplicada bloqueada, registro local sem pagamento, devolução integral seletiva e total, saldo exato restaurado, histórico recuperado após reload, 4 larguras (320/390/768/1440) sem JS error/overflow. Log evidence/inventory-cart-browser.log e capturas evidence/screens-react/{desktop-pdv-carrinho,mobile-pdv-carrinho,desktop-pdv-devolucao}.png. Primeira execução diagnosticou uma asserção Playwright sobre option disabled; a segunda verificou a propriedade DOM disabled corretamente e passou.

## Gaps para operação real
Devolução por quantidade parcial de uma linha, fornecedor/compras/lote/validade/código de barras, inventário e custos históricos avançados, registro fiscal, PSP e liquidação, reconciliação de caixa, alçadas profissionais, autorização real e concorrência PostgreSQL multi-instância continuam pendentes. O incremento não movimenta dinheiro, dados reais ou equipamentos; não autoriza integração externa.

**Revisão visual final:** métricas e aviso redundante removidos somente do carrinho, mantidos nas telas Produtos/Vendas/Histórico; nota de demonstração e limites do carrinho preservada. Busca por nome/SKU e remoção com rótulo acessível. Typecheck aprovado e Chromium repetido com a asserção de presença das métricas na tela Produtos e ausência no Carrinho; PASS. Capturas atualizadas.
