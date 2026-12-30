"use client";
import {useEffect,useState} from "react";
import styles from "./PlatformAdminWorkspace.module.css";
type Org={tenantId:string;name:string;unitCount:number;localStatus:string;modules:string[];billingReadiness:string;version:number;updatedAt:string};
type Audit={id:string;tenantId:string;adminId:string;action:string;localStatus:string;modules:string[];billingReadiness:string;version:number;occurredAt:string};
const statusLabels:Record<string,string>={draft:"Rascunho",ready_for_review:"Pronta para revisão",paused:"Planejamento pausado",archived:"Arquivada no controle local"};
const billingLabels:Record<string,string>={not_configured:"Não configurado",requirements_reviewed:"Requisitos revisados",awaiting_homologation:"Aguardando homologação"};
const moduleLabels:Record<string,string>={students:"Alunos",plans:"Planos e contratos",finance:"Financeiro",crm:"CRM",agenda:"Agenda",inventory:"Estoque",training:"Treinos",operations:"Operações",team:"Equipe",integrations:"Integrações",api:"API própria",webhooks:"Webhooks próprios"};
const date=(s:string)=>{const d=new Date(s);return Number.isNaN(d.getTime())?"—":d.toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})};
async function request(path="/api/platform-demo",init?:RequestInit){
 const r=await fetch(path,{cache:"no-store",...init});
 const v=await r.json();
 if(!r.ok)throw new Error(typeof v.error==="string"?v.error:"Serviço local indisponível.");
 if(v.synthetic!==true)throw new Error("Fonte sintética não confirmada.");
 return v;
}
export default function PlatformAdminWorkspace(){
 const [orgs,setOrgs]=useState<Org[]|null>(null),[selected,setSelected]=useState(""),[draft,setDraft]=useState<Org|null>(null),[audit,setAudit]=useState<Audit[]|null>(null);
 const [busy,setBusy]=useState(false),[err,setErr]=useState(""),[historyErr,setHistoryErr]=useState(""),[message,setMessage]=useState("");
 const current=orgs?.find(x=>x.tenantId===selected);
 async function refresh(signal?:AbortSignal){
  setBusy(true);setErr("");setMessage("");
  try{const v=await request("/api/platform-demo",{signal});if(!signal?.aborted){const items=v.items as Org[];setOrgs(items);setSelected(s=>items.some(o=>o.tenantId===s)?s:items[0]?.tenantId??"");}}
  catch(e){if(!signal?.aborted){setOrgs(null);setSelected("");setDraft(null);setAudit(null);setErr(e instanceof Error?e.message:"Serviço local indisponível.");}}
  finally{if(!signal?.aborted)setBusy(false)}
 }
 useEffect(()=>{const controller=new AbortController();void refresh(controller.signal);return()=>controller.abort()},[]);
 useEffect(()=>{setDraft(current?{...current,modules:[...current.modules]}:null);},[current]);
 async function loadAudit(id:string,signal?:AbortSignal){
  setAudit(null);setHistoryErr("");
  try{const v=await request("/api/platform-demo?tenantId="+encodeURIComponent(id),{signal});if(!signal?.aborted)setAudit(v.items as Audit[]);}
  catch(e){if(!signal?.aborted)setHistoryErr(e instanceof Error?e.message:"Histórico indisponível.");}
 }
 useEffect(()=>{if(!selected){setAudit(null);return;}const controller=new AbortController();void loadAudit(selected,controller.signal);return()=>controller.abort()},[selected]);
 async function save(){
  if(!draft)return;
  setBusy(true);setErr("");setMessage("");
  try{
   const updated=await request("/api/platform-demo",{method:"PATCH",headers:{"Content-Type":"application/json","X-Athlyon-Fixture-Intent":"platform"},body:JSON.stringify({tenantId:draft.tenantId,version:draft.version,localStatus:draft.localStatus,modules:draft.modules,billingReadiness:draft.billingReadiness})});
   setOrgs(list=>list?.map(o=>o.tenantId===updated.tenantId?updated:o)??null);
   setMessage("Configuração local registrada e auditada.");
   await loadAudit(draft.tenantId);
  }
  catch(e){setErr(e instanceof Error?e.message:"Operação local não confirmada.")}
  finally{setBusy(false)}
 }
 const changed=Boolean(draft&&current&&(draft.localStatus!==current.localStatus||draft.billingReadiness!==current.billingReadiness||[...draft.modules].sort().join()!==[...current.modules].sort().join()));
 return <section className={styles.root} aria-label="Administração SaaS">
  <header className={styles.heading}><div><span className={styles.kicker}>Athlyon · Administração da plataforma</span><h1>Admin SaaS</h1><p>Organizações, módulos e preparação da assinatura.</p></div><button type="button" disabled={busy} onClick={()=>void refresh()}>Atualizar</button></header>
  <aside className={styles.notice}><strong>Ambiente local sintético.</strong> Esta área é separada dos proprietários de academia. Configurações registram preparação, não liberam módulos reais, suspendem academias, conectam cobrança ou definem preços.</aside>
  {err&&<p role="alert" className={styles.error}>{err}</p>}
  {message&&<p role="status" className={styles.ok}>{message}</p>}
  {!orgs&&!err&&<p role="status">Consultando administrador local…</p>}
  {!orgs&&err&&<section className={styles.panel}><h2>Administração indisponível</h2><p>A sessão administrativa local e a API precisam estar provisionadas no servidor. Nenhum dado de organização será apresentado sem confirmação.</p></section>}
  {orgs&&<>
   <section className={styles.metrics} aria-label="Visão consolidada">
    <div><small>Organizações registradas</small><strong>{orgs.length}</strong></div>
    <div><small>Unidades nas organizações</small><strong>{orgs.reduce((sum,o)=>sum+o.unitCount,0)}</strong></div>
    <div><small>Prontas para revisão local</small><strong>{orgs.filter(o=>o.localStatus==="ready_for_review").length}</strong></div>
    <div><small>Aguardando homologação de cobrança</small><strong>{orgs.filter(o=>o.billingReadiness==="awaiting_homologation").length}</strong></div>
   </section>
   <div className={styles.grid}>
    <section className={styles.panel}><h2>Organizações</h2>
     {!orgs.length?<p>Nenhuma organização registrada no controle local.</p>:<div className={styles.orgs}>{orgs.map(o=><button type="button" className={styles.org} key={o.tenantId} aria-pressed={selected===o.tenantId} disabled={busy} onClick={()=>setSelected(o.tenantId)}><strong>{o.name}</strong><span>{o.unitCount} {o.unitCount===1?"unidade":"unidades"} · {statusLabels[o.localStatus]}</span><small>{billingLabels[o.billingReadiness]}</small></button>)}</div>}
    </section>
    {draft&&<section className={styles.panel} aria-label="Configuração local da organização"><h2>{draft.name}</h2><p>Versão {current?.version} · Atualizada {date(current?.updatedAt??"")}</p>
     <label>Estado de preparação<select disabled={busy} value={draft.localStatus} onChange={e=>setDraft({...draft,localStatus:e.target.value})}>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
     <label>Preparação de cobrança<select disabled={busy} value={draft.billingReadiness} onChange={e=>setDraft({...draft,billingReadiness:e.target.value})}>{Object.entries(billingLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
     <fieldset disabled={busy}><legend>Módulos planejados</legend><div className={styles.modules}>{Object.entries(moduleLabels).map(([key,label])=><label key={key}><input type="checkbox" checked={draft.modules.includes(key)} onChange={e=>setDraft({...draft,modules:e.target.checked?[...draft.modules,key]:draft.modules.filter(x=>x!==key)})}/>{label}</label>)}</div></fieldset>
     <button type="button" disabled={busy||!changed} onClick={()=>void save()}>Salvar configuração local</button>
     <p className={styles.muted}>Nenhum pagamento, integração externa ou bloqueio de academia é executado por esta alteração.</p>
    </section>}
   </div>
   {selected&&<section className={styles.panel}><h2>Histórico de alterações</h2>{historyErr&&<p role="alert" className={styles.error}>{historyErr}</p>}{!audit&&!historyErr&&<p role="status">Consultando histórico local…</p>}
    {audit&&!audit.length&&<p>Nenhum evento de auditoria.</p>}
    {audit&&audit.length>0&&<div className={styles.scroll}><table><thead><tr><th>Versão</th><th>Operação</th><th>Preparação</th><th>Cobrança</th><th>Módulos</th><th>Quando</th></tr></thead><tbody>{audit.map(a=><tr key={a.id}><td>{a.version}</td><td>{a.action==="INSERT"?"Registro":"Alteração"}</td><td>{statusLabels[a.localStatus]}</td><td>{billingLabels[a.billingReadiness]}</td><td>{a.modules.length?a.modules.map(m=>moduleLabels[m]).join(", "):"Nenhum"}</td><td>{date(a.occurredAt)}</td></tr>)}</tbody></table></div>}
   </section>}
  </>}
 </section>
}
