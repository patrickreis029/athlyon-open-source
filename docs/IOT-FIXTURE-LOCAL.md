# Preparação local de dispositivos e preferências de identificação

**Status: validado localmente. Sem homologação de equipamento.**
A migração 0021, API e UI registram exclusivamente fixtures de inventário,
checklist e recibos de teste. Nenhum dispositivo, rede física, biometria,
endereço, segredo, cartão, QR payload, imagem ou template é cadastrado.
Não há API de liberação, abertura ou controle físico. Não existe comunicação
com catraca, integração facial, captura digital ou identificação de pessoa.
O motor de elegibilidade de matrícula já existente permanece separado.

## Contrato de dados

- iot_fixture_node: gateway/dispositivo fictício por tenant/unidade, alias e modelo
  DEMO-, dispositivo vinculado a gateway da mesma unidade, modalidades em
  declaração (digital/facial/RFID/QR). Checklist de documentação, privacidade e
  contingência calcula not_started/local_checklist/awaiting_homologation.
  Não existe estado conectado ou homologado.
- iot_fixture_heartbeat: recibo local imutável com horário do banco e vínculo
  de fixture. not_observed/fixture_recent/fixture_stale pela regra de 5 minutos;
  não é sinal de vida, telemetria, conectividade, teste físico nem presença.
  Reenvio com mesma chave idempotente devolve o recibo anterior. Histórico auditado.
- student_identification_preference: preferência QR/RFID/manual em aluno
  vinculado à unidade, sempre com alternativa manual. Sem código/segredo.
  Digital/facial **não** persistem como preferência de aluno; presentes
  somente como declaração de modalidade da fixture. A preferência não muda
  autorização financeira, matrícula ou direito de acesso.

Todas as tabelas RLS FORCE, owner por unidade, trilha de inserções/alterações
e escopo composto. Nenhum DELETE por runtime. Registro sintético não prova
disponibilidade/identificação e não deve ser tratado como evidência operacional.

## API de fixture

Rotas padrão do backend local, escopo tenant/unit e owner já revalidado:

- GET/POST iot-nodes, GET iot-nodes/{id}: inventário e estado calculado.
- POST iot-nodes/{id}/checklist: três booleanos declarados.
- POST iot-nodes/{id}/heartbeat: payload vazio, recibo exclusivamente local.
- GET iot-heartbeats (?nodeId opcional): histórico limitado a 100.
- GET/POST iot-preferences: aluno identificado pela referência sintética do
  banco e preferência não biométrica, fallback manual constante.

As escritas usam idempotência do módulo. Nenhuma rota de dispositivo externo,
liberação, alteração de firmware, cadastro de credenciais ou transporte de
dados biométricos. O frontend IotWorkspace usa BFF de demonstração local por
unidade e estado real da base; só gestor no menu; fixture x-demo-session é
rótulo local, não autenticação de produção. Sem API em execução, mostra erro,
não inventa conectividade. Não executar este ambiente em host externo.

## Homologação oficial — requisitos de alto nível e limites

Consulta pública 29/12/2026, complementa docs/research/05-FASE2-INTEGRACOES.md
e DOSSIE-ARQUITETURA-INTEGRACOES.md. Marca/SDK/API publicamente documentados
não conferem parceria nem autorização a Athlyon. Não foram usados endpoints
de equipamentos, comandos, exemplos de controle ou testes de rede.

| Fabricante | Fonte oficial/descrição | Gate antes de integração |
|---|---|---|
| Control iD | [Introdução à linha de acesso](https://www.controlid.com.br/docs/access-api-pt/), fabricante documenta interfaces e diferentes modos de implantação. | Confirmar autorização, equipamento/modelo/versão, modo homologado, suporte e contrato; verificar registros de passagem versus autorização e contingência em laboratório autorizado. |
| Topdata | [Portal de integradores](https://integrador.topdata.com.br/) requer cadastro; fabricante documenta recursos específicos de famílias de equipamentos. | Cadastro e condições comerciais, documentação/versão emitidas pelo fabricante, matriz de modelos e ambiente de teste autorizados. |
| Henry | [Catraca Lumen](https://henry.com.br/produtos/catraca-lumen/) e materiais oficiais de produto. | Identificar família/modelo apropriado, obter SDK/condições e confirmação de suporte e homologação; detalhes de retorno e disponibilidade não confirmados nesta rodada. |
| Digicon | [dSlim One](https://www.digicon.com.br/produto/dslim-one/), [serviços](https://www.digicon.com.br/servicos/) fabricante oferece variantes de equipamentos e serviços. | Confirmar modelo, finalidade de uso, interfaces autorizadas, suporte/treinamento, compatibilidade e provas de funcionamento; não inferir todos os modelos. |

Compatibilidade e alcance físico devem ser verificados com fabricante e
proprietário em bancada autorizada. Definir responsabilidade de integrador,
monitoramento, plano de indisponibilidade e reversão, retenção de registros,
separação de credenciais e alternativa accessible ao biométrico. Saúde e
biometria exigem análise jurídica LGPD por finalidade/base legal e minimização
(documentação de requisitos já existente), validação de privacidade, consentimento
quando aplicável, política de revogação e exclusão. Segurança física e saída
emergencial sempre independentes da cobrança ou do estado do ERP. Não tratar
evento de autorização como entrada física; presença e benefícios exigem
evidência oficial independente. Não se fornece protocolo de controle de
equipamentos ou instrução de acionamento.

## Evidências locais

- node --test backend/db/iot-fixture.test.mjs: **1/1**, cenários de escopo,
  RLS, parent de gateway, readiness, período recente/antigo, preferências
  não biométricas, alternativa preservada, audit e imutabilidade do recibo.
- node --test backend/api/iot.test.ts: **1/1** por HTTP loopback real do ERP,
  criação, checklist, recibo idempotente, consulta, preferência, owner-only,
  rejeição de campos de IP/credencial, tentativa de rota inexistente de liberação
  recebe 404 (nenhum mecanismo físico implementado).
- Frontend npm run typecheck: aprovado. **Next + Chromium E2E aprovado**: cadastro
  gateway/dispositivo, checklist, recibo de teste, preferência, estado persistido
  consultado pela BFF, quatro viewports (320,390,768,1280) sem overflow ou erros
  de página. Harness local explícito: ATHLYON_RUN_IOT_BROWSER_TEST=1 node
  backend/api/iot-next-smoke.mjs (Playwright/Chromium e slot Next exclusivo).

Pendências: parceiro/integrador comercial, homologação técnica por modelo,
hardware autorizado em laboratório, testes reais de interoperabilidade e
segurança física, controle biométrico/legal, autenticação real, observabilidade
e contingência operacional, auditoria independente e validação de concorrência
em PostgreSQL nativo. Sem custos, publicação, chamada de fabricante ou
credencial real.
