# Privacidade e LGPD — atendimento local

**Estado: workflow técnico local validado, não conformidade jurídica nem operação de produção.** Nenhuma coleta de pessoas reais, documento, CPF, contato, biometria, saúde, motivo pessoal, identidade/autorização externa, dado de pagamento, senha ou arquivo. Nenhuma comunicação com titular, ANPD ou parceiro. Não é canal público de exercício de direitos.

## Referências oficiais (consulta 29/12/2026)

- [Lei 13.709/2018 — LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm): arts. 6º (princípios), 16 (hipóteses de conservação após o término), 18 (direitos), 19 (forma e prazo de confirmação/acesso), 37 (registros), 46 (segurança).
- [ANPD — direitos do titular](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados/direito-dos-titulares): confirmação/acesso simplificado imediatos; declaração completa com informações pertinentes em até 15 dias. Não estender este prazo indiscriminadamente aos demais direitos.
- [ANPD — fluxo da petição](https://www.gov.br/anpd/pt-br/fluxo-da-peticao-do-titular): requerimento expresso ao controlador pelo titular ou representante legalmente constituído; preservação de protocolo; encaminhamento à ANPD quando cabível.

São pontos de partida; regras específicas, regulamentação vigente, bases legais, identidade, representação, menores, eventual impossibilidade de atender integralmente, comunicação a operadores, prazos de resposta, retenção e documentos exigem validação jurídica e do controlador específico. Não são parecer jurídico.

## Fluxo e controles

- Protocolo por unidade (UUID) e referência **DEMO-** exclusivamente fictícia, cinco direitos: acesso, correção, portabilidade/cópia, bloqueio do tratamento e eliminação. Metas operacionais configuráveis 0–90 dias por solicitação; acesso 0 por padrão; demais 10 internos, não equivalem a prazo legal.
- Identidade e representação verificadas **somente como anotação de simulação**. Representante sem verificação exige resultado negativo e não pode prosseguir para análise/execução.
- Análise explícita com decisão integral/parcial/negativa, retenção categorizada, razão controlada. Bloqueio/eliminação exige análise de retenção; retenção legal impede aprovação integral; pendência jurídica impede deferimento/execução.
- Execução requer etapa aprovada e ação explícita. É somente anotação simulada; não muda/altera, bloqueia, exporta ou apaga dados reais nem registros de aluno, financeiro, biometria ou treino. Não equivale ao bloqueio de acesso físico do aluno.
- Encerramento posterior à execução simulada ou resposta negativa/identidade não confirmada registra conclusão interna, sem alegar resposta à pessoa ou entrega de dados.
- Migration 0022, RLS por tenant/unidade, permissões owner atuais, transições validadas no DB e API, histórico append-only por papel escritor restrito e auditoria geral. Protocolo preservado, sem exclusão ou edição retroativa. Expiração não dispara nenhuma operação.
- API idempotente: GET /privacy-policy, GET/POST /privacy-requests, GET /privacy-requests/:id, POST /privacy-requests/:id/verify|review|execute|close sob prefixo /api/v1/tenants/:tenantId/units/:unitId/. BFF /api/privacy-demo exclusivamente localhost. UI gestor "Privacidade e LGPD" com lista, metas, formulário, histórico e aviso de limites.

## Evidências

`node --test backend/api/privacy.test.ts`: 2 testes aprovados. Cobrem referências não sintéticas recusadas; cinco direitos cadastráveis; representação e identidade, negação de execução sem análise, retenção legal, execução simulada e fechamento, histórico e trilha de cinco transições, preservação de cadastro aluno, unidade/tenant/cargo; HTTP idempotência e conflito de chave. TypeScript frontend aprovado. Não testamos LGPD real nem provedores.

## Pendências antes de produção

Aprovação jurídica do fluxo, aviso de privacidade, definição de controlador/operador e encarregado, verificação de identidade/representação minimizada com canal seguro, tratamento de menores e dependentes, catálogo de finalidades/bases e inventário de dados, prazo vigente e SLA, decisões motivadas com evidências sob acesso restrito, resposta segura ao titular, cópia/portabilidade autorizada por titular e segregação de terceiros (portabilidade local 0018 não é DSAR de aluno), correção e bloqueio efetivos, exclusão/anônimização legalmente autorizada com retenção e propagação a operadores, política de descarte também do protocolo, backups, registro de tratamento, incidente, supervisão de autorização, identificação segura do solicitante e testes operacionais reais. Sem exclusões automáticas. Nenhuma alegação de conformidade ou certificação.

Teste de UI aprovado com Chromium local: protocolo fictício de eliminação por representante → verificação → deferimento parcial com retenção → execução simulada explícita → encerramento e histórico, 4 viewports (320,390,768,1440), sem overflow ou erros JS. Capturas e logs em `evidence/privacy/VALIDATION.md`.
