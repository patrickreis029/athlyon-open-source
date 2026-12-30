// Content-only draft; never treat reading this document as an actual acceptance.
export type CommercialContractSection = Readonly<{
  id: string;
  title: string;
  paragraphs: readonly string[];
}>;

export const commercialContractSections: readonly CommercialContractSection[] = [
  {
    id: "partes",
    title: "1. Identificação das partes",
    paragraphs: [
      "1.1. CONTRATADA: [OPERADOR A CONFIGURAR], com inscrição empresarial [NÃO CONFIGURADA], eventual responsável pela oferta da plataforma Athlyon. Nesta minuta, ATHLYON indica o software e não identifica uma pessoa jurídica contratante. Os dados cadastrais, endereço, representação e canais formais da CONTRATADA deverão constar do instrumento definitivo, após conferência dos registros oficiais.",
      "1.2. CONTRATANTE: pessoa jurídica responsável pela exploração de estabelecimento ou rede de estabelecimentos fitness, identificada na proposta e no cadastro de contratação por sua razão social, CNPJ, endereço da sede e unidades abrangidas, representante legal ou procurador com poderes suficientes e demais informações estritamente necessárias à validação. Cada pessoa jurídica contratante responde pelas obrigações assumidas em seu nome; a inclusão de outras empresas ou franquias depende de sua identificação e autorização expressa.",
      "1.3. O presente instrumento disciplina uma relação empresarial de licenciamento de software e prestação de serviços em nuvem. Não constitui sociedade, franquia, vínculo trabalhista, representação comercial, intermediação financeira ou transferência de direitos sobre o software."
    ],
  },
  {
    id: "objeto",
    title: "2. Objeto e escopo da contratação",
    paragraphs: [
      "2.1. A ATHLYON disponibilizará, durante a vigência contratual, acesso não exclusivo, temporário e oneroso, quando contratada a assinatura paga, aos módulos de gestão empresarial previstos na proposta aceita. Os módulos poderão compreender cadastro e relacionamento com alunos, planos e matrículas, contratos, financeiro, agenda, treinos, estoque, indicadores, gestão de usuários, integrações e controle lógico de acesso, observadas as funcionalidades efetivamente disponibilizadas e as condições técnicas de cada integração.",
      "2.2. O escopo vinculante, os estabelecimentos habilitados, as funcionalidades disponíveis e eventuais restrições serão discriminados na proposta comercial e na ordem de contratação. Módulos em desenvolvimento, serviços dependentes de homologação ou integrações não habilitadas não integram obrigação de entrega imediata. A ATHLYON não apresentará como operacionais recursos que ainda não estejam disponíveis.",
      "2.3. A CONTRATANTE mantém autonomia e responsabilidade pela administração de seus negócios, pela contratação de alunos, pela segurança física de suas instalações e pela adequação de suas decisões à legislação aplicável. A plataforma é instrumento de apoio administrativo e não substitui orientação jurídica, contábil, fiscal, médica, profissional de educação física ou de segurança."
    ],
  },
  {
    id: "periodo-experimental",
    title: "3. Período experimental gratuito",
    paragraphs: [
      "3.1. O cadastramento comercial será iniciado pela solicitação de adesão da pessoa jurídica, mediante formulário com seus dados empresariais, CNPJ, endereço, unidades, representação e informações de contato necessárias. A ATHLYON realizará triagem e validação manual da empresa e dos poderes de seu representante, mediante consulta a fontes legítimas e, quando necessário, solicitação de comprovação complementar. O envio do formulário não implica contratação, aprovação, provisionamento de conta, início de avaliação gratuita ou autorização de cobrança. A decisão será comunicada à solicitante após análise.",
      "3.2. Somente após aprovação manual do cadastro, confirmação da identidade e dos poderes de representação, conclusão do provisionamento da conta, aceite expresso e autenticado das condições de acesso experimental e validação do PDF integral efetivamente assinado eletronicamente pelo representante autorizado, conforme cláusula 16, a CONTRATANTE poderá ter direito ao período experimental definido no instrumento definitivo (7 dias apenas no exemplo de teste local), contados a partir da ativação verificável e disponibilização efetiva do acesso. A data e a hora de início e término deverão ser registradas e informadas à CONTRATANTE. Enquanto a validação cadastral, a assinatura, sua conferência ou a preparação da conta estiver pendente, o prazo não correrá.",
      "3.3. Durante o período experimental não serão devidas mensalidade, taxa de implantação ou remuneração variável pela utilização da plataforma. Eventuais despesas com equipamentos ou serviços de terceiros contratados separadamente não se confundem com o período gratuito, devendo ser informadas e autorizadas de modo independente.",
      "3.4. O aceite do período experimental é distinto da adesão ao plano pago. A CONTRATANTE poderá contratar antecipadamente a continuidade automática após o período experimental eventualmente contratado, exclusivamente mediante opção específica, livre, informada e expressamente assinada antes da ativação, com ciência do preço, das unidades, da remuneração variável, do momento da primeira cobrança, da periodicidade, das regras de cancelamento e do meio de pagamento. A cobrança automática dependerá também de mandato ou autorização de pagamento específica, válida e operacional junto a provedor habilitado. Não constitui adesão o simples cadastro, acesso, aceite da gratuidade, cadastro de pagamento ou decurso do prazo.",
      "3.5. Se a CONTRATANTE cancelar a continuidade até o término do período experimental, inclusive, não haverá conversão paga nem cobrança subsequente referente à assinatura. A ATHLYON deverá registrar o instante da solicitação e disponibilizar confirmação do cancelamento. Na ausência de contratação e autorização válidas, o acesso experimental poderá encerrar-se sem conversão, débito ou cobrança retroativa; a continuidade paga exigirá nova manifestação expressa e meio de pagamento autorizado. A CONTRATANTE poderá solicitar a exportação de seus dados conforme as disposições de encerramento, observadas as restrições legais e de segurança."
    ],
  },
  {
    id: "mensalidade",
    title: "4. Mensalidade por unidade e implantação",
    paragraphs: [
      "4.1. Preço e escopo de licenciamento, se houver oferta de serviço hospedado, deverão ser definidos e aprovados pelo operador antes da contratação. A proposta poderá prever cobrança por unidade. A licença de código aberto do projeto é independente de eventual serviço de hospedagem.",
      "4.2. Limites e critérios de enquadramento eventualmente adotados deverão estar definidos na proposta comercial específica, previamente apresentada e aceita. Nenhum limite desta minuta autoriza cobrança unilateral de valor não contratado. Critérios de apuração de alunos ativos, identificação única, planos compartilhados e incidência de alterações durante a competência deverão constar da ordem de contratação, sem contagem duplicada indevida.",
      "4.3. Condições e eventuais custos da implantação serão definidos antes de contratação. Equipamentos, catracas, leitores, instalação física, conectividade, serviços especiais de migração ou personalização e serviços prestados por terceiros não estão automaticamente incluídos e somente serão cobrados quando discriminados e expressamente contratados. A aquisição de equipamento não é automaticamente condição de contratação da licença, salvo requisito técnico devidamente informado para funcionalidade específica."
    ],
  },
  {
    id: "remuneracao-variavel",
    title: "5. Remuneração variável e critério de apuração",
    paragraphs: [
      "5.1. Remuneração variável não está definida nesta minuta e não pode ser cobrada por padrão. Caso um operador venha a oferecer modelo com remuneração variável, deverão ser aprovados previamente a legalidade, a base, as faixas, as alíquotas, a periodicidade e o CNPJ abrangido.",
      "5.2. A alíquota correspondente à faixa do faturamento bruto mensal incide uma única vez sobre a base líquida elegível daquele CNPJ, e não sobre cada faixa progressivamente, nem sobre o bruto integral. A base líquida corresponde ao faturamento bruto abrangido pela contratação, deduzidos os tributos incidentes sobre as receitas, os estornos/reembolsos efetivamente realizados e os descontos efetivamente concedidos, desde que documentados e ainda não incorporados como redução dos valores de origem. Nenhuma dedução ou receita poderá ser computada mais de uma vez. Se as deduções elegíveis igualarem ou superarem o bruto, a base líquida do período será zero; não se cria remuneração negativa.",
      "5.3. A consolidação observará cada CNPJ contratante. Receitas de unidades pertencentes ao mesmo CNPJ compõem uma única apuração, sem duplicar valores de pagamentos, vendas ou transferências internas. Empresas distintas não serão agregadas automaticamente, inclusive quando pertencentes à mesma rede. A ordem comercial definirá o alcance exato das receitas elegíveis, o regime de competência e a apuração de dados de mais de uma unidade, de forma verificável.",
      "5.4. O período experimental e períodos anteriores ao início da assinatura paga não gerarão remuneração variável. A apuração de competências parciais no início ou término da assinatura deverá ser explicitada antes da contratação, vedada cobrança retroativa ao período gratuito. Estornos ou ajustes posteriores deverão ser evidenciados em demonstrativo de ajuste, sem repetição de deduções ou cobrança em duplicidade.",
      "5.5. A remuneração variável somente será exigível após apuração documentada da competência mensal e não será presumida como desconto antecipado em cada operação. A CONTRATANTE receberá demonstrativo de apuração com competência, CNPJ, faturamento bruto, deduções elegíveis discriminadas, base líquida, alíquota e valor resultante. A CONTRATANTE fornecerá informações fidedignas, podendo solicitar esclarecimentos, contestar divergências e apresentar comprovantes. A apuração não autoriza acesso indiscriminado da ATHLYON às contas bancárias, sistemas fiscais ou informações de terceiros. Divergências serão tratadas pelos canais formais, preservando-se os valores incontroversos e os mecanismos legais de revisão."
    ],
  },
  {
    id: "pagamento",
    title: "6. Faturamento, pagamento e renovação",
    paragraphs: [
      "6.1. A adesão paga deverá ser precedida de apresentação resumida e completa das condições comerciais, incluindo o método de cobrança autorizado, vencimentos, competência, valores de licença, critérios da remuneração variável, tributos aplicáveis e eventual renovação. A ATHLYON fornecerá os documentos de cobrança e fiscais exigíveis de acordo com a legislação.",
      "6.2. Qualquer cobrança recorrente por cartão, Pix Automático ou outro meio dependerá de autorização específica e do funcionamento de provedor habilitado. Havendo opção de continuidade expressamente assinada antes da avaliação, mandato de cobrança válido e ausência de cancelamento até o término do prazo gratuito, a assinatura paga e a primeira mensalidade poderão iniciar-se somente após o período experimental contratado, conforme a data e condições previamente informadas. Não haverá débito, reserva de valor, cobrança de mensalidade ou remuneração variável pela utilização durante o teste. A confirmação financeira será baseada em registro verificável, não apenas na aparência da página de pagamento. A recorrência poderá ser interrompida por cancelamento nos termos contratados.",
      "6.3. O atraso ou inadimplemento poderá justificar medidas contratuais proporcionais, precedidas de comunicação e possibilidade de regularização ou contestação, observadas as normas aplicáveis e a preservação do acesso seguro aos dados. Encargos, prazos de cura e eventual suspensão deverão estar previamente definidos no instrumento comercial; não serão exigidos encargos não contratados ou contrários à lei. Nenhuma suspensão de software poderá comprometer uma saída de emergência ou a integridade física de pessoas.",
      "6.4. Alterações de preço, escopo ou regras de apuração serão comunicadas previamente e dependerão das bases contratuais e legais aplicáveis. Não modificarão retroativamente competências encerradas. Alterações materiais que dependam de nova autorização serão submetidas a aceite específico.",
      "6.5. Eventual dedução direta na fonte pagadora, seja por meio de recebíveis ou de outro mecanismo financeiro a ser especificado na contratação, somente ocorrerá se expressamente autorizada pela CONTRATANTE em instrumento próprio, compatível com as regras aplicáveis e efetivamente suportada e homologada pelo provedor financeiro. A ordem comercial deverá identificar a fonte, a titularidade, a modalidade, os valores ou forma de apuração, a periodicidade, o limite e a revogação da autorização. Não se presume acesso a recebíveis ou valores de alunos pela mera adesão ao software. A remuneração variável, se devida, será deduzida exclusivamente após apuração mensal da cláusula 5, com demonstrativo e conciliação dos valores já pagos, vedadas retenção não autorizada, cobrança duplicada ou dedução sobre o período gratuito. Na falta de modalidade autorizada e disponível, não haverá dedução direta."
    ],
  },
  {
    id: "deveres-athlyon",
    title: "7. Direitos e obrigações da ATHLYON",
    paragraphs: [
      "7.1. Constituem obrigações da ATHLYON: disponibilizar os serviços contratados conforme sua descrição, prestar informações claras sobre requisitos e indisponibilidades, manter mecanismos de autenticação e autorização compatíveis com o risco, adotar medidas técnicas e administrativas apropriadas de segurança, manter canais de suporte e registrar solicitações operacionais relevantes.",
      "7.2. A ATHLYON deverá tratar informações da CONTRATANTE de forma confidencial, limitar o acesso de sua equipe ao necessário e autorizado, colaborar na investigação de incidentes e aplicar procedimentos de proteção, recuperação e continuidade compatíveis com o serviço contratado. A ATHLYON responderá pelas obrigações que efetivamente assumir, incluindo o adequado funcionamento do software nos termos aplicáveis da Lei nº 9.609/1998.",
      "7.3. A ATHLYON poderá evoluir a plataforma, corrigir falhas e atualizar componentes técnicos, respeitando o objeto contratado, a segurança, a transparência e a legislação. Poderá restringir atividades comprovadamente ilícitas ou comprometedoras da segurança, com comunicação e preservação de direitos quando compatíveis com a urgência do incidente."
    ],
  },
  {
    id: "deveres-contratante",
    title: "8. Direitos e obrigações da CONTRATANTE",
    paragraphs: [
      "8.1. A CONTRATANTE poderá utilizar os serviços dentro do escopo contratado, obter informações sobre faturamento, solicitar suporte, administrar os acessos devidamente autorizados, consultar e exportar seus dados conforme este instrumento, solicitar correção de divergências e exercer os direitos contratuais e legais aplicáveis.",
      "8.2. Constituem suas obrigações: cadastrar informações lícitas, exatas e atualizadas; designar administradores autorizados; revisar permissões por função e unidade; proteger credenciais; comunicar suspeitas de uso indevido; manter infraestrutura local adequada; observar direitos de alunos e funcionários; cumprir as obrigações financeiras e fiscais assumidas; assegurar legitimidade de documentos, imagens, comunicações e dados inseridos.",
      "8.3. É vedado disponibilizar credenciais pessoais a terceiros não autorizados, utilizar o sistema para fraude, assédio, comunicações ilícitas ou atividades que comprometam a integridade da plataforma, contornar restrições de acesso, extrair dados sem autorização ou infringir direitos de propriedade intelectual. A CONTRATANTE não poderá oferecer, sublicenciar ou revender a plataforma a outras entidades sem autorização expressa.",
      "8.4. A CONTRATANTE é responsável pelos contratos com seus alunos, preços, modalidades, encargos, cancelamentos, políticas de acesso e obrigações consumeristas próprias. As funcionalidades de controle lógico de acesso não devem ser utilizadas em desacordo com normas de segurança física, acessibilidade e proteção de dados."
    ],
  },
  {
    id: "terceiros",
    title: "9. Integrações, pagamentos e equipamentos de terceiros",
    paragraphs: [
      "9.1. Integrações com adquirentes, instituições de pagamento, plataformas de benefícios, equipamentos, fornecedores e serviços externos dependem de contratação, autorização, compatibilidade e homologação aplicáveis. A contratação da ATHLYON não implica aceitação automática da CONTRATANTE por qualquer parceiro, disponibilidade universal de equipamento ou adesão aos termos de terceiro.",
      "9.2. A ATHLYON não recebe, guarda ou custodia recursos pagos por alunos em nome da CONTRATANTE, nem mantém conta de pagamento, intermedeia a liquidação ou garante aprovação de transações. A cobrança e liquidação dos pagamentos de alunos serão executadas pelos provedores financeiros habilitados nos termos de sua relação com a CONTRATANTE. Valores da licença de software da própria ATHLYON são distintos de pagamentos dos alunos. Eventual dedução autorizada na fonte deverá ser executada pelo provedor habilitado, conforme cláusula 6.5, sem transferência de custódia de recursos dos alunos à ATHLYON.",
      "9.3. Taxas, antecipações, estornos, chargebacks, repasses, prazos de liquidação e manutenção física dos equipamentos obedecem aos instrumentos próprios dos prestadores, salvo obrigação específica assumida pela ATHLYON. A ATHLYON responderá por seus atos e falhas de integração que lhe sejam imputáveis, não por uma indisponibilidade exclusivamente atribuível a terceiros, sem prejuízo das responsabilidades legais aplicáveis.",
      "9.4. Eventuais integrações de catraca, biometria, reconhecimento facial e acesso não substituem controle humano ou procedimentos de contingência. A CONTRATANTE deverá preservar meios alternativos legítimos de identificação e saída segura. O tratamento de biometria, dados de saúde e dados de menores depende de avaliação específica de necessidade, base legal, salvaguardas e definição de responsabilidades."
    ],
  },
  {
    id: "disponibilidade",
    title: "10. Disponibilidade e suporte",
    paragraphs: [
      "10.1. A ATHLYON informará o estado dos serviços e os canais oficiais de suporte. Manutenções programadas serão comunicadas com antecedência razoável quando possível; emergências de segurança poderão exigir intervenções imediatas. Incidentes relevantes serão acompanhados e comunicados de maneira proporcional a seu impacto.",
      "10.2. Os níveis de serviço, horários de atendimento, prazos de resposta, objetivos de recuperação, rotinas de backup e eventuais compensações serão definidos em anexo de serviço aprovado antes da contratação definitiva. O presente instrumento não anuncia percentuais de disponibilidade, prazos de resposta ou de recuperação específicos ainda não estabelecidos ou tecnicamente comprovados.",
      "10.3. A eventual indisponibilidade não elimina a obrigação de cooperação, mitigação e correção pela parte responsável. A prestação do serviço não constitui garantia de desempenho financeiro, crescimento da receita ou ausência absoluta de interrupções. As obrigações legais relativas à qualidade e continuidade permanecem preservadas."
    ],
  },
  {
    id: "privacidade",
    title: "11. Proteção de dados, confidencialidade e acordo de tratamento",
    paragraphs: [
      "11.1. As partes observarão a Lei nº 13.709/2018 (LGPD) e as normas aplicáveis. Para os dados pessoais de alunos, responsáveis, funcionários e outros titulares tratados pela plataforma segundo as finalidades e instruções legítimas da CONTRATANTE, esta atuará, em regra, como controladora, e a ATHLYON como operadora. A ATHLYON poderá atuar como controladora independente para finalidades próprias estritamente necessárias e legítimas, como gestão da contratação, faturamento de sua licença, segurança e obrigações legais, conforme a efetiva determinação das finalidades e dos meios do tratamento.",
      "11.2. O tratamento como operadora deverá limitar-se às operações necessárias à prestação dos serviços, às instruções lícitas documentadas, ao prazo e às categorias de dados descritos no anexo de tratamento (DPA). A ATHLYON informará a CONTRATANTE quando identificar instrução incompatível com a legislação e cooperará, na medida de seu papel, com solicitações de titulares, avaliação de risco, correção de dados, registros de tratamento, auditorias razoáveis e cumprimento de obrigações legais.",
      "11.3. A CONTRATANTE estabelecerá bases legais, finalidades, transparência e procedimentos de atendimento aos titulares para os tratamentos sob sua responsabilidade, inclusive para dados sensíveis, biométricos, de saúde e de crianças e adolescentes. Não se presume consentimento válido pela simples assinatura deste contrato nem se autoriza tratamento excessivo. A ATHLYON não utilizará dados operacionais da CONTRATANTE para fins próprios incompatíveis com o serviço sem base legal e as informações e autorizações cabíveis.",
      "11.4. As partes implementarão controles de acesso proporcionais, gestão de credenciais, segregação entre empresas, registro de operações relevantes, proteção dos dados em trânsito e armazenamento conforme aplicável, confidencialidade da equipe e procedimentos de resposta a incidentes. A contratação de suboperadores exigirá os controles e deveres de segurança e confidencialidade pertinentes; categorias de suboperadores, localização, eventuais transferências internacionais e mecanismos de informação e oposição serão tratados no DPA definitivo.",
      "11.5. A ATHLYON, quando operadora, comunicará à CONTRATANTE, sem demora injustificada, incidentes de que tenha ciência que afetem os dados tratados em seu nome, fornecendo informações disponíveis para investigação, contenção, avaliação de risco e cumprimento dos prazos legais. Cada controladora realizará as comunicações exigíveis à ANPD e aos titulares segundo sua competência e a regulamentação aplicável. Não se dispensa dever de comunicação por este instrumento.",
      "11.6. Informações comerciais, financeiras, operacionais, técnicas e cadastrais confidenciais serão usadas apenas para as finalidades autorizadas, com acesso restrito. O dever de confidencialidade permanece após a extinção contratual, ressalvadas divulgação obrigatória por lei ou autoridade competente e demais hipóteses legalmente admitidas."
    ],
  },
  {
    id: "dados",
    title: "12. Dados, exportação e encerramento do tratamento",
    paragraphs: [
      "12.1. A contratação não transfere à ATHLYON a titularidade dos registros empresariais da CONTRATANTE nem limita os direitos dos titulares de dados pessoais. A CONTRATANTE conserva o direito de obter seus registros no escopo autorizado, em formato estruturado e utilizável, observados os direitos de terceiros, as limitações técnicas transparentes e as exigências legais.",
      "12.2. O procedimento de exportação, formatos, identificação dos registros e prazo para solicitação, inclusive após o término do contrato, serão informados antes da assinatura paga. A ATHLYON deverá fornecer meios razoáveis de recuperação dos dados que sejam exportáveis durante a vigência e a janela de transição contratada, não condicionando o atendimento de direitos dos titulares a pagamento indevido ou a renúncia contratual.",
      "12.3. Encerrado o tratamento, os dados deverão ser devolvidos, eliminados ou anonimizados segundo a finalidade, as instruções lícitas, o DPA e a legislação. A retenção excepcional por obrigação legal, exercício regular de direitos ou outra base legítima será limitada ao necessário, com acesso restrito e prazo definido. O término da assinatura não implica eliminação instantânea indiscriminada nem retenção indefinida."
    ],
  },
  {
    id: "propriedade-intelectual",
    title: "13. Licença e propriedade intelectual",
    paragraphs: [
      "13.1. A licença de uso da plataforma é limitada ao propósito, às unidades, ao prazo e ao escopo contratados, sem cessão de titularidade sobre código-fonte, arquitetura, marcas, documentação, interfaces ou componentes da ATHLYON. O regime de licenciamento observará a Lei nº 9.609/1998 e demais normas aplicáveis. Componentes de terceiros seguem suas respectivas licenças.",
      "13.2. A CONTRATANTE permanece titular ou legítima licenciada dos elementos de sua identidade visual, conteúdos e materiais próprios, concedendo à ATHLYON apenas a autorização necessária à prestação do serviço. O uso de nome, marca ou depoimento da CONTRATANTE em publicidade dependerá de autorização específica.",
      "13.3. O encerramento da licença implica cessação do direito de acesso operacional ao software, preservados os direitos de exportação, retenção legal, confidencialidade, suporte de transição contratualmente previsto e obrigações remanescentes."
    ],
  },
  {
    id: "vigencia",
    title: "14. Vigência, cancelamento e rescisão",
    paragraphs: [
      "14.1. O período gratuito rege-se pela cláusula 3. A assinatura paga somente entra em vigor na data expressamente contratada, após o período gratuito e sem cobrança retroativa. A continuidade automática depende de opção assinada e autorização de cobrança válidas e não ocorrerá se for cancelada até o término da avaliação. Prazo, competência de cobrança e eventual renovação serão especificados na ordem de contratação, sem adesão tácita a condições comerciais novas.",
      "14.2. A CONTRATANTE poderá solicitar cancelamento por canal formal, receber confirmação da solicitação e conhecer seus efeitos sobre o acesso, a cobrança futura e a exportação dos dados. A ATHLYON deverá disponibilizar procedimento compreensível, sem barreiras desproporcionais. O marco de encerramento e eventual apuração proporcional serão definidos previamente no instrumento definitivo, respeitadas as regras de faturamento e os direitos legalmente aplicáveis.",
      "14.3. Qualquer parte poderá promover rescisão por descumprimento contratual relevante, observadas as comunicações, oportunidade de regularização quando cabível e consequências previstas no contrato e na lei. A rescisão não exime obrigações líquidas e exigíveis validamente constituídas nem autoriza cobranças referentes a períodos não contratados. Não se estabelece multa de fidelidade ou rescisão não aprovada em condição comercial expressa.",
      "14.4. No término, a ATHLYON cessará renovações e cobranças futuras não devidas, preservará registros necessários à prestação de contas e observará o procedimento de entrega ou exportação de dados e retenção legal. Obrigações de confidencialidade, responsabilidade e proteção de dados subsistirão no que forem aplicáveis."
    ],
  },
  {
    id: "responsabilidade",
    title: "15. Responsabilidade, equilíbrio contratual e solução de controvérsias",
    paragraphs: [
      "15.1. Cada parte responderá pelo inadimplemento de suas obrigações e pelos danos imputáveis à sua atuação, nos termos da legislação aplicável. A alocação de riscos deverá refletir as responsabilidades efetivas, sem exclusão automática de responsabilidade por dolo, culpa grave, infração de direitos de titulares, violação de confidencialidade ou outras hipóteses em que a lei vede limitação.",
      "15.2. A ATHLYON não assegura resultados comerciais, lucratividade, ausência de ilícitos de terceiros ou desempenho de equipamentos fora do escopo contratado. A CONTRATANTE permanece responsável pelas decisões de sua operação. Tais disposições não afastam deveres próprios de segurança, qualidade, informação, correção ou indenização legalmente exigíveis.",
      "15.3. As partes buscarão solução de boa-fé para divergências comerciais e técnicas por meio de registro formal, esclarecimento e negociação, sem prejuízo das medidas administrativas e judiciais cabíveis. A legislação brasileira será aplicável. Foro ou método alternativo específico dependerá da pactuação definitiva e dos limites de competência e proteção previstos em lei.",
      "15.4. A caracterização empresarial da contratação não afasta, por si só, normas cogentes. O Código de Defesa do Consumidor e demais normas protetivas serão observados sempre que incidentes, inclusive os direitos de informação, revisão, arrependimento e cancelamento quando legalmente aplicáveis. O período experimental contratual de sete dias é autônomo e não substitui eventual prazo legal de arrependimento."
    ],
  },
  {
    id: "assinatura",
    title: "16. Contratação eletrônica, prova e integridade",
    paragraphs: [
      "16.1. As partes reconhecem a possibilidade de formalização eletrônica de negócios jurídicos, observados os requisitos de validade do artigo 104 e a regra geral de liberdade de forma do artigo 107 do Código Civil, bem como o artigo 10, § 2º, da Medida Provisória nº 2.200-2/2001, relativa a meios de comprovação de autoria e integridade admitidos pelas partes ou aceitos pela pessoa a quem o documento é oposto. A utilização de formato eletrônico não dispensa capacidade, poderes de representação, manifestação livre e informada, objeto lícito e efetiva possibilidade de comprovação.",
      "16.2. Após validação empresarial, o aceite deverá ocorrer em ambiente autenticado, com manifestação expressa e assinatura eletrônica avançada do documento PDF integral por sócio ou administrador com poderes suficientes para obrigar a CONTRATANTE. Poderá assinar um único titular quando os atos constitutivos ou a procuração válida permitirem representação individual; quando exigida representação conjunta, todas as assinaturas necessárias deverão ser obtidas. A ATHLYON verificará identidade e poderes de representação. A apresentação prévia da versão integral, ordem comercial, anexos e condições financeiras é indispensável. O aceite experimental será distinto da opção de continuidade paga e da autorização de cobrança recorrente, se escolhidas. A ausência de manifestação, acesso isolado à página ou caixa de seleção previamente marcada não comprovará aceite.",
      "16.3. Para a assinatura eletrônica avançada GOV.BR, a CONTRATANTE deverá baixar a versão definitiva do PDF, assiná-la pessoalmente no serviço oficial de assinatura eletrônica, utilizando conta GOV.BR prata ou ouro, e enviar à ATHLYON o arquivo digital original assinado, sem impressão, conversão ou alteração posterior. A ATHLYON não solicitará nem coletará senhas, códigos, tokens, credenciais ou acesso à conta GOV.BR. O arquivo assinado será submetido à conferência de autoria e integridade mediante serviço oficial VALIDAR do Instituto Nacional de Tecnologia da Informação (ITI), com verificação independente de correspondência à versão integral emitida pela ATHLYON, identificação da pessoa signatária e poderes de representação. A ativação experimental depende do resultado satisfatório dessas verificações; assinatura inválida, documento divergente ou poderes insuficientes impedem a ativação. O serviço de validação não atesta os poderes de representação, não aprova o conteúdo contratual e não substitui a avaliação jurídica.",
      "16.4. A evidência eletrônica deverá vincular cada representante autenticado, empresa representada, escopo, versão e conteúdo exatos do documento, hash do original emitido e do arquivo assinado, identificador do ato, data e hora, manifestação expressa, resultado da validação e registro da conferência de autoria e poderes. Rubricas, quando exigidas, deverão estar vinculadas à versão e ao conjunto de páginas efetivamente apresentados. A ATHLYON disponibilizará cópia do instrumento assinado à CONTRATANTE e adotará controles de integridade, acesso restrito e retenção compatíveis com a legislação. A opção de assinatura GOV.BR não implica integração própria com a API oficial, credenciamento, homologação ou garantia automática de validade ou exequibilidade do contrato.",
      "16.5. A versão definitiva incluirá as partes qualificadas, a proposta aceita, condições de cobrança, política de privacidade, DPA e anexos pertinentes. Não se considerará celebrado contrato definitivo antes da efetiva verificação das condições de contratação e do registro válido de aceite."
    ],
  },
];

export const commercialContract = {
  title: "Contrato de Licenciamento de Software e Prestação de Serviços",
  subtitle: "Athlyon • Gestão fitness empresarial | Condições comerciais B2B",
  version: "Minuta para revisão",
  status: "Modelo não aprovado, revisão jurídica e comercial obrigatória",
  provider: {
    legalName: "[OPERADOR A CONFIGURAR]",
    cnpj: "[CNPJ NÃO CONFIGURADO]",
    product: "Athlyon",
    verification: "Modelo de código aberto; nenhuma pessoa jurídica identificada. Configuração e revisão jurídica obrigatórias antes de qualquer oferta.",
  },
  summary: {
    trialDays: 7,
    trialLabel: "Exemplo local de 7 dias; duração da futura oferta a definir",
    monthlyFee: "Não definido",
    billingUnit: "Conforme escopo e proposta aprovada",
    activeStudentLimitPerUnit: null,
    setupFee: "Não definido",
    aboveLimit: "Capacidade e limites a definir",
    optIn: "Continuidade automática somente se expressamente contratada e autorizada, sem cancelamento até o fim do teste",
    variableFee: "Remuneração variável não configurada; nenhuma cobrança autorizada",
  },
  sections: commercialContractSections,
  acceptanceEnabled: false,
  acceptance: "O aceite formal será disponibilizado somente após revisão jurídica, aprovação manual do cadastro empresarial, confirmação da identidade e dos poderes do representante, preparação da conta, assinatura GOV.BR do PDF original e validação de autoria, integridade, correspondência e poderes de representação. A leitura desta minuta não inicia assinatura, avaliação gratuita ou cobrança.",
} as const;
