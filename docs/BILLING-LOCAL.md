# Ciclos de mensalidade recorrente — 0017

**Estado:** implementação local validada. Sem cobrança real, calendário
automático, autorização bancária, cartão, token, PSP, callback externo,
contabilização automática, renovação de matrícula ou acesso.

## Fluxo

- Owner local cria agenda somente para matrícula ativa de contrato assinado
  recorrente mensal, preço positivo, fatura inicial paga e direito nominal
  ativo. O identificador `DEMO-` registra intenção de teste, não mandato,
  consentimento comprovado de consumidor ou autorização real de débito.
- Banco deriva preço e contrato da snapshot da matrícula, identificador da
  fatura inicial, dia âncora da cobertura inicial e primeiro mês após o início,
  no fuso da unidade. A competência inicial permanece na fatura original;
  não é criada segunda cobrança inicial.
- Geração explícita de mês contíguo cria uma obrigação manual a receber
  vinculada a um ciclo, transacionadas em conjunto. Último dia de fevereiro
  ou de mês com menos dias limita vencimento; mês seguinte volta ao dia
  âncora original. Unicidade por matrícula/mês impede duplicação, mesmo
  com nova chave de request. Não cria novas faturas nem renova direitos.
- Agenda ativa pode ser pausada, retomada ou cancelada. Agenda cancelada
  terminal não gera novos ciclos; matrícula não ativa ou aluno arquivado
  impede novas gerações. Pausa/cancelamento da agenda não extingue os ciclos
  já gerados. Ciclo pode ser cancelado explicitamente se obrigação não tiver
  valor líquido baixado; status do ciclo também observa cancelamento efetuado
  na própria obrigação. Nenhuma deleção.
- Evidências sintéticas append-only pending/failed/confirmed, referência
  DEMO- única, dedupe e conflito. Agregação de estado preserva aprovação
  fictícia diante de falha/pendência entregue posteriormente. A evidência
  não muda caixa, estado da obrigação ou acesso. Mesmo confirmação após
  cancelamento é registrada como evidência, sem reabrir ciclo. Não é webhook
  de provedor nem verificação de autenticidade.
- Liquidação e competência permanecem em `finance_obligation` e `finance_posting`
  existentes. Novo ciclo gera apenas título nominal; baixa é ato financeiro
  sintético separado. Não duplicar receita/caixa com sinal de tentativa.

## API

Base `/api/v1/tenants/{tenantId}/units/{unitId}`, exclusivamente owner
local autenticado no fixture e contexto RLS por unidade. POST exige
Idempotency-Key. Campos não reconhecidos recusados.

| Rota | Método | Corpo |
|---|---|---|
| /billing-schedules | GET, POST | `{enrollmentId,optInRef:"DEMO-..."}` |
| /billing-schedules/:id | GET | — |
| /billing-schedules/:id/pause, /resume, /cancel | POST | `{}` |
| /billing-schedules/:id/generate | POST | `{month:"YYYY-MM"}` |
| /billing-cycles | GET | — |
| /billing-cycles/:id | GET | — |
| /billing-cycles/:id/cancel | POST | `{}` |
| /billing-cycles/:id/events | GET, POST | `{eventRef:"DEMO-...",kind:"pending"|"failed"|"confirmed"}` |
| /billing-readiness | GET | — |

A readiness declara que **tokenização e verificação de callbacks externos
não estão implementadas**. Futura integração deve comprovar sandbox
oficial, autorização/mandato, autenticação de eventos conforme provedor,
referência e valor verificados, reconciliação e política de renovação.
A interface FinanceWorkspace, aba Mensalidades recorrentes, consulta
agendas e ciclos localmente e permite os comandos acima via BFF
finance-demo, restrito a localhost e ambiente de desenvolvimento.

## Evidências e limitações

`node --test backend/api/billing.test.ts`: 2 testes aprovados. SQL
calendário fevereiro comum/bissexto, RLS e imutabilidade; HTTP agenda,
snapshot, geração contígua, dedupe, falha/aprovação/pendência fora de ordem,
pausa/retomada/cancelamento, aprovação tardia em ciclo cancelado e
ausência de movimentação, ausência de nova fatura, direito original
inalterado. Sem concorrência multi-conexão PostgreSQL real, provedores,
cobranças ou validação de webhook. Tipos recorrentes não mensais, pacotes,
renovação de vigência automática, cobrança, liquidação, retries por
provedor, cartão ou Pix Automático real continuam pendentes.
