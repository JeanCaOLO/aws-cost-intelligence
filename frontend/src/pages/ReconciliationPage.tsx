import { IconAlert, IconClock, IconReconcile, IconShield } from '../components/icons'
import { Card, EmptyState, ErrorBanner, Kpi, PageHeader, ReconciliationBadge, RefreshButton, SkeletonRows } from '../components/ui'
import { fetchReconciliations } from '../lib/api'
import { fmtDateTime, fmtInt, fmtPeriod, fmtUsd, fmtUsdSigned } from '../lib/format'
import { tableCls, tableWrapCls, tdCls, tdNum, thCls, trCls } from '../lib/styles'
import { useAsync } from '../lib/useAsync'

export default function ReconciliationPage() {
  const recon = useAsync(() => fetchReconciliations(), 'recon')
  const rows = recon.data ?? []
  const mismatches = rows.filter((r) => r.status === 'mismatch').length
  const latest = rows[0]

  return (
    <>
      <PageHeader
        eyebrow="Control de calidad"
        title="Conciliación"
        subtitle="Control 100% factura: total de CUR 2.0 Parquet frente a lo cargado en PostgreSQL, por período."
        actions={<RefreshButton loading={recon.loading} onClick={recon.reload} />}
      />
      {recon.error && (
        <div className="mb-4">
          <ErrorBanner error={recon.error} onRetry={recon.reload} />
        </div>
      )}

      {rows.length > 0 && (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Kpi
            icon={<IconClock size={18} />}
            label="Último período"
            value={fmtPeriod(latest.billing_period)}
            delta={{
              label: latest.status === 'reconciled' ? 'Conciliado' : latest.status === 'mismatch' ? 'Descuadre' : 'Sin datos',
              tone: latest.status === 'reconciled' ? 'good' : latest.status === 'mismatch' ? 'bad' : 'neutral',
            }}
            hint={fmtDateTime(latest.reconciled_at)}
          />
          <Kpi
            icon={<IconReconcile size={18} />}
            label="Varianza último período"
            value={fmtUsdSigned(latest.variance_amount)}
            hint="CUR − base de datos (unblended)"
          />
          <Kpi
            icon={mismatches > 0 ? <IconAlert size={18} /> : <IconShield size={18} />}
            accent={mismatches > 0 ? 'warning' : 'default'}
            label="Períodos con descuadre"
            value={`${mismatches} de ${rows.length}`}
            hint={mismatches > 0 ? 'Requieren reproceso del ETL' : 'Todos los períodos cuadran'}
          />
        </div>
      )}

      <Card title="Historial de conciliación" bodyClassName="p-0">
        {recon.loading && !recon.data ? (
          <div className="p-4">
            <SkeletonRows rows={5} />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="Sin conciliaciones registradas"
            description="Tras cada carga de CUR 2.0, el ETL (DuckDB) compara el total del Parquet con la suma en cost_daily_facts y registra aquí el resultado: conciliado o descuadre con su varianza."
          />
        ) : (
          <div className={tableWrapCls}>
            <table className={tableCls}>
              <thead>
                <tr>
                  <th className={thCls}>Período</th>
                  <th className={thCls}>Estado</th>
                  <th className={`${thCls} text-right`}>Total CUR (unblended)</th>
                  <th className={`${thCls} text-right`}>Total BD (unblended)</th>
                  <th className={`${thCls} text-right`}>Varianza</th>
                  <th className={`${thCls} text-right`}>CUR net amortized</th>
                  <th className={`${thCls} text-right`}>Filas CUR</th>
                  <th className={thCls}>Assembly ID</th>
                  <th className={thCls}>Conciliado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.billing_period} className={r.status === 'mismatch' ? 'bg-alerta-50/70 transition-colors hover:bg-alerta-50' : trCls}>
                    <td className={`${tdCls} font-semibold text-carbon`}>{fmtPeriod(r.billing_period)}</td>
                    <td className={tdCls}>
                      <ReconciliationBadge status={r.status} />
                    </td>
                    <td className={tdNum}>{fmtUsd(r.cur_total_unblended)}</td>
                    <td className={tdNum}>{fmtUsd(r.db_total_unblended)}</td>
                    <td className={`${tdNum} font-semibold ${r.variance_amount !== 0 ? 'text-alerta-700' : 'text-slate-500'}`}>
                      {fmtUsdSigned(r.variance_amount)}
                    </td>
                    <td className={tdNum}>{fmtUsd(r.cur_total_net_amortized)}</td>
                    <td className={tdNum}>{fmtInt(r.cur_row_count)}</td>
                    <td className={`${tdCls} max-w-40 truncate font-mono text-[11px]`} title={r.cur_assembly_id}>
                      {r.cur_assembly_id}
                    </td>
                    <td className={tdCls}>{fmtDateTime(r.reconciled_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
