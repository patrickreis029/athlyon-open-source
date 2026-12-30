"use client";
import {useEffect,useState} from "react";
import {Menu,PanelLeftClose,Search,ChevronDown} from "lucide-react";
import {Role,Page,Unit,Draft,Student,roles,navs,blank,planFor,students,fixture,money} from "../lib/demo";
import {Logo,icons,Btn,Badge,Heading,Panel,Note,Table,Plus,ShieldCheck} from "../components/ui";
import Enrollment from "../components/Enrollment";
import AgendaWorkspace from "../components/AgendaWorkspace";
import TrainingWorkspace from "../components/TrainingWorkspace";
import CrmWorkspace from "../components/CrmWorkspace";
import InventoryWorkspace from "../components/InventoryWorkspace";
import FinanceWorkspace from "../components/FinanceWorkspace";
import MerchantPaymentsWorkspace from "../components/MerchantPaymentsWorkspace";
import OperationsWorkspace from "../components/OperationsWorkspace";
import PlatformAdminWorkspace from "../components/PlatformAdminWorkspace";
import PortabilityWorkspace from "../components/PortabilityWorkspace";
import PrivacyWorkspace from "../components/PrivacyWorkspace";
import PrivacyIncidentsWorkspace from "../components/PrivacyIncidentsWorkspace";
import DataGovernanceWorkspace from "../components/DataGovernanceWorkspace";
import Dashboard from "../components/Dashboard";
import NetworkDashboard from "../components/NetworkDashboard";
import TeamAccess from "../components/TeamAccess";
import IntegrationsHub from "../components/IntegrationsHub";
import BenefitsWorkspace from "../components/BenefitsWorkspace";
import IotWorkspace from "../components/IotWorkspace";
import StudentManagement from "../components/StudentManagement";
import ContractPlans from "../components/ContractPlans";
import {hasRight,refreshStudent} from "../lib/local-api";
export default function DemoShell({portalRole,hostedPreview=false}:{hostedPreview?:boolean;portalRole?:"aluno"|"professor"|"gestor"}){const [role,setRole]=useState<Role>(portalRole??"gestor"),[page,setPage]=useState<Page>("home"),[unit,setUnit]=useState<Unit>("Centro"),[theme,setTheme]=useState<"light"|"dark"|"system">("dark"),[menu,setMenu]=useState(false),[draft,setDraft]=useState<Draft>(blank("Centro")),[record,setRecord]=useState<Student|null>(null),[step,setStep]=useState(0),[booked,setBooked]=useState(false),[search,setSearch]=useState(""),[filter,setFilter]=useState("Todos");const [accessFresh,setAccessFresh]=useState(false),[accessError,setAccessError]=useState(false);
const [moduleQuery,setModuleQuery]=useState("");
const [collapsedGroups,setCollapsedGroups]=useState<string[]>([]);
const groups:Array<{title:string;pages:Page[]}>= [
 {title:"Espaço de trabalho",pages:["home","alunos","matricula","planos","agenda","treinos"]},
 {title:"Operação",pages:["financeiro","merchantpay","conciliacao","crm","estoque","acesso","iot"]},
 {title:"Gestão",pages:["operacoes","portabilidade","equipe","integracoes","beneficios","privacidade","governanca","incidentes","config","empresas","status"]}
];
const simplify=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const normalizedQuery=simplify(moduleQuery.trim());
const filteredNav=navs[role].filter(([,label])=>simplify(label).includes(normalizedQuery));
const activeId=record?.server?.enrollmentId;
const refreshed=record&&record.server&&!accessFresh?{...record,server:{...record.server,effectiveAllowed:false}}:record;
const a=refreshed??fixture;
useEffect(()=>{if(!activeId||!(role==="aluno"||page==="acesso"))return;let active=true;setAccessFresh(false);setAccessError(false);const snapshot=record;if(snapshot)refreshStudent(snapshot).then(updated=>{if(active){setRecord(updated);setAccessFresh(true)}}).catch(()=>{if(active)setAccessError(true)});return()=>{active=false}},[activeId,page,role]);
useEffect(()=>{const sync=()=>{let t=document.documentElement.dataset.theme;try{t=localStorage.getItem("athlyon-theme")??t}catch{}if(t==="dark"||t==="system"||t==="light"){document.documentElement.dataset.theme=t;setTheme(t)}};sync();window.addEventListener("storage",sync);return()=>window.removeEventListener("storage",sync)},[]);
function changeTheme(t:"light"|"dark"|"system"){setTheme(t);document.documentElement.dataset.theme=t;try{localStorage.setItem("athlyon-theme",t)}catch{}}
function navigate(p:Page){if(p!==page)setAccessFresh(false);setPage(p);setMenu(false);setModuleQuery("");window.scrollTo(0,0)}
function start(){if(!portalRole)setRole("recepcao");setDraft(blank(unit));setStep(0);setBooked(false);navigate("matricula")}
function resume(){if(record?.status==="pending"){setDraft(record);setStep(3);navigate("matricula")}}
function changeRole(r:Role){setRole(r);if(r!=="gestor"&&unit==="Rede")setUnit("Centro");navigate("home")}
function reset(){setRole(portalRole??"gestor");setUnit("Centro");setRecord(null);setDraft(blank("Centro"));setBooked(false);setFilter("Todos");setSearch("");navigate("home")}
function body(){if(role==="gestor"&&unit==="Rede"&&!["home","financeiro","operacoes"].includes(page))return <><Heading title={navs[role].find(([id])=>id===page)?.[1]??"Área de trabalho"} sub="Selecione a unidade para operar"/><Panel title="Escolha uma unidade"><Note>Esta operação é individual. Nenhuma unidade será escolhida automaticamente.</Note><div className="actions"><Btn onClick={()=>setUnit("Centro")}>Centro</Btn><Btn variant="secondary" onClick={()=>setUnit("Jardins")}>Jardins</Btn></div></Panel></>;switch(page){
case "home":if(role==="admin")return <PlatformAdminWorkspace/>;if(role==="gestor"&&unit==="Rede")return <NetworkDashboard onUnit={setUnit}/>;return <Dashboard role={role} unit={unit} record={record} onNew={start} onNavigate={navigate} onResume={resume}/>;
case "matricula":return <Enrollment draft={draft} setDraft={setDraft} step={step} setStep={setStep} record={record} setRecord={setRecord} onNew={start} onCancel={()=>navigate("home")} onList={()=>navigate("alunos")}/>;
case "alunos":return <StudentManagement unit={unit} onNew={start} readOnly={role!=="gestor"}/>;
case "agenda":return <AgendaWorkspace key={role+":"+(role==="aluno"?a.unit:unit)} unit={role==="aluno"?a.unit:unit} role={role}/>;
case "acesso":{const ok=role==="aluno"?hasRight(a,a.unit):!!refreshed&&hasRight(refreshed,unit==="Rede"?refreshed.unit:unit);return <><Heading title={role==="aluno"?"Meu acesso":"Controle de acesso"} sub="Consulta simulada da autorização"/><Panel title="Direito de acesso"><div className={"access-result "+(ok?"success":"pending")}><ShieldCheck size={24}/><h2>{activeId&&!accessFresh&&!accessError?"Consultando direito de acesso…":ok?"Permitido (exemplo)":"Sem direito confirmado"}</h2><p>{role==="aluno"||record?a.name+" · "+(a.unit):"Crie uma matrícula de demonstração."}</p></div>{accessError&&<Note warning>Não foi possível consultar o direito atual. Acesso não confirmado.</Note>}<Note>Nenhuma passagem física, QR utilizável ou catraca foi acionada.</Note></Panel></>}
case "financeiro":{if(role==="gestor"&&unit==="Rede")return <NetworkDashboard key="finance-network" view="financeiro" onUnit={setUnit}/>;if(role!=="aluno")return <FinanceWorkspace key="financeiro" unit={unit}/>;const list=(role==="aluno"?[a]:students.concat(record?[record]:[]).filter(x=>unit==="Rede"||x.unit===unit)).filter(x=>filter==="Todos"||(filter==="Confirmados"?x.status==="confirmed":x.status==="pending"));return <><Heading title={role==="aluno"?"Meus pagamentos":"Financeiro"} sub="Valores exclusivamente fictícios"/><Panel title="Mensalidades" action={<select aria-label=" Filtrar pagamentos" value={filter} onChange={e=>setFilter(e.target.value)}><option>Todos</option><option>Confirmados</option><option>Pendentes</option></select>}><Table head={["Descrição","Valor","Estado"]} rows={list.map(x=>[x.name,money(x.server?.invoice.amountMinor!=null?x.server.invoice.amountMinor/100:planFor(x).price),<Badge key={x.name} kind={x.status==="confirmed"?"good":"warn"}>{x.status==="confirmed"?"Confirmado (simulado)":"Pendente (simulado)"}</Badge>])}/><Note>Nenhum pagamento real; registro compartilhado nesta sessão.</Note></Panel></>}
case "merchantpay":return role==="gestor"?<MerchantPaymentsWorkspace unit={unit}/>:<Note>Central de pagamentos exclusiva do gestor demonstrativo.</Note>;
case "treinos":return <TrainingWorkspace role={role} unit={role==="aluno"?a.unit:unit} key={role+":"+(role==="aluno"?a.unit+":"+(record?.server?.enrollmentId??"none"):unit)} learnerRecord={role==="aluno"&&record?.server?{studentId:record.server.studentId,enrollmentId:record.server.enrollmentId,invoiceId:record.server.invoiceId}:undefined}/>;
case "crm":return <CrmWorkspace unit={unit} readOnly={role!=="gestor"}/>;
case "estoque":return <InventoryWorkspace key={unit} unit={unit}/>;
case "planos":return <ContractPlans unit={unit}/>;
case "operacoes":return role==="gestor"&&unit==="Rede"?<NetworkDashboard key="operations-network" view="operacoes" onUnit={setUnit}/>:<OperationsWorkspace unit={unit}/>;
case "portabilidade":return <PortabilityWorkspace unit={unit}/>;
case "privacidade":return role==="gestor"?<PrivacyWorkspace unit={unit}/>:<Note>Área de privacidade exclusiva do gestor demonstrativo.</Note>;
case "incidentes":return role==="gestor"?<PrivacyIncidentsWorkspace unit={unit}/>:<Note>Área de incidentes exclusiva do gestor demonstrativo.</Note>;
case "governanca":return role==="gestor"?<DataGovernanceWorkspace unit={unit}/>:<Note>Área de governança exclusiva do gestor demonstrativo.</Note>;
case "equipe":return <TeamAccess key={unit} unit={unit}/>;
case "integracoes":return <IntegrationsHub unit={unit}/>;
case "beneficios":return <BenefitsWorkspace unit={unit}/>;
case "iot":return role==="gestor"?<IotWorkspace unit={unit}/>:<Note>Área de preparação local exclusiva do gestor.</Note>;
case "config":return <><Heading title="Configurações" sub="Estrutura organizacional fictícia"/><Panel title="Unidades"><Table head={["Unidade","Rede","Status"]} rows={[["Centro","Aurora",<Badge key="a" kind="good">Ativa</Badge>],["Jardins","Aurora",<Badge key="b" kind="good">Ativa</Badge>]]}/><Note>Somente visualização; perfis e parâmetros não alteram permissões reais.</Note></Panel></>;
case "conciliacao":return <FinanceWorkspace key="conciliacao" unit={unit} initialTab="postings"/>;
case "empresas":return role==="admin"?<PlatformAdminWorkspace/>:<><Heading title="Empresas" sub="Administração da plataforma, sem dados de alunos"/><Panel title="Organizações de exemplo"><Table head={["Organização","Unidades","Assinatura SaaS"]} rows={[["Rede Aurora","2",<Badge key="a" kind="good">Exemplo ativo</Badge>],["Estúdio Horizonte","1",<Badge key="b" kind="warn">Exemplo pendente</Badge>]]}/></Panel></>;
case "status":return role==="admin"?<PlatformAdminWorkspace/>:<><Heading title="Integrações e status" sub="Nenhuma integração conectada"/><Panel title="Estado de homologação"><Table head={["Integração","Status"]} rows={["Pagamento","Controle de acesso","Benefícios corporativos"].map(x=>[x,<Badge key={x} kind="warn">Não conectado</Badge>])}/></Panel></>;
}}
return <div className={"app erp-shell"+(portalRole?" portal-shell":"")} data-page={page}><a className="skip" href="#content">Ir para conteúdo</a><aside className={"sidebar "+(menu?"open":"")}><div className="brand-row"><Logo/><button className="icon-btn close-menu" aria-label="Fechar menu" onClick={()=>setMenu(false)}><PanelLeftClose size={20}/></button></div><div className="workspace"><span className="workspace-icon">A</span><div><strong>{role==="admin"?"Athlyon":"Rede Aurora"}</strong><small>{role==="admin"?"Administração":"Academia demonstração"}</small></div></div><div className="module-search"><Search size={15} aria-hidden="true"/><input type="text" aria-label="Buscar módulos" value={moduleQuery} onChange={e=>setModuleQuery(e.target.value)} placeholder="Buscar módulos" autoComplete="off"/>{moduleQuery&&<button type="button" aria-label="Limpar busca de módulos" onClick={()=>setModuleQuery("")}>×</button>}</div><nav aria-label="Navegação principal">{groups.map(group=>{const entries=filteredNav.filter(([id])=>group.pages.includes(id));const expanded=!!normalizedQuery||!collapsedGroups.includes(group.title);return entries.length?<div className="nav-group" key={group.title}><button type="button" className="nav-group-toggle" aria-expanded={expanded} aria-label={group.title} onClick={()=>setCollapsedGroups(old=>old.includes(group.title)?old.filter(x=>x!==group.title):[...old,group.title])}><span>{group.title}</span><ChevronDown size={13} aria-hidden="true"/></button>{expanded&&entries.map(([id,label])=>{const Icon=icons[id];return <button key={id} type="button" data-module={id} aria-current={page===id?"page":undefined} onClick={()=>id==="matricula"?start():navigate(id)}><span className="module-icon"><Icon size={15}/></span><span>{label}</span></button>})}</div>:null})}{!filteredNav.length&&<p className="nav-empty">Nenhum módulo encontrado</p>}</nav><div className="sidebar-bottom">{portalRole&&<a className="btn secondary" href="/app">Voltar aos perfis</a>}<Btn variant="text" onClick={reset}>Reiniciar demonstração</Btn></div></aside>{menu&&<button className="overlay" onClick={()=>setMenu(false)} aria-label="Fechar navegação"/>}<div className="shell-main"><header className="topbar"><div className="top-title"><button className="icon-btn hamburger" aria-label="Abrir menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Menu size={22}/></button><span className="mobile-logo"><Logo/></span><span className="desktop-workspace">Athlyon <span aria-hidden="true" className="top-separator">/</span> <span className="top-current">{navs[role].find(([id])=>id===page)?.[1]??"Área de trabalho"}</span></span><Badge>Homologação privada</Badge></div><div className="top-controls">{portalRole?<span className="badge">{roles[portalRole]} · perfil fictício</span>:<label>Perfil<select aria-label="Perfil" value={role} onChange={e=>changeRole(e.target.value as Role)}>{Object.entries(roles).filter(([k])=>!hostedPreview||k!=="admin").map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>}{role!=="admin"&&role!=="aluno"&&<label>Unidade<select aria-label="Unidade" value={unit} onChange={e=>setUnit(e.target.value as Unit)}><option>Centro</option><option>Jardins</option>{role==="gestor"&&<option value="Rede">Todas da rede</option>}</select></label>}<label className="theme-control">Tema<select aria-label="Tema" value={theme} onChange={e=>changeTheme(e.target.value as "light"|"dark"|"system")}><option value="light">Claro</option><option value="dark">Escuro</option><option value="system">Sistema</option></select></label></div></header><main id="content">{body()}<footer>{hostedPreview?"ATHLYON · Homologação privada · não inserir dados reais.":"ATHLYON · Sem conexão de produção"}</footer></main></div></div>}
