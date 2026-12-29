import { AccountFilter } from '../components/AccountFilter'
import { IconAlert, IconClock, IconReconcile, IconShield } from '../components/icons'
import { Card, EmptyState, ErrorBanner, Kpi, PageHeader, ReconciliationBadge, RefreshButton, SkeletonRows } from '../components/ui'
import { fetchAccounts, fetchReconciliations } from '../lib/api'
import { fmtDateTime, fmtInt, fmtPeriod, fmtUsd, fmtUsdSigned } from '../lib/format'
import { tableCls, tableWrapCls, tdCls, tdNum, thCls, trCls } from '../lib/styles'
import { useAccountFilter } from '../lib/useAccountFilter'
import { useAsync } from '../lib/useAsync'

function Explanation() {
  return (
    <Card className="mb-6" title="¿Qué es la conciliación?">
      <div className="max-w-4xl space-y-3 text-sm leading-relaxed text-slate-600">
        <p>
          Es la comprobación de que los costos que se muestran aquí son <strong className="text-carbon">los mismos que AWS factura</strong>.
          Cada mes se suma el detalle de la factura que entrega AWS (el archivo CUR) y se compara con lo guardado en esta
          plataforma. Es como cuadrar el estado de cuenta del banco con los registros propios.
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="text-carbon">Conciliado:</strong> los dos totales coinciden (diferencia de hasta 1 centavo de
            dólar). Las cifras son confiables.
          </li>
          <li>
            <strong className="text-carbon">Descuadre:</strong> hay una diferencia mayor. Falta o sobra algo en la carga: no conviene usar
            las cifras de ese mes hasta que se vuelva a procesar.
          </li>
          <li>
            <strong className="text-carbon">Varianza:</strong> esa diferencia, en dólares. Lo ideal es que sea cero.
          </li>
        </ul>
        <p>
          Cada cuenta se concilia por separado, desde el mes en que se activó su archivo CUR. Los meses anteriores toman sus
          costos de Cost Explorer, otro servicio de AWS, y no aparecen aquí. El mes en curso cambia hasta que AWS cierra la
          factura.
        </p>
      </div>
    </Card>
  )
}

export default function ReconciliationPage() {
  const { accountId } = useAccountFilter()
  const recon = useAsync(() => fetchReconciliations(undefined, accountId), `recon:${accountId}`)
  const rows = recon.data ?? []
  const mismatches = rows.filter((r) => r.status === 'mismatch').length
  const accounts = useAsync(fetchAccounts, 'accounts')
  const accountLabel = (ids: string[]) =>
    ids.map((id) => accounts.data?.find((a) => a.account_id === id)?.account_name ?? id).join(', ') || '—'
  // Puede haber una conciliación por cuenta en el mismo período: el resumen las considera todas.
  const latest = rows[0]
  const latestRows = rows.filter((r) => r.billing_period === latest?.billing_period)
  const latestOk = latestRows.every((r) => r.status === 'reconciled')
  const latestVariance = latestRows.reduce((sum, r) => sum + Math.abs(r.variance_amount), 0)

  return (
    <>
      <PageHeader
        eyebrow="Control de calidad"
        title="Conciliación"
        subtitle="Total de la factura detallada (CUR) frente a lo cargado en la plataforma, por período."
        actions={
          <>
            <AccountFilter />
            <RefreshButton loading={recon.loading} onClick={recon.reload} />
          </>
        }
      />
      {recon.error && (
        <div className="mb-4">
          <ErrorBanner error={recon.error} onRetry={recon.reload} />
        </div>
      )}

      <Explanation />

      {rows.length > 0 && (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Kpi
            icon={<IconClock size={18} />}
            label="Último período"
            value={fmtPeriod(latest.billing_period)}
            delta={{
              label: latestOk ? 'Conciliado' : 'Descuadre',
              tone: latestOk ? 'good' : 'bad',
            }}
            hint={fmtDateTime(latest.reconciled_at)}
          />
          <Kpi
            icon={<IconReconcile size={18} />}
            label="Varianza último período"
            value={fmtUsd(latestVariance)}
            hint="Diferencia entre la factura (CUR) y lo cargado"
          />
          <Kpi
            icon={mismatches > 0 ? <IconAlert size={18} /> : <IconShield size={18} />}
            accent={mismatches > 0 ? 'warning' : 'default'}
            label="Conciliaciones con descuadre"
            value={`${mismatches} de ${rows.length}`}
            hint={mismatches > 0 ? 'Hay que volver a procesarlas' : 'Todas cuadran'}
          />
        </div>
      )}

      <Card title="Historial de conciliación" bodyClassName="p-0">
        {recon.loading && !recon.data ? (
          <div className="p-4">
            <SkeletonRows rows={5} />
          </div>
        ) : rows.length === 0 && accountId ? (
          <EmptyState
            title="Sin conciliación todavía"
            description="Falta la primera factura detallada (CUR) de esta cuenta; AWS la entrega hasta 24 horas después de activarla. Mientras tanto, sus costos vienen de Cost Explorer."
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="Sin conciliaciones registradas"
            description="Tras cada carga de la factura detallada (CUR) se compara su total con lo guardado en la plataforma y se registra aquí el resultado: conciliado o descuadre con su varianza."
          />
        ) : (
          <div className={tableWrapCls}>
            <table className={tableCls}>
              <thead>
                <tr>
                  <th className={thCls}>Período</th>
                  <th className={thCls}>Cuenta</th>
                  <th className={thCls}>Estado</th>
                  <th className={`${thCls} text-right`}>Total facturado (CUR)</th>
                  <th className={`${thCls} text-right`}>Total en base de datos</th>
                  <th className={`${thCls} text-right`}>Varianza</th>
                  <th className={`${thCls} text-right`}>Neto amortizado (CUR)</th>
                  <th className={`${thCls} text-right`}>Filas (CUR)</th>
                  <th className={thCls}>ID de entrega</th>
                  <th className={thCls}>Conciliado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.billing_period}:${r.account_ids.join(',')}`} className={r.status === 'mismatch' ? 'bg-alerta-50/70 transition-colors hover:bg-alerta-50' : trCls}>
                    <td className={`${tdCls} font-semibold text-carbon`}>{fmtPeriod(r.billing_period)}</td>
                    <td className={tdCls}>{accountLabel(r.account_ids)}</td>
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
