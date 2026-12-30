# Onboarding comercial de candidato à academia — fixture local

**Estado:** validado via HTTP e PGlite. Não constitui cadastro de academia real, proposta comercial, aprovação definitiva, contratação, cobrança, licença ou criação de conta.

## Regras

O módulo fica separado das academias existentes no schema `athlyon_platform`. Somente sessão assinada AAL2 de administrador da plataforma, com vínculo ativo novamente verificado na transação, pode consultar e registrar candidatos. A sessão comum de proprietário/funcionário e AAL1 não são aceitas. Não há rota pública de cadastro, alteração de autenticação ou identidade.

Registro recebe somente:
- `candidateRef`: referência fictícia DEMO- com caracteres limitados;
- `academyName`: nome sintético começando por Academia Exemplo (sufixo fictício limitado);
- `declaredUnits`: unidades declaradas, 1–1.000;
- `declaredStudents`: total de alunos ativos declarado, 0–1.000.000;
- `maxStudentsPerUnit`: maior número de ativos declarado por uma unidade. Deve ser menor ou igual ao total, e o total não pode exceder unidades × máximo.

A condição **proposta pendente** é determinada por **máximo de ativos por unidade acima de 500**, não pelo total nem média da rede. Exemplo: 2 unidades, 1.000 alunos e máximo 500 → sem proposta especial calculada; 2 unidades, 800 alunos e máximo 501 → proposta pendente. Não há preço calculado ou proposta enviada. O máximo é declaração fictícia, não verificação de contagens do cliente real.

O CNPJ não é recebido, armazenado nem validado; a resposta mostra somente o marcador fixo `DEMO-CNPJ-NOT-COLLECTED`. Não recebe telefone, contato, e-mail, documentos ou texto livre de decisão. Registro é imutável; a mesma referência com dados iguais reutiliza o registro, com dados diferentes rejeita conflito. Não há edição/reabertura de candidato nesta fatia.

## Fluxo

`draft` → `pending_review` → `approved_fixture` ou `rejected_fixture`.

- A aprovação é apenas triagem simulada. Se máximo por unidade excede 500, o motivo de aprovação simulado é `scope_review_required`; proposta ainda fica pendente. Caso contrário, `criteria_reviewed`.
- Rejeição usa `declined_fixture` ou `incomplete_scope`.
- Versão obrigatória para transições, conflito em gravação desatualizada, histórico append-only com admin, instante, decisão e motivo categórico. O estado atual é derivado do último evento.
- Nada é provisionado: a resposta inclui `tenantCreated:false, identityCreated:false, licenseEnabled:false, billingCreated:false`. Não há ligação por FK a tenant, principal da academia ou financeiro; grants somente para tabelas da plataforma (role já separada).

## API local separada

A partir de `startPlatformLocalApi({service})`, com `createPlatformService({db,verifySession})` e fixtures assinadas de teste explícitas. Não há serviço ativo automaticamente.

| Método | Caminho | Corpo |
|---|---|---|
| GET | /platform/v1/candidates | — |
| POST | /platform/v1/candidates | candidateRef, academyName, declaredUnits, declaredStudents, maxStudentsPerUnit |
| GET | /platform/v1/candidates/:id | — |
| POST | /platform/v1/candidates/:id/submit | {} |
| POST | /platform/v1/candidates/:id/decision | decision, reasonCode |

Authorization Bearer de sessão de fixture AAL2 é obrigatória; POST transições exige `If-Match: "versão"`; respostas transition incluem ETag. Sem query, sem campo não permitido e sem sessão demo comum. Listagem limitada aos 100 cadastros mais recentes, sem paginação neste incremento. Referência idempotente no registro; transições controladas por versão.

## Arquivos e validação

- `backend/db/migrations/0040_platform_candidate_onboarding.sql`
- `backend/admin/candidate-onboarding.mjs`
- `backend/admin/candidate-onboarding.test.mjs`
- Ajustes mínimos em `backend/admin/platform.mjs` e `backend/admin/server.mjs`.

Teste reproduzível:
```sh
node --test backend/admin/candidate-onboarding.test.mjs backend/admin/platform.test.mjs
```

Resultado: **2/2 testes aprovados**, incluindo contrato administrativo existente, autenticação AAL2 e sessão revogada, proprietário e AAL1 recusados, validação sintética, limiar por unidade, reuso/conflito de referência, transições e versão, estado terminal, ausência de alteração nas contagens de tenant/empresa/unidade/principal/membership/organizações/faturas/licenças, ACL sem atualização do candidato/exclusão de histórico. Foi exercitada a entrada API HTTP local, não UI, gateway ou produção.

## Pendências

Formulário real, política de privacidade, verificação de representantes/empresa, revisão comercial, cálculo por unidade com dados verificados, proposta, aceite de contrato, provisionamento, faturamento, licenciamento e fluxo de e-mail exigem etapas próprias autorizadas. Não houve contato, documento real, cobrança, integração externa, deploy ou ativação.
