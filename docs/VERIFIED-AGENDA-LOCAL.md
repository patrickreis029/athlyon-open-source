# Agenda com sessão assinada — serviço e HTTP locais

**Estado:** implementação local validada em PGlite e PostgreSQL 17.12, sem mudanças de UI, dados reais, integração de parceiros, catracas ou produção.

## Inventário da superfície autenticada anterior

- `verified-operations.mjs`: leitura dos recursos base (students, plans, enrollments, contracts, invoices, entitlements), cadastro/correção de aluno com escopo e identidade viva; network-summary de owner abrangendo tenant inteiro em leitura; serviço verified-enrollments com proposta, aceites sintéticos e fatura aberta.
- Os módulos da tabela `module-router.ts` no router assinado são genericamente owner-only (incluem agenda, CRM, financeiro, estoque, treinos, operação, billing, portabilidade, benefícios, IoT, privacidade, incidentes, governança, integrações comerciais, ficha de aluno, contratos, termos, SaaS, recorrência/cobertura/créditos da agenda, contatos, carrinho, e-mail, compras e contagem). Estar roteado não prova validação integral de todos os fluxos/perfis; permanece necessária uma auditoria e testes específicos de cada comando e entradas.
- A API local de fixture inclui ainda planos create/update, lifecycle de aluno/matrícula, acesso efetivo, readiness de cartão, integrações e team fora da tabela modular; não são integralmente cobertos no router assinado. Evitar expor transições privilegiadas por caminhos legados sem política/autorização verificáveis. O enrollment assinado exige owner para a jornada completa, não uma autorização genérica de recepção.
- A agenda já possuía política DB de leitura `read`, configuração `identity.link`, reserva/cancelamento `enrollment.write`. O filtro genérico owner-only do router assinado impedia a recepção de usar esta permissão comprovada. Esta nova fatia resolve apenas esse ponto com rotas explícitas, sem expandir as permissões de outras áreas.

## Contrato

`backend/auth/verified-agenda.mjs` usa o adapter assinado (subject → principal e membership vivos), sem fallback de x-demo-session. Reutiliza `agendaAuthorize/Read/Create/Action` e idempotência existentes: não reimplementa capacidade, bloqueios de horário, fila, cobertura, créditos ou cancelamentos.

Prefixo `/api/v1/tenants/{tenantId}/units/{unitId}/`; recursos `verified-agenda-modalities`, `verified-agenda-rooms`, `verified-agenda-classes`, `verified-agenda-sessions`, `verified-agenda-reservations`.

- GET coleção ou /{id}: sem query ou ação, exige read em unidade válida.
- POST coleção: sem query, corpo restrito aos campos existentes; modalidade, sala e turma exigem nome DEMO; reserva exige aluno sintético (Aluno Exemplo e DEMO- referência).
- POST sessions/{id}/cancel e reservations/{id}/cancel: corpo vazio e chave idempotente, sem query.
- Configuração/cancelamento de sessão exige owner e identity.link. Reserva/cancelamento de reserva exige enrollment.write, incluindo recepção/manager conforme RLS vigente e unidade atribuída. Todas as mutações exigem AAL2.
- Nenhuma rota de attendance, concessão de crédito, checkin parceiro ou passagem física nesta fatia. Novas respostas de mutações indicam synthetic=true, physicalAttendanceRecorded=false. Estado attendance existente pode ser consultado como estado do fixture; não se afirma presença física.
- Respostas no-store. A chave de idempotência aceita UUID ou DEMO; trava transacional por operação/tenant/unidade/principal/key antes do recibo, seguida por nova verificação da autorização viva. Replay exato devolve mesmo resultado, payload alterado conflita. Permissões DB e gatilhos de auditoria originais preservados.

## Testes

`node --test backend/auth/verified-agenda.test.mjs`: 2/2 PASS (serviço e HTTP). Configuração owner-only; recepção scoped reserva e cancela; capacidade 1 → segundo aluno waiting → cancelamento promove para booked; cancelamento de sessão pelo owner cancela reservas; sessão e reservas sem attendance; ausência de cobertura obrigatória rejeitada; auditoria registrou o principal recepcionista em INSERT/UPDATE da reserva. Rejeita AAL1 em mutação, financeiro sem enrollment.write, outro tenant, unidade não atribuída, aluno de outro tenant, chave conflitante, permissão revogada, sessão revogada e método/query/ações incorretas. HTTP rejeita x-demo-session e confirma no-store.

Regressão `node --test backend/auth/verified-agenda.test.mjs backend/auth/verified-enrollment.test.mjs backend/auth/verified-operations.test.mjs`: 5/5 PASS.

### PostgreSQL nativo

Cluster privado, descartável, PostgreSQL 17.12 real, manifesto 45/45 aplicado, reaplicação 0 pendentes, runtime estritamente dois papéis SET-only athlyon_app e athlyon_auth_lookup. HTTP assinado real em loopback: dois pedidos concorrentes da recepção com mesma chave retornaram 201, mesmo recibo e no-store. Capacidade 1 encaminhou segundo aluno waiting; cancelamento do primeiro promoveu segundo; recepção não cancelou sessão (403), owner cancelou. Auditoria de contagens independente: 1 sessão, 2 reservas, 2 canceladas, 0 attendance. Cluster encerrado após teste.

Não representa login de cliente real, presença física, controle de acesso da academia, implantação em produção ou homologação. Não houve alteração de migração, inventário, frontend ou provedores.
