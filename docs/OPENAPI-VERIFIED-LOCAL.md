# OpenAPI da API assinada local

**Estado: validado em ambiente local sintético.** O contrato de implementação é `docs/openapi-verified-local.json` (OpenAPI 3.1.0), separado da proposta ampla `docs/openapi.json`, que permanece inalterada. Não é documentação de API pública em produção, nem login de cliente, pagamento, assinatura legal ou integração homologada.

## Cobertura verificada

31 paths / 39 operações / 60 schemas de resposta e entrada.

- Alunos: listagem/detalhe, cadastro e correção versionada (ETag/If-Match).
- Planos, matrículas, contratos, faturas, direitos de acesso: listagem/detalhe somente.
- Matrícula verificada: proposta de versões/hashes, criação transacional com dois aceites sintéticos e fatura pendente, consulta exata da jornada.
- Agenda verificada: modalidade, sala, turma, sessão, reserva; leitura, criação, cancelamento de sessão/reserva com permissão ao escopo vigente. Nenhuma operação de presença física.
- Indicadores da rede (owner tenant-wide) e da unidade.
- Importação sintética: prévia, detalhe, confirmação.

Cada operação documenta autorização esperada, nível de assurance, cabeçalhos de idempotência onde aplicáveis, query/path, tipos, respostas, erros e cache no-store. Quantias são em centavos; os indicadores de fatura, caixa, competência e pagamento não devem ser tratados como equivalentes. Nenhum token ou credencial incluído. O servidor de referência é apenas loopback com porta parametrizada fornecida pelo harness.

A extensão `x-coverage` lista explicitamente os módulos genéricos owner-only roteados, mas não especificados/revisados operação a operação neste contrato, e as APIs ausentes ou separadas. Não confundir esta cobertura com o escopo integral do produto. Rotas legadas de demo, serviços administrativos separados, integrações oficiais, pagamentos e controle físico não são definidos aqui.

## Evidências

1. Validação do documento pelo schema oficial OpenAPI 3.1 de 2022-10-07, obtido de [spec.openapis.org/oas/3.1/schema/2022-10-07](https://spec.openapis.org/oas/3.1/schema/2022-10-07). SHA256 da resposta utilizada no teste: `da01ba28852cac0de53893797cb8d1942bc3b05084f526dcc216717dec314ed0`. Python jsonschema Draft202012Validator: **zero erros no documento**; os 60 schemas componentes também passaram `check_schema`. Nenhum endpoint comercial consultado.
2. `node --test backend/auth/openapi-verified-local.test.mjs`: **2/2 PASS**. Todas referências internas resolvidas, parâmetros de path completos, operationIds únicos, 39 operações compatíveis com allowlist, campos de entrada reutilizados de módulos reais, idempotência e assurance em writes. O segundo teste iniciou servidor assinado em loopback e banco PGlite descartável, percorreu **todos os 39 métodos/paths documentados**, cada resposta de sucesso comparada às propriedades, tipos, obrigatoriedade, enums, consts e formatos usados no documento e aos status/cabeçalhos reais. O helper de assert local não substitui um validador JSON Schema geral; valida os keywords usados neste contrato. Erros de autorização, versões, conflitos e permissões são testados também nos testes específicos verified-students, verified-enrollment, verified-agenda e verified-network-indicators.
3. O teste não representa validação do documento por uma aplicação de terceiros, nem teste de produção. As sessões utilizadas foram fixtures criptograficamente assinadas, sem credenciais reais.

Para repetir a validação formal do documento, com Python jsonschema instalado e cópia local do schema oficial referenciado acima como /tmp/athlyon-oas31-schema.json:

```python
import json
from jsonschema import Draft202012Validator
document = json.load(open("docs/openapi-verified-local.json"))
official = json.load(open("/tmp/athlyon-oas31-schema.json"))
Draft202012Validator(official).validate(document)
for component in document["components"]["schemas"].values():
    Draft202012Validator.check_schema(component)
```

A validação operacional local é executável pelo comando Node da etapa 2 sem acesso à internet. Preserve a especificação ampla proposta em arquivo separado; novos fluxos devem ampliar o contrato local apenas após revisão e evidência.
