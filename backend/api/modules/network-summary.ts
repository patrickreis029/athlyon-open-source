// Read-only network comparison over a single PostgreSQL statement snapshot.
// Local synthetic API; never changes financial facts or grants authorizations.
import type {Tx,Context,Row} from '../domain.ts';
import {fail} from '../http.ts';

export function networkDates(query:URLSearchParams) {
  const day=(s:string|null)=>{
    if(!s||!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)fail(400,'Invalid report date');
    return s;
  };
  if(query.size!==2||!query.has('start')||!query.has('end'))fail(400,'Expected start and end report dates');
  const start=day(query.get('start')),end=day(query.get('end'));
  if(start>end)fail(400,'Invalid report period');
  return {start,end};
}
const number=(v:unknown)=>{const result=Number(v??0);if(!Number.isSafeInteger(result))fail(409,'Network report exceeds safe numeric range');return result;};
const metrics=(r:Row)=>{
  const n=(key:string)=>number(r[key]);
  return {
    students:{registered:n('registered'),active:n('active'),activeEnrollments:n('active_enrollments')},
    invoiceBilling:{issuedMinor:n('issued'),paidMinor:n('paid'),refundedMinor:n('refunded'),openMinor:n('open')},
    paymentStatus:{confirmedMinor:n('confirmed'),refundedMinor:n('payment_refunded'),pendingMinor:n('pending'),unknownMinor:n('unknown'),declinedMinor:n('declined'),disputedMinor:n('disputed')},
    cash:{inflowMinor:n('inflow'),outflowMinor:n('outflow'),netMinor:number(n('inflow')-n('outflow')),feeMinor:n('fee')},
    manualCompetence:{revenueMinor:n('revenue'),expenseMinor:n('expense'),netMinor:number(n('revenue')-n('expense'))}
  };
};

export async function networkSummary(tx:Tx,c:Context,start:string,end:string) {
  // This scope has no unit restriction, but only a live tenant-wide owner
  // can execute the query. Check the anchor in the same statement; do not
  // permit calling this helper with a unit-narrow transaction.
  const rows=(await tx.query(`
    WITH authorized AS (
      SELECT $1::uuid AS tenant_id
      WHERE ctx_unit() IS NULL AND team_owner($1)
        AND EXISTS (SELECT 1 FROM unit WHERE tenant_id=$1 AND id=$2)
    ), units AS (
      SELECT u.id,u.name,u.company_id,u.timezone,c.legal_name company_name
      FROM unit u JOIN authorized a USING(tenant_id)
      JOIN company c ON c.tenant_id=u.tenant_id AND c.id=u.company_id
    ), registrations AS (
      SELECT su.unit_id,su.student_id FROM student_unit su JOIN authorized a USING(tenant_id)
      JOIN student s ON s.tenant_id=su.tenant_id AND s.id=su.student_id
      WHERE s.status='registered'
    ), reg AS (
      SELECT unit_id,count(DISTINCT student_id) registered FROM registrations GROUP BY GROUPING SETS ((unit_id),())
    ), act AS (
      SELECT e.unit_id,count(DISTINCT e.student_id) active,count(*) active_enrollments
      FROM enrollment e JOIN authorized a USING(tenant_id)
      JOIN registrations r ON r.unit_id=e.unit_id AND r.student_id=e.student_id
      WHERE e.status='active'
      GROUP BY GROUPING SETS ((e.unit_id),())
    ), cohort AS (
      SELECT i.* FROM invoice i JOIN authorized a USING(tenant_id)
      WHERE i.due_on BETWEEN $3::date AND $4::date
    ), bill AS (
      SELECT unit_id,
        sum(amount_minor) FILTER(WHERE status NOT IN ('cancelled','refunded')) issued,
        sum(amount_minor) FILTER(WHERE status='paid') paid,
        sum(amount_minor) FILTER(WHERE status='refunded') refunded,
        sum(amount_minor) FILTER(WHERE status IN ('open','overdue','partial')) open
      FROM cohort GROUP BY GROUPING SETS ((unit_id),())
    ), pay AS (
      SELECT p.unit_id,
        sum(p.amount_minor) FILTER(WHERE p.status='confirmed') confirmed,
        sum(p.amount_minor) FILTER(WHERE p.status='refunded') payment_refunded,
        sum(p.amount_minor) FILTER(WHERE p.status='pending') pending,
        sum(p.amount_minor) FILTER(WHERE p.status='unknown') unknown,
        sum(p.amount_minor) FILTER(WHERE p.status='declined') declined,
        sum(p.amount_minor) FILTER(WHERE p.status='disputed') disputed
      FROM payment p JOIN cohort i ON p.tenant_id=i.tenant_id AND p.unit_id=i.unit_id AND p.invoice_id=i.id
      GROUP BY GROUPING SETS ((p.unit_id),())
    ), ledger AS (
      SELECT p.unit_id,sum(p.amount_minor) FILTER(WHERE p.direction='in') inflow,
        sum(p.amount_minor) FILTER(WHERE p.direction='out') outflow,sum(p.fee_minor) fee
      FROM finance_posting p JOIN authorized a USING(tenant_id) JOIN units u ON u.id=p.unit_id
      WHERE (p.posted_at AT TIME ZONE u.timezone)::date BETWEEN $3::date AND $4::date
      GROUP BY GROUPING SETS ((p.unit_id),())
    ), competence AS (
      SELECT o.unit_id,sum(o.amount_minor) FILTER(WHERE o.direction='receivable') revenue,
        sum(o.amount_minor) FILTER(WHERE o.direction='payable') expense
      FROM finance_obligation o JOIN authorized a USING(tenant_id)
      WHERE o.cancelled_at IS NULL AND o.competence_on BETWEEN $3::date AND $4::date
      GROUP BY GROUPING SETS ((o.unit_id),())
    ), dimensions AS (
      SELECT id unit_id, name, company_id,company_name,timezone FROM units
      UNION ALL SELECT NULL,NULL,NULL,NULL,NULL FROM authorized
    )
    SELECT d.*,now() as as_of,r.registered,a.active,a.active_enrollments,
      b.issued,b.paid,b.refunded,b.open,p.confirmed,p.payment_refunded,p.pending,p.unknown,p.declined,p.disputed,
      l.inflow,l.outflow,l.fee,o.revenue,o.expense
    FROM dimensions d
    LEFT JOIN reg r ON d.unit_id IS NOT DISTINCT FROM r.unit_id
    LEFT JOIN act a ON d.unit_id IS NOT DISTINCT FROM a.unit_id
    LEFT JOIN bill b ON d.unit_id IS NOT DISTINCT FROM b.unit_id
    LEFT JOIN pay p ON d.unit_id IS NOT DISTINCT FROM p.unit_id
    LEFT JOIN ledger l ON d.unit_id IS NOT DISTINCT FROM l.unit_id
    LEFT JOIN competence o ON d.unit_id IS NOT DISTINCT FROM o.unit_id
    ORDER BY d.name,d.unit_id
  `,[c.tenantId,c.unitId,start,end])).rows;
  const aggregate=rows.find(r=>r.unit_id===null);
  if(!aggregate)fail(403,'Live tenant-wide owner authorization required');
  return {
    synthetic:true,scope:'tenant_network',start,end,
    asOf:new Date(aggregate.as_of).toISOString(),currency:'BRL',
    units:rows.filter(r=>r.unit_id!==null).map(r=>({unitId:r.unit_id,companyId:r.company_id,name:r.name,companyName:r.company_name,timezone:r.timezone,...metrics(r)})),
    totals:metrics(aggregate),
    semantics:{
      students:'Estado atual: cadastros não arquivados vinculados à unidade; ativos são alunos únicos com matrícula de status ativo, não autorização de entrada nem frequência. Total da rede deduplica aluno por identidade; matrículas ativas contam separadamente os registros com status ativo de alunos não arquivados. Matrículas de cadastros arquivados ficam fora dos indicadores de alunos, mas seus fatos financeiros permanecem.',
      invoiceBilling:'Coorte de vencimentos no intervalo inclusivo, estado atual, não fluxo histórico. Emitido exclui canceladas e estornadas; aberto inclui valor nominal integral de faturas abertas, vencidas ou parciais, não saldo a receber; estornos separados.',
      paymentStatus:'Valor da linha de pagamento por status atual para as mesmas faturas, não prova de liquidação ou extrato. Pode representar os mesmos valores das faturas.',
      cash:'Lançamentos sintéticos no livro-caixa, por data local de cada unidade. Taxas informadas separadamente, líquido = entradas - saídas.',
      manualCompetence:'Obrigações manuais não canceladas por competência; valores nominais, não DRE.',
      aggregation:'Não some faturas, pagamentos, caixa e competência entre si; podem representar o mesmo fato financeiro. Sem faturamento SaaS ou extratos externos.'
    }
  };
}
