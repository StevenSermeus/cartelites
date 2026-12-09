import { Link } from 'react-router';
import { useResource } from '../../hooks/useResource';
import { LoadState } from '../../components/workspace/LoadState';
import { formatMoney } from '../../shopFormat';

type Ticket = {snapshot:{lines:{saleId:string;name:string;quantity:number;totalCents:number;status:string;paymentStatus:string}[]}};
export function TicketDocumentSummary({id}:{id:string}) {
  const data=useResource<Ticket>(`/sale-tickets/${encodeURIComponent(id)}`);
  return <section className="document-content-summary" aria-label="Ventes présentes sur le ticket">
    <h3>Ventes de ce ticket</h3>
    <LoadState loading={data.loading} error={data.error} retry={data.reload}/>
    {data.data?.snapshot.lines.map(line=><Link className="document-summary-row" key={line.saleId} to={`/admin/sales/history/${encodeURIComponent(line.saleId)}`}>
      <span><strong>{line.quantity} × {line.name}</strong><small>À l’émission : {line.status==='cancelled'?'Vente annulée':line.paymentStatus==='received'?'Encaissée':line.paymentStatus==='pending'?'À encaisser':'Encaissement non renseigné'} · Voir la vente →</small></span>
      <strong>{formatMoney(line.totalCents)}</strong>
    </Link>)}
    {data.data && <p>Informations conservées dans le ticket. Ouvrez la vente pour consulter son état actuel.</p>}
  </section>;
}
