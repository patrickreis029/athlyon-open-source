# Endpoints do spike HTTP local
Exclusivamente dados sintéticos. Use `npm run demo` em máquina local para iniciar em 127.0.0.1:8787. Não é API autorizada para uso em academia, não conectar sistemas reais. A fixture usa rótulo de tenant demo-a/demo-b; não é autenticação real. Veja demo-server.test.mjs para os cenários HTTP executados automaticamente.

- GET /demo/enrollment: matrícula e situação financeira/direito de acesso na fixture.
- POST /demo/payment-events: evento de pagamento simulado, tipos pendente/confirmado/estorno em lista permitida.
- POST /demo/decisions: consulta de decisão sintética; GET /demo/decisions para estado de uma decisão.
- POST /demo/passages: registro de passagem fictícia separado de decisão, não aciona equipamento.
Os nomes, campos e estados são declarados na implementação do spike; **não** utilizar esse prefixo ou rótulo de tenant como contrato oficial. A futura API v1 documentada é distinta. Todos os registros em memória e descartados ao encerrar; nenhum número de cartão, senha ou dado real deve entrar na fixture.
