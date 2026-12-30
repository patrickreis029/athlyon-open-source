"use client";
import {useEffect,useState} from "react";
import {Building2,UsersRound,ClipboardCheck,WalletCards,ArrowDownLeft,ArrowUpRight,RefreshCw,ChevronRight} from "lucide-react";
import {Btn,Heading,Metric,Note,Panel} from "./ui";
import {money,type Unit} from "../lib/demo";
import styles from "./NetworkDashboard.module.css";

type Figures={
 students:{registered:number;active:number;activeEnrollments:number};
 invoiceBilling:{issuedMinor:number;paidMinor:number;refundedMinor:number;openMinor:number};
 paymentStatus:{confirmedMinor:number;refundedMinor:number;pendingMinor:number;unknownMinor:number;declinedMinor:number;disputedMinor:number};
 cash:{inflowMinor:number;outflowMinor:number;netMinor:number;feeMinor:number};
 manualCompetence:{revenueMinor:number;expenseMinor:number;netMinor:number};
};
type UnitFigures=Figures&{unitId:string;companyId:string;name:string;companyName:string;previewUnit:"Centro"|"Jardins"|null};
type Summary={synthetic:true;scope:"tenant_network";start:string;end:string;asOf:string;units:UnitFigures[];totals:Figures;semantics:Record<string,string>};
type Period={start:string;end:string};
const num=(v:number)=>Number.isSafeInteger(v)?v.toLocaleString("pt-BR"):"—";
const amt=(v:number)=>Number.isSafeInteger(v)?money(v/100):"—";
const date=(d:string)=>d.split("-").reverse().join("/");
function localPeriod():Period{
 const end=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 return {start:end.slice(0,7)+"-01",end};
}
function validSummary(b:unknown,p:Period):b is Summary{
 if(!b||typeof b!=="object")return false;
 const s=b as Summary;
 const keys:Record<keyof Figures,string[]>={students:["registered","active","activeEnrollments"],invoiceBilling:["issuedMinor","paidMinor","refundedMinor","openMinor"],paymentStatus:["confirmedMinor","refundedMinor","pendingMinor","unknownMinor","declinedMinor","disputedMinor"],cash:["inflowMinor","outflowMinor","netMinor","feeMinor"],manualCompetence:["revenueMinor","expenseMinor","netMinor"]};
 const figures=(v:unknown)=>!!v&&typeof v==="object"&&Object.entries(keys).every(([k,fields])=>{const group=(v as Record<string,unknown>)[k];return !!group&&typeof group==="object"&&fields.every(f=>Number.isSafeInteger((group as Record<string,unknown>)[f]));});
 return s.synthetic===true&&s.scope==="tenant_network"&&s.start===p.start&&s.end===p.end&&Number.isFinite(Date.parse(s.asOf))&&figures(s.totals)&&Array.isArray(s.units)&&s.units.every(u=>figures(u)&&typeof u.unitId==="string"&&typeof u.name==="string"&&typeof u.companyName==="string"&&(u.previewUnit===null||["Centro","Jardins"].includes(u.previewUnit)));
}
const titleFor=(view:string)=>view==="financeiro"?"Financeiro da rede":view==="operacoes"?"Indicadores da rede":"Visão geral da rede";
export default function NetworkDashboard({onUnit,view="home"}:{onUnit:(u:Exclude<Unit,"Rede">)=>void;view?:"home"|"financeiro"|"operacoes"}){
 const [draft,setDraft]=useState<Period>(localPeriod),[period,setPeriod]=useState<Period>(draft),[revision,setRevision]=useState(0),[data,setData]=useState<Summary|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 useEffect(()=>{const c=new AbortController();setData(null);setError("");setLoading(true);
 void fetch("/api/network-demo?"+new URLSearchParams(period),{cache:"no-store",signal:c.signal}).then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.error??"Consulta indisponível.");if(!validSummary(b,period))throw new Error("Resposta incompleta. Nenhum valor foi estimado.");if(!c.signal.aborted)setData(b)}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:"Consulta indisponível.")}).finally(()=>{if(!c.signal.aborted)setLoading(false)});
 return()=>c.abort();},[period,revision]);
 const v=data?.totals;
 const display=(f:(t:Figures)=>number,asMoney=false)=>v?(asMoney?amt(f(v)):num(f(v))):"—";
 const apply=()=>{if(draft.start&&draft.end&&draft.start<=draft.end){setData(null);setLoading(true);setPeriod({...draft});setRevision(r=>r+1);}};
 return <section className={styles.root}>
 <Heading title={titleFor(view)} sub="Todas as unidades da organização demonstrativa"/>
 <form className={styles.filter} onSubmit={e=>{e.preventDefault();apply()}}>
 <label>De<input type="date" value={draft.start} max={draft.end||undefined} required onChange={e=>setDraft({...draft,start:e.target.value})}/></label>
 <label>Até<input type="date" value={draft.end} min={draft.start||undefined} required onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
 <button className="btn primary" type="submit" disabled={!draft.start||!draft.end||draft.start>draft.end}><RefreshCw size={15}/> Consultar período</button>
 <div role="status" className={styles.status}>{loading?"Consultando a rede…":error?"Consulta indisponível":data?data.units.length+" unidades · "+date(data.start)+" a "+date(data.end):"Aguardando consulta"}</div>
 </form>
 <Note>Prévia privada: dados do banco demonstrativo. Alunos e matrículas refletem o estado atual; valores financeiros usam o período selecionado.</Note>
 {error&&<div role="alert"><Note warning>{error}</Note></div>}
 <div className={styles.cards}>
 <Metric tone="blue" label="Pessoas cadastradas" value={display(t=>t.students.registered)} detail="Únicas na rede" icon={<UsersRound size={18}/>}/>
 <Metric tone="violet" label="Alunos com matrícula ativa" value={display(t=>t.students.active)} detail="Pessoas únicas, não entradas" icon={<ClipboardCheck size={18}/>}/>
 <Metric tone="green" label="Saldo dos lançamentos" value={display(t=>t.cash.netMinor,true)} detail="Entradas menos saídas no período" icon={<WalletCards size={18}/>}/>
 <Metric tone="amber" label="Faturas em aberto" value={display(t=>t.invoiceBilling.openMinor,true)} detail="Valor nominal, por vencimento" icon={<Building2 size={18}/>}/>
 </div>
 {data&&v&&<>
 <div className={styles.financial}>
 <Panel title="Caixa registrado"><div className={styles.values}>
 <div><span><ArrowDownLeft size={16}/> Entradas</span><strong>{amt(v.cash.inflowMinor)}</strong></div><div><span><ArrowUpRight size={16}/> Saídas</span><strong>{amt(v.cash.outflowMinor)}</strong></div><div><span>Taxas registradas</span><strong>{amt(v.cash.feeMinor)}</strong></div><div><span>Saldo do período</span><strong>{amt(v.cash.netMinor)}</strong></div>
 </div><p className={styles.caption}>Movimentos do livro local, pela data civil de cada unidade. Não representa saldo de conta bancária.</p></Panel>
 <Panel title="Faturas de alunos"><div className={styles.values}>
 <div><span>Emitidas válidas</span><strong>{amt(v.invoiceBilling.issuedMinor)}</strong></div><div><span>Pagas</span><strong>{amt(v.invoiceBilling.paidMinor)}</strong></div><div><span>Em aberto</span><strong>{amt(v.invoiceBilling.openMinor)}</strong></div><div><span>Estornadas</span><strong>{amt(v.invoiceBilling.refundedMinor)}</strong></div>
 </div><p className={styles.caption}>Estado atual das faturas com vencimento no período. Abertas incluem valor nominal integral, inclusive parciais; não é saldo a receber.</p></Panel>
 <Panel title="Pagamentos de alunos"><div className={styles.values}><div><span>Confirmados</span><strong>{amt(v.paymentStatus.confirmedMinor)}</strong></div><div><span>Estornados</span><strong>{amt(v.paymentStatus.refundedMinor)}</strong></div><div><span>Pendentes</span><strong>{amt(v.paymentStatus.pendingMinor)}</strong></div><div><span>Indeterminados</span><strong>{amt(v.paymentStatus.unknownMinor)}</strong></div><div><span>Recusados</span><strong>{amt(v.paymentStatus.declinedMinor)}</strong></div><div><span>Em disputa</span><strong>{amt(v.paymentStatus.disputedMinor)}</strong></div></div><p className={styles.caption}>Estado atual dos pagamentos das faturas com vencimento no período; não repasses financeiros.</p></Panel>
 <Panel title="Competência manual"><div className={styles.values}><div><span>Receitas</span><strong>{amt(v.manualCompetence.revenueMinor)}</strong></div><div><span>Despesas</span><strong>{amt(v.manualCompetence.expenseMinor)}</strong></div><div><span>Resultado</span><strong>{amt(v.manualCompetence.netMinor)}</strong></div></div><p className={styles.caption}>Obrigações gerenciais do período; não DRE consolidada completa.</p></Panel>
 </div>
 <Panel title="Comparação por unidade"><div className={styles.units}>
 {data.units.length===0?<p className={styles.caption}>Nenhuma unidade incluída.</p>:data.units.map(u=><article className={styles.unit} key={u.unitId}><header><span className={styles.unitIcon}><Building2 size={20}/></span><div><h3>{u.previewUnit??u.name}</h3><p>{u.companyName}</p></div>{u.previewUnit&&<Btn variant="secondary" onClick={()=>onUnit(u.previewUnit!)}>Abrir unidade <ChevronRight size={14}/></Btn>}</header><dl><div><dt>Pessoas vinculadas</dt><dd>{num(u.students.registered)}</dd></div><div><dt>Alunos com matrícula ativa</dt><dd>{num(u.students.active)}</dd></div><div><dt>Matrículas ativas de alunos cadastrados</dt><dd>{num(u.students.activeEnrollments)}</dd></div><div><dt>Faturas pagas</dt><dd>{amt(u.invoiceBilling.paidMinor)}</dd></div><div><dt>Faturas em aberto</dt><dd>{amt(u.invoiceBilling.openMinor)}</dd></div><div><dt>Saldo de lançamentos</dt><dd>{amt(u.cash.netMinor)}</dd></div></dl></article>)}
 </div><p className={styles.caption}>Pessoas podem estar vinculadas a mais de uma unidade; o total da rede conta cada pessoa uma vez. Matrículas ativas de alunos cadastrados na rede: <strong>{num(v.students.activeEnrollments)}</strong>.</p></Panel>
 <details className={styles.definitions}><summary>Como os indicadores são calculados</summary><ul>{Object.values(data.semantics??{}).filter(x=>typeof x==="string").map((x,i)=><li key={i}>{x}</li>)}</ul><p>Consulta em {new Date(data.asOf).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}. Nenhuma cobrança real, receita SaaS ou saldo bancário foi incluído.</p></details>
 </>}
 </section>
}
