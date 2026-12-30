# Integrações externas — guia de implantação e homologação

**Referências públicas verificadas em 30/12/2026.** As condições comerciais, produtos disponíveis, versões, procedimentos de homologação e limites podem mudar. Consulte sempre a edição atual e obtenha confirmação do fornecedor para seu cenário.

O Athlyon é um projeto independente. Os nomes abaixo identificam serviços de terceiros, não patrocínio, vínculo comercial ou certificação. A presença de um módulo, interface, cadastro de configuração ou teste local no código **não comprova conexão ativa nem homologação**. O repositório contém fluxos demonstrativos e adaptadores de testes, não credenciais e nem autorização para transacionar, operar equipamento físico ou acessar dados de terceiros.

## 1. Como iniciar qualquer integração

1. A empresa que operará o ERP identifica-se pelo seu próprio CNPJ, representante legal, contatos corporativos e site, quando solicitados. Academias clientes realizam separadamente seu próprio credenciamento por CNPJ/unidade conforme o fornecedor.
2. Abra a solicitação de integração no portal oficial, descrevendo um ERP multiempresa para academias, estúdios e redes. Diferencie o integrador de software, a academia credenciada e o titular dos recebíveis.
3. Solicite documentação atual, contrato/licença de uso da API ou SDK, acesso a ambiente de testes, credenciais de escopo mínimo, produtos e modelos disponíveis, exemplos autorizados, canais técnicos, roteiro de homologação, custos e procedimento de produção. Pergunte se há exigência de certificação, volume mínimo, taxa por transação, taxa de equipamento ou suporte.
4. Obtenha aprovação e consentimentos necessários antes de contratar, enviar documentos, instalar equipamentos, utilizar credenciais e realizar operações reais. Nunca tente contornar a indisponibilidade da API, licenças, controles, restrições ou processos de aprovação.
5. Desenvolva primeiro com fixtures locais e dados sintéticos. Só use sandbox do fornecedor com autorização; quando não existir sandbox, aguarde instrução expressa sobre conta, unidade e procedimento de teste. Nenhum pagamento real, acesso físico ou PII de terceiros em desenvolvimento.
6. Faça os testes de aceitação do §7 e os específicos do fornecedor. Registre data, produto, versão, ambiente, cenários aprovados, evidências redigidas sem segredos e contato do canal de homologação.
7. Só ative cada conexão de produção depois de receber autorização explícita do fornecedor, da academia e de seu responsável técnico. Credenciais de produção são distintas das de testes e nunca devem ser versionadas ou compartilhadas em issues.

### Modelo de solicitação inicial

**Assunto:** Integração tecnológica e homologação — Athlyon

> Prezados, estamos avaliando uma integração oficial entre o Athlyon, plataforma de gestão para academias e estúdios, e a solução de sua empresa. Gostaríamos de conhecer os requisitos de cadastro do integrador, documentação técnica atual, produtos compatíveis, ambiente de testes, licença de uso, custos, suporte e processo de homologação para uso por academias independentes, cada uma com suas próprias credenciais e configuração. Poderiam encaminhar ao responsável técnico/comercial por integrações?

Envie apenas pelos canais oficiais, por meio do representante autorizado da empresa responsável pela implantação. Não inclua dados pessoais em mensagens públicas e nunca envie chaves, senhas, credenciais, biometria ou dados financeiros a canais não homologados.

## 2. Benefícios corporativos (Wellhub, TotalPass e outros)

### Wellhub (antigo Gympass)

- [Integração de sistemas parceiros](https://wellhub.com/pt-br/partners/integrate-with-wellhub/) — canal público para indicar um sistema de gestão ainda não listado.
- [Portal de desenvolvedores](https://developers.wellhub.com/) — escolha a categoria Fitness Partners / Club Management System, não o fluxo de RH de empresas contratantes.
- [Developer Hub](https://developer-hub.wellhub.com/docs/getting-started/concepts/).
- [Portal para academias e estúdios parceiros](https://wellhub.com/pt-br/partners/) — relação comercial da própria academia.
- [Orientação oficial sobre integração CMS](https://wellhub.com/en-us/partner-academy/cms-integration/) — o portal de parceiros apresenta integrações compatíveis.

**Passos:** (1) indicar o Athlyon pelo formulário de integração de sistema; (2) solicitar ao time responsável avaliação e acesso às instruções para integração de controle de acesso, reservas e setup; (3) confirmar autenticação, identificação da unidade e do usuário elegível, cobertura de agenda, eventos, consulta de validação, tolerância a indisponibilidade, limites, cancelamento e conciliação; (4) obter ambiente ou unidade de teste autorizados e instruções de credenciais; (5) validar casos de aceitação/rejeição, repetição, unidade incorreta, cancelamento de reserva e indisponibilidade; (6) aguardar homologação e só então vincular uma unidade real pelo processo autorizado do Partner Portal. Não presumir que o acesso à documentação pública habilita a API de produção.

A página comercial anuncia integração a sistemas de gestão sem custo; isso não é garantia de ausência de obrigações, repasses, licenças ou requisitos particulares do integrador. Confirme termos e regras por escrito. Evite direcionar usuários do benefício a ofertas próprias em desacordo com os contratos e regras de uso.

### TotalPass

- [Portal destinado aos integradores](https://developers.totalpass.com/).
- [Procedimento oficial de integração do ERP](https://ajuda.totalpass.com.br/hc/pt-br/articles/48941417163931-Quais-s%C3%A3o-as-etapas-para-se-integrar-%C3%A0-TotalPass).
- [Cadastro de academia ou estúdio](https://totalpass.com/br/academias-estudios/) e [Portal de Academias](https://totalpass.com/br/blog/sala-de-imprensa/portal-de-academias-da-totalpass/).
- Canal técnico de integração informado na central de ajuda: **tp.integracoes@totalpass.com.br**; suporte de academias indicado no portal: **academias@totalpass.com.br**.

**Passos conforme a Central de Ajuda oficial:**
1. Fazer cadastro do integrador no portal e concluir o termo de adesão. Confirmar responsabilidades, privacidade e autorização para o escopo pretendido.
2. Obter credenciais de desenvolvimento emitidas pelo fornecedor: uma identificação de parceiro e uma chave de unidade de teste, distintas da configuração das unidades clientes. Não inserir esses valores no código.
3. Implementar a integração de validação de check-in e, se aplicável, de Booking. Desenvolver os testes locais antes de qualquer chamada ao fornecedor.
4. **Não existe sandbox separado**, segundo a central de ajuda. Solicitar ao time de integração um usuário de teste oficial e uma unidade de teste seguindo as instruções. A documentação menciona pessoa real autorizada, CPF ainda não registrado, nome, e-mail e endereço compatível com a geolocalização do teste. Não usar documento fictício, emprestado sem consentimento ou dados de consumidores; perguntar pelo canal seguro de transmissão e retenção antes de compartilhar dados pessoais.
5. O teste prático ocorre com o perfil exclusivo aprovado e plano habilitado pela TotalPass. Testar o recebimento e validação dos eventos, checagem de elegibilidade, unidade, duplicidade e a experiência da recepção, em laboratório supervisionado, sem consultar usuários alheios.
6. Após aprovação da equipe técnica e listagem oficial do ERP como integração homologada, a academia acessa seu próprio Portal de Parceiros, seção Integrações > Configurar integrações, seleciona o ERP e gera a credencial de unidade. O compartilhamento deve ocorrer por um canal seguro e somente para a própria unidade.
7. Rever periodicamente validade das credenciais, reprocessamento, eventos de cancelamento e regras de repasse. Sem confirmação oficial, a conexão permanece desabilitada.

O portal do desenvolvedor é indicado pela documentação, mas sua área restrita não foi testada nesta revisão. Não se presume aprovação comercial.

### Modelo de autorização para benefícios

O check-in autorizado pelo parceiro pode criar uma permissão de acesso limitada à unidade, janela e modalidade confirmadas, sem necessidade de criar uma mensalidade própria para o visitante. Não confundir elegibilidade com presença física nem com repasse recebido. Em falha ou dúvida, registrar pendência e orientar a recepção a utilizar o procedimento oficial do parceiro, em vez de simular aprovação. Reservas, cancelamentos, presenças e repasses devem ter conciliações separadas.

Para outros agregadores, por exemplo [ClassPass Partners](https://classpass.com/partners), começar pelo canal oficial, solicitar termos, acesso à API/booking, testes e autorização de uso; não presumir compatibilidade da API do Wellhub/TotalPass nem anunciar integração antes de confirmação.

## 3. Catracas, leitores e controle de acesso

O módulo local é uma base para registro de equipamentos e decisões/eventos de teste. Não controla automaticamente equipamento real só porque foi cadastrado. A comunicação física precisa de um adaptador homologado, compatível com cada modelo e versão de firmware.

| Fabricante | Canal oficial | Documentação e escopo |
|---|---|---|
| Control iD | [Contato](https://www.controlid.com.br/contato/); comercial@controlid.com.br; suporte +55 (11) 3059-9924 | [API oficial da linha de acesso](https://www.controlid.com.br/docs/access-api-pt/). REST para equipamentos da linha de acesso; confirmar modelo, firmware, edição, licença, identificação e eventos reconhecidos. |
| Topdata | [Cadastro/portal de integradores](https://integrador.topdata.com.br/); (41) 3213-7100 | [SDKs](https://integrador.topdata.com.br/suporte/quais-sdks-estao-disponiveis-e-qual-a-diferenca-entre-elas/), [suporte ao integrador](https://integrador.topdata.com.br/suporte/voces-oferecem-suporte-para-a-integracao/) e [kit integrador](https://integrador.topdata.com.br/suporte/coletor-inner-acesso-para-integrador/). Linhas Inner e Easy requerem SDKs diferentes; atenção ao OS/licença. |
| Henry | [Formulário de contato](https://henry.com.br/fale-conosco/); (41) 3661-0100 | [Portfólio de catracas](https://henry.com.br/produtos_categoria/catraca-de-acesso/). Linhas Lumen e Pedestal Facial são candidatas a validação; solicitar SDK para integradores e tabela modelo/firmware. [Revenda](https://henry.com.br/seja-uma-revenda/) não equivale a homologação. |
| Digicon | [Contato](https://www.digicon.com.br/contato/); (51) 3489-8700 / (11) 3738-3500; sac.vca@digicon.com.br é divulgado em [Serviços](https://www.digicon.com.br/servicos/) | [dSlim One](https://www.digicon.com.br/produto/dslim-one/) cita SDK; [controladora MCA embarcada](https://www.digicon.com.br/produto/mca-embarcada/) é candidata à integração. Confirmar controladora da catraca adquirida, variante, firmware e licença. |
| Actuar / Toletus | [Fabricante](https://toletus.com/); ola@toletus.com.br; (62) 3092-5070 | [FAQ Actuar](https://www.actuar.com/support/) informa possibilidade de integração com terceiros; [repositório público de documentação Toletus](https://github.com/Toletus). Confirmar LiteNet2/LiteNet3, versão Hub, novos modelos, contrato e suporte. |

A Topdata afirma publicamente que disponibiliza SDKs sem cobrança de download, com suporte técnico gratuito para integradores cadastrados ([FAQ](https://integrador.topdata.com.br/suporte/qu/)). O uso comercial, aquisição de kit/equipamento, modelos, instalação e eventuais licenças adicionais devem ser confirmados com o fabricante. Henry, Digicon e Toletus não têm, nas páginas públicas verificadas, um roteiro completo de homologação específico para este ERP; solicitar encaminhamento à engenharia/parcerias.

### Roteiro de contratação e compatibilidade

1. Identificar o fabricante, modelo exato, controladora, leitores (digital, facial, RFID e QR), edição, firmware e garantia do equipamento. Não coletar serial ou fotografia identificável em repositório público.
2. Solicitar a tabela oficial de compatibilidade, SDK/API autorizado, licenças de redistribuição, ambiente de teste e limitações. Perguntar se o fornecedor homologa software de terceiros e os critérios comerciais.
3. Confirmar se precisa de concentrador instalado no local, sistema operacional, versão do agente, autenticação entre a academia, o dispositivo e a nuvem, atualização assinada, registros, suporte, contingência e revogação.
4. Confirmar suporte para autenticação por digital e facial no hardware e seu processo de cadastro legalmente adequado. Oferecer também uma rota não biométrica que atenda acessibilidade e consentimento/lógica de tratamento. Preferir identificação no dispositivo quando tecnicamente possível, reduzindo a circulação de dados sensíveis.
5. Validar no laboratório fornecido ou aprovado pelo fabricante: permissões por unidade e horário, identificação inválida, credencial revogada, conexão indisponível, duplicidade de eventos, dispositivo offline, sincronização após retorno e passagem efetiva. Não usar dispositivos instalados em operação para experimentação.
6. Instalar apenas após aceite do proprietário da unidade e validação de técnico habilitado; inventariar configuração, versão, pacote de suporte e canal de incidente.

### Arquitetura desejada (sem instruções físicas de acionamento)

`ERP / regras de matrícula` → `adaptador homologado ou gateway local autenticado` → `controlador reconhecido pelo fabricante` → `registro do resultado e da passagem`.

O Athlyon avalia direito contratual e financeiro do aluno, unidade, horário, quantidade de entradas, restrições e validade do parceiro. A decisão lógica e sua entrega ao equipamento não são comprovação de passagem. Só um evento de presença confiável e associado à decisão deve comprovar acesso efetivo. A comunicação em tempo real ou em contingência depende da API/SDK oficialmente suportada. Catracas não devem ficar acessíveis diretamente pela internet pública; segmentar rede, credenciais e registros por unidade.

**Segurança física não pode depender da autorização financeira, do SaaS, de conexão ou de algoritmo.** A saída de emergência e os sistemas de segurança humana devem ser projetados, instalados e certificados por profissionais responsáveis, conforme legislação e manual do fabricante. Não modificar circuitos, fechaduras, controles de emergência, firmware ou configurações de equipamento sem autorização expressa do fabricante e da unidade.

## 4. Pagamentos e recebíveis

Cada academia deve contratar o PSP (prestador de serviços de pagamento) em nome do próprio CNPJ e usar sua conta de recebimento, conforme as condições do fornecedor. A mensalidade SaaS do Athlyon e o pagamento que o aluno faz à academia são obrigações distintas. O Athlyon não deve receber nem administrar valores de academias em conta central, fazer saques ou dividir recebíveis sem arranjo contratado, autorização e revisão jurídica/regulatória da operação. Pix Automático exige mandato expresso do pagador; assinatura recorrente exige autorização e regras contratuais claras.

### Matriz de portas de entrada

| Provedor | Canal de integração | Capacidade documentada / próximo passo |
|---|---|---|
| Pagar.me | [Documentação](https://docs.pagar.me/) e [site comercial](https://pagar.me/) | Assinaturas, pagamentos, recebedores e split [recorrente](https://docs.pagar.me/reference/split-na-recorr%C3%AAncia); a disponibilidade de [split](https://docs.pagar.me/reference/recebedores-1) depende de adquirência habilitada e credenciamento dos recebedores. [Link de pagamento](https://docs.pagar.me/reference/criar-link) tem restrições de split em assinatura. Solicitar habilitação conforme produto. |
| Stone | [Programa de parceiros](https://partner.stone.com.br/) e [Dev Center](https://devcenter.stone.com.br/) | [Processo Connect](https://devcenter.stone.com.br/connect-processo-de-integracao), [SDK Android](https://devcenter.stone.com.br/sdk-android-android-sdk-processo-de-integracao). Programa oferece trilhas de parceiros; documentação descreve desenvolvimento, roteiro de testes e homologação. Canal do SDK: souparceiro@stone.com.br; confirmar setor responsável. |
| Asaas | [Documentação](https://docs.asaas.com/), [Sandbox](https://docs.asaas.com/docs/sandbox), [Pix Automático](https://docs.asaas.com/docs/pix-automatico), [Webhooks](https://docs.asaas.com/docs/sobre-os-webhooks) | Conta Sandbox separada da produção, cobranças, assinaturas e autorização Pix. Confirmar credenciamento, subcontas, repasses, taxas e restrições específicas; não confundir autorização Pix com pagamento realizado. |
| Efí | [Documentação](https://dev.efipay.com.br/), [credenciais](https://dev.efipay.com.br/docs/api-pix/credenciais/), [Pix Automático](https://dev.efipay.com.br/docs/api-pix/pix-automatico/), [webhooks](https://dev.efipay.com.br/docs/api-pix/webhooks/) | A API Pix emprega OAuth2 e certificados; Pix Automático exige conta empresarial. Solicitar acesso à homologação, escopo e certificados; verificar validação mTLS e produtos habilitados. |
| Mercado Pago | [Portal developers](https://www.mercadopago.com.br/developers/pt), [assinaturas](https://www.mercadopago.com.br/developers/pt/docs/subscriptions/overview), [testes](https://www.mercadopago.com.br/developers/pt/docs/subscriptions/integration-test/payment-approval), [notificações](https://www.mercadopago.com.br/developers/pt/docs/subscriptions/subscription-notifications) | A conta vendedora no Brasil precisa de verificação aprovada para gerir planos e assinaturas; testar com contas vendedora/compradora de teste. Confirmar quais meios de pagamento e equipamentos Point estão disponíveis para a conta, data e modalidade. |
| PagBank | [Portal](https://developer.pagbank.com.br/), [assinatura](https://developer.pagbank.com.br/reference/criar-assinatura), [webhooks](https://developer.pagbank.com.br/reference/webhooks-assinaturas) | API recorrente e Sandbox, tokens de cartão e divisão de recebíveis conforme regras do produto. Confirmar cadastro de aplicação, credenciais, meios compatíveis, autenticidade de notificações e homologação. |
| Stripe | [Documentação](https://docs.stripe.com/), [Connect](https://docs.stripe.com/connect), [Billing](https://docs.stripe.com/billing), [Sandboxes](https://docs.stripe.com/sandboxes), [Pix](https://docs.stripe.com/payments/pix), [Webhooks](https://docs.stripe.com/webhooks) | Conta verificada, produto Connect apropriado para integração de terceiros e onboarding de contas conectadas. Cartão/assinaturas e Pix dependem da localidade, entidade e oferta. Não presumir Pix Automático nem Stripe Terminal no Brasil; confirmar no painel e com comercial. Usar checkout/tokenização hospedada. |
| Vindi | [Portal](https://developers.vindi.com.br/reference/introducao), [sandbox](https://developers.vindi.com.br/docs/sandbox-testes) | Recorrência, assinaturas, cobrança e notificações; solicitar produto correto (Service, Gateway ou Hub). A cobertura do sandbox não é universal; não fazer testes de carga contra o provedor. |
| Cielo | [Portal](https://docs.cielo.com.br/), [onboarding](https://docs.cielo.com.br/ecommerce-cielo/docs/onbording-api-ecommerce), [sandbox](https://docs.cielo.com.br/ecommerce-cielo/reference/como-usar-o-sandbox), [notificações](https://docs.cielo.com.br/ecommerce-cielo/docs/webhook) | API E-commerce oferece sandbox sem afiliação para testes, recorrência e tokenização; produção requer estabelecimento habilitado. O modo de teste do Checkout/Link é distinto. Consultar o recurso pela API após notificação. |
| Rede | [Credenciamento e.Rede](https://www.userede.com.br/n/e-rede), [portal técnico](https://developer.userede.com.br/) | Sandbox, Playground, tokenização e transações online; confirmar se o produto inclui gerenciamento de recorrência ou se o integrador deve controlar o ciclo conforme contrato. |
| Getnet | [Portal](https://developers.getnet.com.br/), [Plataforma Digital](https://developers.getnet.com.br/products/plataforma-digital) | Gateway documenta cofre, recorrência, 3DS, antifraude e link; pedir credenciamento, credenciais e condições de testes/homologação e POS separadamente. |

As páginas de cada PSP confirmam a existência dos produtos ou ambientes citados. Nenhuma afirmação acima comprova que o presente projeto ou um CNPJ específico tenha produto, credencial ou condição comercial habilitada.

### Pagamento online e POS não são a mesma integração

A academia pode ter contratos distintos de cobrança recorrente e maquininhas. Para um POS, escolha o programa de integração do fabricante, confirme modelos de terminais, app homologado, conta/estabelecimento vinculado, transporte, licenciamento e recebimento de notificações. Um SDK para um POS não habilita outro.

**Stone Connect é um caso que exige atenção:** a [documentação de operações](https://devcenter.stone.com.br/connect-operacoes) informa que esse produto não dispõe de ambiente de teste replicado. Não utilize uma conta real ou faça transações para testar por iniciativa própria; aguarde um roteiro autorizado pelo fornecedor e pelo titular do estabelecimento. A documentação do Stone Online legado e de outros produtos trata ambientes diferentes, não intercambiáveis.

### Segurança, autorização e conciliação

- Cada unidade tem um mapeamento explícito ao PSP e à conta recebedora oficial. Não reutilizar credencial de outra academia nem inferir a conta por informação enviada pelo pagador.
- Usar checkout ou componentes de tokenização do provedor. PAN completo, CVV, trilhas magnéticas, senhas/OTP e certificados privados não devem ser coletados ou persistidos pelo Athlyon; armazenar apenas referências tokenizadas e dados mínimos autorizados.
- A autorização da assinatura, da matrícula e do direito de acesso são estados distintos. Não considerar um redirecionamento do navegador, comprovante de transferência, autorização Pix ou criação de checkout como pagamento liquidado.
- Eventos webhook devem ser autenticados exatamente pelo mecanismo do produto: assinatura, token de webhook, mTLS ou outro mecanismo oficial. Quando não houver assinatura verificável, confirmar estado na API autenticada do provedor. Não confiar somente na origem declarada do payload.
- Persistir identificador do evento, conta/unidade, estados, valor e moeda confiáveis, instante e trilha de conciliação mínima. Deduplicação por conta e identificador do evento; respostas rápidas após persistência segura; filas de retentativa limitadas e auditoria. Eventos repetidos, fora de ordem ou com origem/valor divergente não podem duplicar cobrança nem liberar acesso.
- Estorno, chargeback e cancelamento exigem estados e contabilidade distintos. Não apagar o histórico. Aplicar reembolso somente com permissão legítima, conforme processo autorizado.
- Conciliação por API/extrato oficial com comparação entre valor bruto, tarifa, desconto/estorno, líquido e recebimento confirmado; exibir divergência para revisão, não inventar taxa nem saldo.
- Avaliar escopo [PCI DSS](https://www.pcisecuritystandards.org/) e requisitos de segurança/contratuais com profissional qualificado, inclusive tokenização, autenticação, ambiente e fluxo administrativo.

## 5. E-mail transacional

[Resend](https://resend.com/docs) é um possível provedor. Alternativas de mercado: [Brevo](https://developers.brevo.com/) ou [Amazon SES](https://docs.aws.amazon.com/ses/). Não é requisito contratar estas plataformas para executar o ambiente local.

1. Criar conta própria do operador, verificar termos, limites gratuitos, faturamento e região de dados.
2. Usar domínio ou subdomínio realmente controlado pelo operador, verificando os registros DNS SPF/DKIM recomendados e política DMARC. [Domínios no Resend](https://resend.com/docs/dashboard/domains) e [Email API](https://resend.com/features/email-api).
3. Solicitar uma credencial restrita ao envio/domínio, guardar segredo em vault ou env do servidor e separar testes de produção.
4. Desenvolver templates acessíveis e escapados localmente. Utilizar os [destinos de teste do Resend](https://resend.com/docs/dashboard/emails/send-test-emails) para validação autorizada, sem enviar a endereços reais. Em outro provedor, seguir os mecanismos oficiais de teste.
5. Persistir referência do evento e chave de idempotência por mensagem, controlar tentativas e validar eventos de rejeição/entrega. Um e-mail aceito pela API ainda não prova entrega. Tratar bounces, queixas e supressão conforme política. [Idempotência Resend](https://resend.com/blog/engineering-idempotency-keys).
6. Garantir LGPD, minimização de conteúdo sensível, descadastro para marketing e separação entre comunicação transacional e publicidade. Não armazenar senhas, códigos ou links de recuperação em texto claro no log ou no repositório.
7. Só habilitar o adapter real após revisão da chave, confirmação do domínio, TLS, webhook, template, destinatários autorizados e cotas. Nenhuma conta de terceiros deve ser reaproveitada.

## 6. Autenticação, PostgreSQL e implantação

### Autenticação

O código local contém recursos de sessão e papéis de demonstração; não habilitar autenticação de produção com credenciais fictícias. O operador pode adotar provedor de identidade compatível, após revisão da arquitetura, por exemplo [Supabase Auth](https://supabase.com/docs/guides/auth) ou [Better Auth](https://www.better-auth.com/docs/introduction). A seleção de um provedor não concede acesso a dados de uma academia.

- Configurar aplicação, domínios/origens e callbacks HTTPS permitidos, e MFA para perfis privilegiados. Não aceitar URLs de redirecionamento arbitrárias.
- Fazer vínculo verificável de identidade com usuário/empresa/unidade; nenhum identificador de tenant enviado pelo cliente pode substituir a autorização no backend.
- Definir convites, expiração, revogação, reset, verificação de propriedades, sessões e permissões de função. Usuários administrativos não devem compartilhar credenciais.
- Usar segredo próprio de assinatura e configuração de e-mail realmente controlada pelo operador. Não expor tokens em logs ou chamadas públicas.
- Separar plataforma administrativa, gestão de academia, professor e aluno. Testar a impossibilidade de consultar ou alterar objetos de outra empresa e de elevar privilégios.

### Banco de dados e infraestrutura

| Serviço | Documentação oficial / solicitação |
|---|---|
| PostgreSQL | [PostgreSQL 17](https://www.postgresql.org/docs/17/) |
| Render gerenciado | [Criar e conectar ao Postgres](https://render.com/docs/postgresql-creating-connecting), [rede privada](https://render.com/docs/private-network), [backups](https://render.com/docs/postgresql-backups), [variáveis e segredos](https://render.com/docs/configure-environment-variables), [planos Free](https://render.com/docs/free), [deploy](https://render.com/docs/deploys) |
| Supabase | [Conexão PostgreSQL](https://supabase.com/docs/guides/database/connecting-to-postgres), [roles](https://supabase.com/docs/guides/database/postgres/roles), [segurança](https://supabase.com/docs/guides/security/production-checklist), [backups](https://supabase.com/docs/guides/platform/backups), [preços](https://supabase.com/pricing) |
| Neon | [Planos](https://neon.com/docs/introduction/plans), [segurança](https://neon.com/docs/security/security-overview), [compatibilidade PostgreSQL](https://neon.com/docs/reference/compatibility) |
| Vercel (frontend opcional) | [Deployments](https://vercel.com/docs/deployments), [variáveis de ambiente](https://vercel.com/docs/environment-variables), [proteção de deployments](https://vercel.com/docs/deployment-protection) |

Seguir o README principal do projeto para execução e testes locais. As migrações são parte da arquitetura; homologue o conjunto registrado no repositório em instância descartável PostgreSQL real antes de aplicar em banco gerenciado. O resultado local não prova compatibilidade com permissões especiais, extensões, schemas ou garantias de backup do provedor. Não reescrever o histórico de migrações silenciosamente.

Para staging, criar recursos explicitamente novos e isolados, sem compartilhar banco, domínio, segredo ou conta com outros negócios. Desabilitar exposição pública desnecessária e manter runtime com privilégios mínimos. Banco deve ter TLS conforme o canal e provedor; usar conexão privada quando disponível, verificando identidade e certificados nos canais públicos. A identidade migradora deve ser distinta de cada runtime, com janela de uso autorizada, escopo mínimo, checagem de alvo/versão/manifesto e rollback; não guardar credencial migradora no app público. Antes de produção, testar restauração/backup, retentativas, métricas/alertas, recuperação, atualização de schema, isolamento multi-tenant, gestão de segredos e revisão de dependências.

Planos gratuitos têm restrições e podem suspender serviço: o [Render Free](https://render.com/docs/free) anuncia 1 GB e expiração do Postgres em 30 dias, sem backups disponibilizados e restrições de execução administrativa; [Neon Free](https://neon.com/docs/introduction/plans) possui cotas, suspensão e recuperação limitada; [Supabase Free](https://supabase.com/pricing) tem cotas por projeto e pode pausar por inatividade. Esses planos servem para estudo/staging sintético, não são garantia de disponibilidade ou de custo zero indefinido para produção. Revise limites e faturamento antes de provisionar; não contratar recurso pago sem autorização.

## 7. Critérios de aceitação comuns (antes de qualquer conexão real)

| Cenário | Resultado esperado |
|---|---|
| Credenciais ausentes, inválidas, expiradas ou revogadas | Conexão desabilitada; erro compreensível e sem vazamento de segredo; sem fallback permissivo. |
| Tentativa de usar credenciais/registro de outra academia ou unidade | Negar; isolamento validado em backend e banco, não apenas no frontend. |
| Notificação duplicada ou fora de ordem | Registrar evento e processar somente as transições válidas de estado, sem repetir cobrança, presença ou e-mail. |
| Falha temporária, timeout, interrupção de serviço | Não inventar confirmação; retentativa limitada e segura somente onde permitida; fila de pendências e revisão. |
| Divergência de usuário, unidade, valor, moeda, pagamento ou elegibilidade | Não conceder direito de acesso automático; auditar e solicitar confirmação pelos canais oficiais. |
| Pagamento negado, cancelado, estornado, chargeback ou autorização revogada | Estado consistente com fonte oficial e política previamente contratada; preservar histórico. |
| Passagem física não confirmada ou equipamento indisponível | Não registrar presença só pela decisão lógica; contingência autorizada e emergência independente do ERP. |
| Biometria, documentação civil, informações financeiras ou de saúde | Apenas finalidade autorizada, acesso mínimo, proteção, retenção e exclusão segundo processo legítimo; nenhuma PII em fixture/log público. |
| Backup ou atualização do sistema | Restore ensaiado, evidências documentadas sem segredos e rollback validado. |
| Go-live | Aprovação técnica/comercial do fornecedor, aceite do operador e academia, segurança/LGPD revisadas, escopo e evidências registrados. |

## 8. Privacidade, responsabilidades e manutenção

- Consultar a [Lei Geral de Proteção de Dados — Lei 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) e orientações da [ANPD](https://www.gov.br/anpd/pt-br). Biometria e informações de saúde são dados sensíveis; menores requerem proteção adicional. A escolha de base legal deve ser avaliada para cada finalidade pelo controlador, com revisão jurídica adequada. Consentimento não é autorização genérica para todas as operações.
- Formalizar controlador/operador e suboperadores, base legal, retenção, direitos dos titulares, incidentes, compartilhamento, localização de dados e procedimento de descarte. Separar consentimentos opcionais e contratos.
- Não publicar chaves, certificados, dados de alunos/funcionários, propriedade de equipamentos, históricos de contatos ou documentos restritos do fornecedor. Não incorporar SDK proprietário ou exemplos licenciados sem verificar autorização de redistribuição; a licença aberta deste projeto não altera licenças de terceiros.
- Registrar somente status observados: documentação identificada → cadastro solicitado → em desenvolvimento local → aguardando ambiente → testes autorizados → homologação confirmada → ativo por unidade. Nunca transformar documentação ou silêncio do fornecedor em homologação.
- Revisar periodicamente as páginas oficiais, termos, versões suportadas, tarifas, incidentes e dependências. Se um fluxo de integração for descontinuado, desabilitar a operação afetada até nova homologação. Utilize as issues do repositório apenas para material não sensível e reproduções sintéticas.

**Estado deste guia:** roteiro informativo de integração. A implantação, uso de dados reais, contratação, operação de equipamento e processamento de dinheiro permanecem condicionados a autorizações, validação técnica, contratual e jurídica adequadas.
