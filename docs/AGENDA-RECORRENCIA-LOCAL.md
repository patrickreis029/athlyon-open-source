# Recorrência semanal da agenda — 0032

Incremento local, exclusivamente sintético. Proprietário da unidade define a turma já registrada, faixa de até 91 dias inclusive, 1–4 semanas de intervalo, dias da semana e horário fixo no mesmo dia (Brasília UTC-03:00 no fixture). A semana começa segunda-feira; período parcialmente iniciado respeita os dias delimitados. Exceções/feriados são informados manualmente com texto curto; não há calendário oficial automático ou ajuste de horário de verão.

1. Revisar a agenda apresenta cada ocorrência: nova, existente preservada, passada, exceção ou choque de sala.
2. Se houver choque ou data passada não preservada, não se gera nenhuma sessão. Exceção explícita permite retirar a ocorrência da geração, **sem cancelar qualquer sessão anteriormente criada**.
3. Confirmar usa a prévia vinculada aos dados normalizados, sala, capacidade e estados das ocorrências. O backend obtém o mesmo lock transacional de agenda, recalcula e recusa uma prévia desatualizada. A criação inteira é uma transação. A proteção de sala/capacidade existente em 0011 também se aplica.
4. A mesma chave de idempotência retorna o lote original. Uma nova chave não duplica sessões; horário idêntico da mesma turma, mesmo já cancelado, é preservado. Histórico e reservas não são modificados por geração. O cancelamento explícito já existente permanece separado.
5. Registros imutáveis de lotes e sessões geradas, com FK composta, RLS forçada de empresa/unidade, auditoria de inserção e sem permissão de UPDATE/DELETE. Não expõe operações externas. Recepção continua operando reservas no fluxo 0011, não gera recorrência.

## Testes e limitações
- HTTP local: `node --test backend/api/modules/agenda-recurrence.test.ts` (PASS em 1 teste composto). Casos: intervalo quinzenal, feriado, prévia sem alteração, sobreposição, alteração entre prévia/confirmação, rejeição transacional, replay, sessão cancelada preservada e unidade/perfil restrito. Typecheck backend/frontend PASS.
- Browser: `frontend/agenda-recurrence-browser-test.cjs` PASS em Chromium local (UI → BFF → API → calendário): duas sessões quinzenais com uma exceção, prévia e geração confirmadas, quatro larguras 320/390/768/1440 sem overflow nem erros de página. Capturas `evidence/screens-react/agenda-recorrencia-390.png` e `agenda-recorrencia-1440.png`.
- A listagem existente de calendário tem limite local de 1000; paginação, recorrência ilimitada, edição de série, feriados oficiais, timezone real por estabelecimento e concorrência em PostgreSQL multiprocessos ficam pendentes.
- Vínculo de modalidade/plano e elegibilidade de reserva permanece incremento separado: critérios de direito contratado, estado da matrícula e temporalidade precisam ser definidos sem confundir reserva, presença, entrega de comando e passagem física. Nenhuma autorização é concedida por esta funcionalidade.
