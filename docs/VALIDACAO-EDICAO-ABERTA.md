# Validação da edição aberta — 30/12/2026

## O que foi testado
- Dependências instaladas de forma limpa com os lockfiles e Node.js 24+, sem nenhum banco remoto ou provedor configurado.
- `npm run verify:local`: TypeScript backend / frontend, **202 testes aprovados, zero falhas**, build e smoke do ambiente técnico isolado PASS. Esse teste usa exclusivamente fixtures locais, sem cadastro real, pagamento, assinatura, hardware ou e-mail externo.
- PostgreSQL 17.12 nativo: pacotes oficiais Debian com metadados assinados e checksums verificados, instalação temporária sem privilégios elevados. 47 migrações aplicadas, nenhum replay adicional; rollback, escopo, roles e revogação validados. Backup/restore para segundo cluster descartável: dados e ACLs preservados, 251 políticas RLS, 129 rotinas; senha e credenciais externas excluídas. Teste de inventário concorrente em duas sessões, uma aceita e outra bloqueada por versão obsoleta.
- Testes de compatibilidade da edição pública: checksums das migrações revisados para instalação **nova**, não misturar com instalação anterior.
- Contrato de serviço contém apenas campos genéricos não configurados; condições comerciais de exemplo são exclusivamente sintéticas. A licença MIT permite reutilizar o código; não concede direitos a marcas, integrações, serviços externos ou dados de terceiros.

## O que não foi comprovado
Nenhum sandbox de parceiro, credencial real, cadastro de academia, acesso a equipamento, assinatura GOV.BR, cobrança, repasse, envio de e-mail, hospedagem comercial, disponibilidade, volume de tráfego ou garantia regulatória foi homologado. O sistema **não é produção pronta**. A execução em ambiente real exige o roteiro do README e [guia de integrações](INTEGRACOES-E-HOMOLOGACAO.md).

Rode novamente os testes após qualquer mudança. Todos os dados de teste e backups descartáveis devem permanecer fora do Git e fora de instalações operacionais.
