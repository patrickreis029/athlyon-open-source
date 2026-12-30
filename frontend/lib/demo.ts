export type Role="gestor"|"recepcao"|"financeiro"|"comercial"|"professor"|"aluno"|"admin";
export type Page="home"|"alunos"|"matricula"|"agenda"|"financeiro"|"crm"|"estoque"|"acesso"|"config"|"conciliacao"|"treinos"|"empresas"|"status"|"equipe"|"integracoes"|"planos"|"operacoes"|"portabilidade"|"beneficios"|"iot"|"privacidade"|"incidentes"|"governanca"|"merchantpay";
export type Unit="Centro"|"Jardins"|"Rede";
export type CatalogPlan={id:string;version:number;name:string;priceMinor:number;period:string;status:string;contractType:string;maxEnrollments:number|null;seatsAvailable?:number|null;entryLimit:number|null;entryPeriod:string|null;scheduleDays:number[];scheduleStart:string|null;scheduleEnd:string|null};
export type Draft={name:string;email:string;unit:Exclude<Unit,"Rede">;plan:number;selectedPlan?:CatalogPlan;terms:boolean;fingerprintPreference?:boolean;facePreference?:boolean;method:"Pix"|"Cartão"};
export type Student=Draft & {status:"pending"|"confirmed";server?:import("./local-api").ApiState};
export const roles:Record<Role,string>={gestor:"Gestor",recepcao:"Recepção",financeiro:"Financeiro",comercial:"Comercial",professor:"Professor / personal",aluno:"Aluno / responsável",admin:"Admin Athlyon"};
export const navs:Record<Role,[Page,string][]> = {
gestor:[["home","Visão geral"],["alunos","Alunos"],["planos","Planos e contratos"],["agenda","Agenda"],["treinos","Treinos e avaliações"],["financeiro","Financeiro"],["merchantpay","Central de pagamentos"],["crm","Comercial"],["estoque","Estoque e PDV"],["acesso","Acessos"],["iot","Dispositivos (demonstração)"],["operacoes","Indicadores e dados"],["portabilidade","Portabilidade"],["equipe","Equipe"],["integracoes","Integrações"],["beneficios","Benefícios corporativos"],["privacidade","Privacidade e LGPD"],["governanca","Inventário de dados"],["incidentes","Incidentes de segurança"],["config","Configurações"]],
recepcao:[["home","Visão geral"],["alunos","Alunos"],["matricula","Nova matrícula"],["agenda","Agenda"],["acesso","Acessos"]],
financeiro:[["home","Visão geral"],["financeiro","Financeiro"],["conciliacao","Conciliação"]],
comercial:[["home","Visão geral"],["crm","Funil comercial"]],professor:[["home","Visão geral"],["treinos","Treinos"],["agenda","Agenda"]],
aluno:[["home","Início"],["treinos","Meu treino"],["agenda","Minhas aulas"],["acesso","Meu acesso"],["financeiro","Meus pagamentos"]],
admin:[["home","Plataforma SaaS"]]};
export const plans=[{name:"Essencial",price:99.9,description:"Musculação · unidade contratada"},{name:"Completo",price:149.9,description:"Musculação e aulas · unidade contratada"},{name:"Rede",price:189.9,description:"Amostra de plano rede · direito testado na unidade contratada"}];
export const blank=(unit:Unit):Draft=>({name:"",email:"",unit:unit==="Rede"?"Centro":unit,plan:0,terms:false,method:"Pix"});
export const fixture:Student={name:"Aluno Exemplo A",email:"",unit:"Centro",plan:1,terms:true,method:"Pix",status:"confirmed"};
export const students=[fixture,{...fixture,name:"Aluno Exemplo B",plan:0,status:"pending" as const},{...fixture,name:"Aluno Exemplo C",unit:"Jardins" as const}];
export const money=(n:number)=>n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});

export const periods:Record<string,string>={monthly:"Mensal",quarterly:"Trimestral",semiannual:"Semestral",annual:"Anual",daily:"Diária",pack:"Pacote",custom:"Personalizado"};
export const planFor=(d:Draft)=>d.selectedPlan?{name:d.selectedPlan.name,price:d.selectedPlan.priceMinor/100,description:periods[d.selectedPlan.period]??d.selectedPlan.period}:plans[d.plan];
export const validPlan=(p:CatalogPlan)=>p.status==="active"&&["monthly","quarterly","semiannual","annual","daily"].includes(p.period)&&(p.seatsAvailable==null||p.seatsAvailable>0);
