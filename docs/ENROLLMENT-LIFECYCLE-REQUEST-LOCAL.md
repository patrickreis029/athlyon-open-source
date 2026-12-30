# Solicitações de ciclo contratual — local

Ambiente exclusivamente sintético. **Não é parecer jurídico, cancelamento real de contrato, cobrança, estorno, renovação ou suspensão automática.** Nenhuma solicitação ao aluno, provedor ou terceiro. Preserva as ações administrativas anteriores; estas não substituem a nova trilha de solicitação parametrizada e uma futura política de produção deve definir seu uso e autorização.

## Fluxo e persistência (0031)

- Prévia usa a versão histórica do termo capturada na matrícula (0027): se não houver política/documento, informa lacuna e impede execução segura. Não presume condição, direito, pena ou multa. Datas são civis do fuso da unidade, razão categorizada (sem texto livre, sem doença/diagnóstico real). Trancamento solicita data efetiva e data de revisão manual posterior (não é agendamento). Cancelamento solicita data efetiva, sem data final.
- Prévia apresenta estado/versão da matrícula, direitos lógicos ativos, efeito previsto, cobertura original, faturas pagas/abertas, ciclos e recorrências em aberto, prazo do termo e **projeção hipotética de rescisão** via 0027 se aplicável. Base nominal = preço capturado e dias de fidelidade restantes; elapsedDays é diferença civil entre início de matrícula e data pretendida. Não representa saldo ou fee juridicamente exigível. Não determina imposição de multa.
- Criação recomputa a prévia do servidor e conserva o snapshot JSON. Uma solicitação pendente/aprovada por matrícula; request, decisão e execução em estados distintos. Recusa/retirada sem executar. Após aprovação, execução explícita exige confirmação de que nenhuma mudança financeira será feita.
- Execução permitida somente no dia efetivo pretendido, estado/version da matrícula compatível, modelo histórico disponível, trancamento permitido/duração dentro do máximo, prazo hipotético de aviso atendido no cancelamento, projeção zero, sem fatura/ciclo/recorrência em aberto. API reavalia fatos atuais, chama ação administrativa local e registra recibo na mesma transação. DB valida transições, versão/status, data, snapshot, faturas/recorrência. Se incompatível: 409, nenhuma alteração. Pedido futuro ou bloqueado permanece em revisão manual; sem cron/execução automática.
- Trancar suspende apenas direitos da matrícula conforme ciclo existente; não altera datas de vigência nem estende cobertura. Data final do pedido é revisão manual; reativação futura é ação existente condicionada a cobertura paga/vigente. Cancelar revoga direito lógico deste vínculo. Outros vínculos, faturas pagas, contratos e histórico financeiro permanecem; nenhum débito ou estorno, nenhum controle físico.
- RLS tenant/unidade e proprietário fixture; histórico append-only via writer restrito, timestamps, ator e razões; auditoria geral. Registros de origem não são apagados/alterados pelo preview. Approval do pedido não é execução nem confirmação jurídica. Escritas com idempotência comum. Concorrência PostgreSQL multi-session com agenda financeira é pendente; PGlite demonstra funcionamento local.

## API local

Prefixo /api/v1/tenants/:tenantId/units/:unitId:
- GET enrollmentlifecycle-enrollments — matrículas candidatas;
- POST enrollmentlifecycle-enrollments/:id/preview — {kind:"freeze"|"cancel",effectiveDate:"YYYY-MM-DD",endsOn:null|"YYYY-MM-DD",reasonCode:"personal"|"health"|"relocation"|"financial"|"service"|"other"}; sem estado de domínio, resposta idempotente conforme dispatcher;
- GET/POST enrollmentlifecycle-requests (POST mesma entrada + enrollmentId);
- GET enrollmentlifecycle-requests/:id, POST /:id/decide {decision:"approved"|"declined",reasonCode:"policy_confirmed"|"manual_review"|"request_withdrawn"|"other"}, POST /:id/execute {acknowledgeNoFinancialChanges:true}.
- BFF /api/enrollment-lifecycle-demo, localhost/gate, origem e allowlist. UI solicitações na ficha do aluno gestor (filtro por matrículas do aluno), prévia, decisão e confirmação; sem motivo livre.

## Evidências e pendências

node --test backend/api/modules/enrollment-lifecycle-request.test.ts: 2/2 aprovados. Fatura aberta impede execução, aprovação e retirada, freeze excedendo política rejeitado, trancamento seguro e cancelamento subsequente preservam fatura paga, replay do recibo, resposta idempotente e conflito de key HTTP, tenant/unidade/papel, legacy sem política não executa, histórico. Nenhum pagamento real.

Pendências: revisão jurídica (fidelidade/multa e direitos do consumidor), condições de suspensão/aviso, cancelamento futuro operacional autorizado, política de renovação/cobrança, reembolso/estorno, extensão de validade, regra por modalidade, reativação no prazo, representação, documentos e entrega, autorização de funcionários reais, testes de concorrência e revisão de segurança antes de produção. UI não deve sugerir que a ação executa efeito financeiro/real.

## Referências funcionais e jurídicas consultadas

- [EVO — cancelamento de contrato](https://evohelp.w12app.com.br/pt-BR/articles/1880039-cancelamento-de-contrato): cobranças futuras, saldo devedor, restituição e multa são decisões distintas, recibo/histórico.
- [EVO — características dos contratos](https://evohelp.w12app.com.br/pt-BR/articles/1706650-caracteristicas-dos-contratos): condições de suspensão, permanência e frequência configuradas.
- [Next Fit — assistente de suspensão](https://ajuda.nextfit.com.br/support/solutions/articles/69000838459-como-utilizar-o-assistente-de-suspens%C3%A3o-): interrupção do plano não equivale a interromper débito; [encerramento](https://ajuda.nextfit.com.br/support/solutions/articles/69000560664-como-encerrar-um-contrato-) descreve decisão sobre contas em aberto e multa.
- [Tecnofit — agendar cancelamento](https://suporte.tecnofit.com.br/s/article/como-agendo-o-cancelamento-de-um-contrato): data, parcelas e comprovante; [multa](https://suporte.tecnofit.com.br/s/article/como-cadastro-uma-multa-de-cancelamento): lançamento próprio. Athlyon não imita lançamento automático.
- [CDC (Lei 8.078)](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm), arts. 6, 46 e 51: informação, transparência, acesso prévio ao contrato e vedação de cláusulas abusivas. [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm): finalidade, necessidade, segurança. Não fixar multa universal ou recusar solicitação de cancelamento em razão de débito; qualquer aplicação depende da análise de direito/contrato.
- Pesquisa documental realizada anteriormente no próprio projeto (29/12/2026), detalhada em docs/research/AUDITORIA-ALUNOS-PLANOS-REAL.md. Manuais de produtos não são validação jurídica nem prova de execução do Athlyon.
