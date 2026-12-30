# Indicadores de unidade e rede com sessão assinada — validação local

O servidor separado `backend/auth/verified-operations.mjs` passa a disponibilizar a consolidação de rede pelo mesmo caminho verificado que já atendia operações de unidade. Não altera o servidor de demonstração nem habilita produção.

## Rotas

- GET `/api/v1/tenants/:tenantId/units/:unitId/network-summary?start=YYYY-MM-DD&end=YYYY-MM-DD`: somente proprietário da rede, verificado ao vivo. Abre uma transação explícita de escopo tenant sem unidade, exclusivamente para a leitura de rede. A unidade no caminho é âncora validada pela consulta SQL autorizada, não um atalho para acessar outra empresa. Utiliza `networkDates` e `networkSummary` existentes, inclusive semânticas, consolidação de identidades e períodos.
- GET `/api/v1/tenants/:tenantId/units/:unitId/operations-overview`: indicador de unidade existente, já resolvido pelo módulo owner-only. Preserva o escopo unitário, a checagem de permissão viva e o cálculo existente.
- Ambos exigem Bearer assinado válido; leitura aceita AAL1 ou superior, conforme política do servidor local. AAL2 não transforma nenhuma dessas rotas em escrita. Header de demonstração rejeitado mesmo acompanhado de sessão assinada. Recepção, financeiro, rede alheia, unidade âncora alheia ou sessão revogada não obtêm os indicadores. Respostas `Cache-Control: no-store`.

O resultado é sintético, sem dupla contagem de alunos na rede, com dimensões financeiras distintas (coorte de faturas, pagamento por estado, caixa local, obrigações por competência): não confundir ou somar valores duplicados entre dimensões. A regra de rede é a do módulo original. Indicadores de unidade seguem a semântica existente (estado cadastral, matrícula ativa, valor nominal etc.), não comprovação de frequência nem liquidação.

## Evidências

- `node --test backend/auth/verified-network-indicators.test.mjs backend/auth/verified-operations.test.mjs backend/auth/verified-students.test.mjs`: 3/3 PASS. HTTP assinado, rede e unidades, comparação com o SQL direto, deduplicação por identidade, escopo, no-store, parâmetros inválidos, escrita negada, acesso revogado e regressões.
- `node --test backend/api/modules/network-summary.test.ts backend/api/operations.test.ts`: 3/3 PASS, incluindo semântica financeira, datas locais, comparação, deduplicação e operações originais.
- Harness `backend/db/pg-native-runtime-harness.mjs` em PostgreSQL 17.12 local descartável: 44 migrações, replay zero, rollback demonstrado, runtime SET-only com dois papéis, HTTP assinado de rede/unidade comparado ao SQL direto, owner-only, escopo e no-store, regressão de cadastro/edição de aluno e limpeza transacional do contexto. Nenhuma instância existente, serviço Render, dados reais ou credenciais persistentes acessados.

**Limite:** os testes comprovam as rotas somente em fixture com autenticação criptográfica sintética e instância PostgreSQL local isolada. Não comprovam homologação, tráfego real, desempenho de produção, disponibilidade do provedor ou identidade real. O ambiente de staging gerenciado continua exigindo canal interno autorizado e configuração de identidade, provisionamento e segurança.
