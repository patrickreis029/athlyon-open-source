# Consolidado multiunidade — validação local
29/12/2026 · Dados sintéticos, sem homologação e sem conexão com banco ou operador de produção.

O gestor demonstrativo seleciona **Todas da rede** no seletor de unidades de Visão geral, Financeiro ou Indicadores e dados. Consulta período e compara unidades; para qualquer operação individual escolhe de forma explícita uma unidade. O apelido do fixture Jardins corresponde à segunda unidade do cadastro SQL ("Unidade Norte"); o BFF usa o ID de sessão, nunca a ordem de resultados da consulta. Unidades adicionais são exibidas pelo nome registrado, sem drilldown falso.

## Fonte e escopo
GET /api/v1/tenants/:tenantId/units/:unitId/network-summary?start=AAAA-MM-DD&end=AAAA-MM-DD. Endpoint exclusivo do owner fixture, confirmação de owner ativo no banco, unidade âncora autorizada, contexto tenant-wide (sem filtro unitário). Agregação SQL em uma única instrução/snapshot, grupos por unidade e rede, valores integer minor. Identidade registrada e vinculada deduplicada por ID no total; aluno ativo é pessoa cadastrada com matrícula nominal ativa; matrículas ativas de alunos cadastrados contadas separadamente. Arquivados excluídos desses indicadores de alunos, sem excluir fatos financeiros. Métricas de pessoas por unidade não são necessariamente aditivas.

- Faturas de alunos: por vencimento inclusivo, estado atual, emitidas válidas excluem canceladas/estornadas; nominal das abertas/vencidas/parciais, não saldo a receber. 
- Pagamentos: linhas por estado atual das faturas da mesma coorte, não prova de liquidação.
- Livro-caixa: entradas e saídas pela data civil de cada unidade; taxas registradas separadas, saldo do período não saldo bancário.
- Obrigações manuais por competência: valores não cancelados, receita/despesa nominal, sem DRE completa.
- Não somar essas quatro categorias entre si; podem representar o mesmo fato. Não inclui faturamento SaaS, conta bancária, repasse, fiscal ou integração real.

## Limites
BFF GET-only com gateway privado e prova de fixture para demonstração. Trocar perfil da UI não é autenticação e o BFF usa a sessão fixture de owner designada no servidor. Não há login real conectado ao dashboard. Sem migração nova. Dados temporários. Teste PGlite local não valida RLS/planos de consulta/concorrência do PostgreSQL nativo nem escalabilidade; período de consulta sem limite comercial de escala nesta prova. Exportação, período histórico de alunos, KPIs avançados e DRE contábil não implementados por este incremento.

## Aceite
Testes HTTP e DB, deduplicação mesmo aluno ativo em dois vínculos/múltiplas matrículas, exclusão de arquivados com histórico preservado, revogação owner, recepção/financeiro/outro tenant negados, estados financeiros e estorno, data de vencimento inclusiva e timezone civil. BFF rejeita método/periodo inválido, ausência da proteção e retorno indisponível. Browser cobre 320/390/768/1440, temas, mudança rápida de unidade, filtro, estado vazio de erro, navegação via Financeiro/Indicadores, ação individual exige escolha explícita e mudança de perfil.
