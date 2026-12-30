# Matrícula verificada por sessão assinada — serviço local

**Estado:** implementado e validado em PGlite e PostgreSQL 17.12 local. Serviço independente integrado ao roteador HTTP verificado; ainda sem UI; nenhuma autenticação real, assinatura legal, pagamento, cobrança externa ou ativação de acesso executada.

## Contrato do serviço

`backend/auth/verified-enrollment.mjs` exporta `createVerifiedEnrollmentService({adapter})`. O adapter confiável é o mesmo `createAuthAdapter` das APIs verificadas: valida o token criptograficamente, identifica principal pelo subject, revalida membership atual em tenant/unidade, instala somente roles de runtime do banco. Não aceita x-demo-session, actorId ou role no payload. O serviço não gera tokens e recusa NODE_ENV=production.

- `quote(authorization,{tenantId,unitId},{studentId,planId})`: identifica aluno sintético (Aluno Exemplo + referência DEMO), retorna plano/versão/preço e as duas versões/hashes de documentos a apresentar. Não cria matrícula.
- `create(authorization,scope,input,requestKey)`: AAL2 e owner atual. Exige campos já previstos em enrollmentflow-journey, os dois hashes apresentados e duas aceitações distintas. As referências DEMO de aceite da academia, aceite do sistema, duas rubricas e assinatura são todas distintas e não representam identidade nem assinatura real. Chave idempotente UUID ou DEMO.
- `get(authorization,scope,{enrollmentId,invoiceId})`: só leitura da jornada exata e escopo autorizado; reporta situação atual, não ativa direitos nem confirma pagamento.

O fluxo completo continua **owner-only**: a matrícula, o registro de aceitação da academia/sistema e a geração de invoice exigem conjuntamente `enrollment.write`, `identity.link`, `invoice.write` e `invoice.read`; recepção não recebe permissões extras. A separação futura entre recepção que prepara, aluno que aceita e financeiro/owner que conclui depende de política e identidade apropriadas, não é simulada no serviço atual.

## Reuso e garantias

O serviço invoca a mesma lógica `enrollmentFlowRoute` já usada pela jornada local, `currentContractTerms`, `currentSystemTerms`, `get` e `idempotent`. Não duplica assinatura, cálculo, status, snapshot ou inserções. Uma transação com ACL/RLS normal faz todas as alterações; o plan/version, as versões dos termos, os hashes apresentados e as referências explícitas são checados. A lógica existente cria snapshots de academia/sistema vinculados ao contrato, fatura inicial aberta e entitlement sem cobertura elegível. O resultado requerido na criação é pending_payment, open, sem effectiveAllowed. Nenhum evento de pagamento está acessível no serviço.

A trava transacional por (operação, tenant, unidade, principal, chave) precede a leitura do recibo; assim os pedidos concorrentes idênticos não duplicam nem perdem o replay. O serviço revalida permissões após aguardar a trava. Repetição com o mesmo conteúdo e autorização ainda válida devolve o mesmo recibo, inclusive após publicar outra versão do contrato; mesmo key com conteúdo diferente retorna conflito. A resposta é normalizada em JSON para evitar diferença de tipos de timestamps entre primeira chamada e replay.

## Evidências

`node --test backend/auth/verified-enrollment.test.mjs`: PASS. Rejeita ausência de bearer, AAL1 em criação, recepção/financeiro/outro owner, escopo cross-tenant e cross-unit, hash/versão inválidos, falta de aceite, referência não sintética, publicação de termo após apresentar a proposta, duplicidade com chave nova, chave repetida com payload alterado, invoice divergente e revogação do papel/sessão. Em sucesso preserva preço R$99,00, matrícula pending_payment, invoice open, dois recibos, sem acesso. Replay após publicação posterior mantém documento anteriormente confirmado.

Teste adicional nativo PostgreSQL 17.12 real em cluster privado descartável, manifesto então com 45 migrações, recém-aplicado 45/45 e reaplicação 0 pendentes. A identidade normal de runtime tinha exclusivamente SET-only athlyon_app e athlyon_auth_lookup. Duas chamadas concorrentes com token assinado e mesma chave retornaram exatamente o mesmo recibo. Consulta de auditoria independente: 1 enrollment, 1 contract, 1 invoice, 1 academy acceptance, 1 system acceptance, 0 payment; fatura aberta e effectiveAllowed falso. Servidor encerrado após o teste. Nenhum serviço remoto.

## Entrada HTTP assinada

Integrado em `backend/auth/verified-operations.mjs` no recurso separado `/api/v1/tenants/{tenantId}/units/{unitId}/verified-enrollments`, mantendo rotas anteriores:
- GET com exatamente studentId e planId: proposta.
- POST sem query: corpo completo e Idempotency-Key, autenticação/autorização antes de processar o corpo.
- GET /{enrollmentId}?invoiceId={invoiceId}: consulta exata.
- Outras combinações de método, query, ação ou parâmetro não são aceitas; x-demo-session não é aceito; respostas no-store.

Teste HTTP PGlite adicional validou método e query exatos (inclusive duplicados), token ausente, x-demo-session, recepção negada, hash inválido, criação, replay exato, conflito e leitura; no-store. Os dois testes `verified-enrollment.test.mjs` PASS. Repetição do teste nativo real também pela entrada HTTP assinada: duas requisições simultâneas, ambas 201, mesmo recibo, consulta 200, no-store e mesmas contagens independentes acima (45/45 migrações). Nenhum servidor permaneceu ativo. Não houve publicação ou provider real.
