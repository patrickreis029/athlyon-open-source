# Agenda — consulta de cobertura contratual

Incremento local informativo (fixture). O fluxo seleciona aluno e sessão, e o gestor pode clicar **Consultar cobertura**. Resposta não é autorização de reserva, de passagem nem de presença. Não cria reserva, não reduz entrada nem crédito e não toca o motor financeiro. A recepção continua com o fluxo anterior sem acesso à leitura de faturas.

## Regras e evidência

- A consulta só considera a unidade e empresa do contexto servidor; valida aluno vinculado e sessão programada futura. Não usa o nome como identificador.
- Confere uma matrícula ativa, contrato assinado com aceite correspondente ao hash do snapshot, modalidade de texto exata no snapshot imutável, fatura paga, entitlement ativo abrangendo todo o horário, vigência de datas e janela horária capturada na matrícula. Todas as condições pertencem à **mesma matrícula**. Eventos físicos e `effective_access(now())` não são reutilizados.
- Sessões que cruzam dias civis não são avaliadas neste incremento; o horário inicial e o último instante do intervalo são checados no mesmo dia local da unidade. A modalidade sem correspondência literal e contratos anteriores sem snapshot são marcados não confirmados, sem inferir sinônimos.
- Resultado informa apenas motivo e cobertura; nenhum valor, documento financeiro ou dado pessoal é retornado. Owner fixture e `invoice.read` são ambos obrigatórios no backend. Não altera permissões ou regras de reserva existentes.
- Créditos e franquias de aulas exigem livro separado de consumos/estornos e regras contratuais específicas, promoção de espera e concorrência. Não devem utilizar o contador de entradas físicas. Permitir/bloquear reserva automaticamente depende desta etapa e de regra comercial aprovada. A cobertura consultada não garante vaga nem estado futuro.

## Evidência de testes

`node --test backend/api/modules/agenda-coverage.test.ts`: PASS no checkout restaurado; cenário com matrícula pendente, outro aluno sem vínculo, cobertura integral e modalidade correta, janela parcial, modalidade divergente, data fora da vigência, sessão cancelada, isolamento entre empresas/unidades e perfil recepção, ausência de reserva. TypeScript backend/frontend PASS.

Browser `frontend/agenda-coverage-browser-test.cjs`: PASS em Chromium local, UI → BFF → API, cobertura positiva/negativa, mudança de sessão remove resultado anterior, recepção sem CTA, nenhuma reserva, quatro larguras 320/390/768/1440 sem overflow ou erro JS. Evidências `evidence/screens-react/agenda-cobertura-390.png` e `agenda-cobertura-1440.png`. Nenhum dado real, homologação, publicação ou operação de equipamento.
