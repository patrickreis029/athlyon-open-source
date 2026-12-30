# Agenda de aulas — incremento local

Migração 0011; módulo backend/api/modules/agenda.ts e UI AgendaWorkspace. Fixture sintética somente. Proprietário cadastra modalidades, salas, turmas e sessões; usuário com matrícula.write (`enrollment.write`) registra/cancela reservas e presença sintética. Leitura depende de `read`; BFF seletor usa labels da demonstração e **não autenticação real**. O frontend restringe a agenda persistente a gestor/recepção; aluno/professor ainda sem sessão/vínculo próprios.

- Modalidade, sala e turma têm identificadores próprios, capacidade da turma <= sala; a sessão congela capacidade e sala, intervalo UTC e calendário apresentado em Brasília. A mesma sala não recebe sessões sobrepostas; agendamento explícito unitário, não grade semanal recorrente.
- A inscrição é **reserva administrativa de agenda** de aluno registrado e vinculado à unidade, não direito de entrada ou validação do plano, contraprestação financeira, parceiro ou catraca. A associação modalidade↔plano, créditos/no-show, restrições de aluno/professor, horário do contrato, autorização do aluno e integração com cobrança ficam pendentes.
- A reserva ocupa vaga ou entra na espera. A admissão à fila exige aluno registrado, sem conflito com outra reserva confirmada; repetição idempotente via API existente e índice único para reserva não cancelada. Cancelamento antes da sessão libera vaga e promove primeiro candidato disponível por timestamp/id. Esperas incompatíveis são puladas, sem imputar presença. Cancelamento de sessão em lote cancela reservas/espera, sem promoção.
- Presença explícita sintética após horário inicial, somente reserva confirmada, registrada uma vez; nenhuma operação física, QR real ou anúncio de validação. Não confundir ausência com passagem, não debita créditos.
- RLS e FK compostos tenant/unidade, auditoria insert/update; escrita transacional com lock por unidade e READ COMMITTED. PGlite serializa o runtime local, não comprova carga/concorrrência PostgreSQL multi-sessão. Confirmar no gate Supabase/Postgres isolado. Idempotência de comando pertence ao servidor; nenhum provider externo.
- UI calendário tem filtro de dia Brasília, vagas/espera/estado, setup proprietário, reserva/cancelamento e presença sintética. Sem e-mail, sem envio de mensagem. Limite de listagem local 1000 registros por recurso; paginação, calendário recorrente e múltiplos fusos pendentes.
- Testes: `node --test backend/db/agenda.test.mjs backend/api/agenda.test.ts`; HTTP requer integração das rotas pelo root.


## Evidências executadas

- DB: 2/2 aprovados; capacidade, conflito de sala, lista FIFO, escopo, cancelamento em cascata, presença sintética pós-início e persistência após reinício de banco temporário.
- HTTP: 1/1 aprovado, inclui duas reservas concorrentes no modelo local e replay de comando, revogação recepção, isolamento entre unidades/tenants.
- Frontend TypeScript: `npm run typecheck` aprovado.
- Chromium local: `node frontend/agenda-browser-test.cjs` com navegador temporário e API/Web loopback aprovou criação de modalidade/sala/turma/sessão, isolamento Jardins, reserva/cancelamento recepção, viewport 390 px sem overflow e sem erro JS. Nenhum dispositivo ou integração de terceiros.
- No fluxo do aluno/professor, o componente mostra indisponibilidade explícita de uma sessão própria (não exibe lista administrativa).
