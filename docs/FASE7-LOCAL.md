# Fase 6–7 — incremento modular local (29/12/2026)

## Escopo e definição de pronto
A estrutura do ERP utiliza Next.js/React/TypeScript, API TypeScript e migrações SQL versionadas. O banco local PGlite e os perfis sintéticos são ferramentas de desenvolvimento, não um ambiente comercial. Nenhuma operação real, credencial de fornecedor, transmissão de dados pessoais, assinatura, despesa ou publicação em produção foi feita.

Uma fatia **validada localmente** possui regras persistentes, controles de autorização adequados à demonstração e testes específicos. Não implica homologação, segurança em produção, completude de todos os requisitos nem integração oficial.

## Entregas
- Fundação: cadastro, matrícula, contrato, fatura, direito de acesso, regras de plano/capacidade/frequência, histórico, equipe, isolamento por empresa/unidade e auditoria.
- Identidade: sessões JWT assinadas de teste, expiração/revogação, diferenciação AAL2, vinculação ao usuário interno; caminho verificado separado da identidade escolhida na demonstração. Adapter Supabase preparado, nunca ligado à conta real.
- Financeiro: contas a pagar/receber, liquidações, estornos compensatórios, caixa, conciliação e obrigações recorrentes mensais, eventos de teste idempotentes. Não constitui DRE contábil oficial.
- Agenda: turmas, salas, capacidade, espera, reserva/cancelamento e presença sintética.
- CRM: leads, funil, tarefas, histórico e conversão controlada; nenhuma comunicação enviada.
- Estoque/PDV: SKU, movimentos, saldo, venda, cancelamento compensatório; sem pagamento ou emissão fiscal.
- Treinos: catálogo textual original, ficha, séries, sessões, conclusão e avaliações numéricas sintéticas; sem prescrição automática ou imagens de terceiros.
- Operações: indicadores consultados do banco, importação pequena sintética com prévia/commit, outbox local e recibos simulados, exportação estrutural com manifesto e integridade; sem dados pessoais.
- Administração SaaS: contexto separado, sessão assinada de teste, leitura de empresas/unidades, módulos/readiness e auditoria; não controla cobrança SaaS real.
- Benefícios: fluxo de teste Wellhub/TotalPass, estados, deduplicação e auditoria; nunca comunica com parceiros nem autoriza acesso físico.
- IoT: inventário de fixtures e sinalização local, preferências de modalidade e fallback não biométrico; sem conexão, comando, câmera, captura, template ou dispositivo físico.
- PSP: testes com eventos sintéticos e contrato de homologação para Pagar.me/Stone; sem receber, custodiar ou tokenizar cartões reais.
- Experiência: navegação ERP em claro/escuro, responsividade, portal web por perfil de demonstração, manifest e ícones, páginas institucional e desenvolvedores. Não é um app Android/iOS publicado. Catálogo de API descreve somente a cobertura verificada local, e não afirma conformidade integral OpenAPI para a implementação.

## Documentos específicos
[Financeiro](FINANCE-LOCAL.md), [Cobranças](BILLING-LOCAL.md), [Agenda](AGENDA-LOCAL.md), [CRM](CRM-LOCAL.md), [Estoque](INVENTORY-LOCAL.md), [Treinos](TRAINING-LOCAL.md), [Portabilidade](PORTABILITY-LOCAL.md), [Benefícios](BENEFICIOS-LOCAL.md), [PSP](PSP-HOMOLOGACAO.md), [API local](API-LOCAL-CATALOG.md), [Portal web](PORTAL-WEB-LOCAL.md).

## Verificação e reprodução
Node 24; instalar dependências raiz, frontend e backend/auth conforme README. Rodar `npm run test:all`, `npm --prefix frontend run typecheck`, `npm --prefix frontend run build`. Evidências do incremento em `evidence/fase7` e documentos dos módulos. Os testes de navegador dependem de Chromium/Playwright local e usam dados fictícios; os logs históricos não devem ser somados para divulgar uma métrica de completude.

## Dependências e aprovações
Antes de configurar recursos externos:
1. Aprovar ambiente de desenvolvimento separado e custos máximos, se houver, para banco Postgres real e autenticação; confirmar restrição de acesso e backups.
2. Selecionar provedores financeiros e aprovar onboarding oficial, contratos, modelo de recebimento/repasses e sandbox. Credenciais somente por mecanismo seguro, nunca por mensagem ou arquivo versionado.
3. Identificar fabricante/modelo e disponibilizar equipamento de laboratório autorizado; homologar fabricante, segurança física e fallback manual. Nunca testar em equipamentos de terceiros.
4. Aprovar solicitações comerciais aos parceiros Wellhub/TotalPass e obter retorno sobre sandbox, homologação e condições por unidade.
5. Definir regras contratuais, fiscais, privacidade/LGPD (inclusive menores e biometria), política de retenção e direitos de titulares com responsáveis autorizados.
6. Aprovar licenças de conteúdo, contas das lojas de aplicativos, domínio e comunicação oficial, quando necessário.
7. Escolher piloto com academia participante e autorização independente para migração e uso de dados; revisar segurança defensiva, recuperação de backups, carga, monitoramento e infraestrutura.
8. Aprovar explicitamente a publicação e operação de produção somente após aceites.

Ver [matriz de gates](STATUS-PRODUTO-E-GATES.md). Não são necessários pagamentos ou credenciais para continuar a desenvolver e testar fatias independentes localmente.

### Verificação integrada
- 21 migrações SQL aplicadas em banco de desenvolvimento. Suíte integrada executada com concorrência limitada; 59 testes aprovados, zero falhas na rodada após todos os módulos.
- Compilador TypeScript no código do backend e frontend aprovado; build Next (webpack) local aprovado.
- Chromium validou financeiro (obrigação, baixa parcial, escopo), agenda, CRM, treino, portabilidade, operações, benefícios, admin, IoT fixture, portal institucional e portal web; estoque/PDV foi validado por testes de API e banco. Testes de navegador não substituem os critérios de aceite completos.
- Build executado localmente em modo produção: ERP e portal demo não são exibidos; rotas GET das BFFs locais retornaram 404 ou 405; perfil inválido 404. Não foi publicado.
- Veja logs resumidos em `evidence/fase7`, `evidence/iot/VALIDATION.md` e `evidence/portability/VALIDATION.md`, capturas em `evidence/screens-react/`. Não há dados reais. Testes reformulados para corrigir seletores de acessibilidade e esperar que a API local estivesse pronta.

### Custos e riscos
Não foram contratados serviços. PGlite/loopback evita custos de sandbox externo para essas provas. Os valores comerciais de PSP, infraestrutura, homologação, licença e lojas dependem da proposta, volume, região e fornecedor; não são cotados nem assumidos. A arquitetura deve ser validada com banco real e cenários distribuídos antes de receber dados de academias; a inspeção e testes locais não demonstram resistência a todos os cenários de segurança, nem disponibilidade comercial.
