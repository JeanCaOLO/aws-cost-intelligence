import { Fragment, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { IconChevron, IconSearch } from '../components/icons'
import { Badge, Card, EmptyState, ErrorBanner, FilterBar, PageHeader, RefreshButton, SkeletonRows } from '../components/ui'
import { fetchAccounts, fetchInventory, fetchInventoryFacets, INVENTORY_LIMIT, type InventoryResource } from '../lib/api'
import type { Json } from '../lib/database.types'
import { fmtDateTime, fmtRelative } from '../lib/format'
import { btnPrimary, btnGhost, inputCls, labelCls, tableCls, tableWrapCls, tdCls, thCls } from '../lib/styles'
import { useAsync } from '../lib/useAsync'

const RUNNING = new Set(['running', 'available', 'active', 'in-use', 'enabled'])
const STOPPED = new Set(['stopped', 'stopping', 'deleting', 'terminated', 'deleted', 'disabled'])

function StateBadge({ state }: { state: string | null }) {
  if (!state) return <span className="text-slate-400">—</span>
  const s = state.toLowerCase()
  return <Badge tone={RUNNING.has(s) ? 'good' : STOPPED.has(s) ? 'neutral' : 'info'}>{state}</Badge>
}

function tagEntries(tags: Json): [string, string][] {
  if (!tags || typeof tags !== 'object' || Array.isArray(tags)) return []
  return Object.entries(tags).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
}

function JsonBlock({ title, value }: { title: string; value: Json }) {
  const empty = !value || (typeof value === 'object' && Object.keys(value).length === 0)
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      {empty ? (
        <div className="text-xs text-slate-400">Sin datos</div>
      ) : (
        <pre className="scroll-fino max-h-56 overflow-auto rounded-xl bg-carbon p-3 font-mono text-[11px] leading-relaxed text-marca-100 ring-1 ring-black/5">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  )
}

function ResourceRow({ r, accountName, zebra }: { r: InventoryResource; accountName?: string; zebra?: boolean }) {
  const [open, setOpen] = useState(false)
  const tags = tagEntries(r.tags)
  return (
    <Fragment>
      <tr
        className={`cursor-pointer transition-colors hover:bg-cebra-hover ${open ? 'bg-marca-50/70' : zebra ? 'bg-cebra/70' : ''}`}
        onClick={() => setOpen((o) => !o)}
      >
        <td className={`${tdCls} w-6 pr-0`}>
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? 'Contraer' : 'Expandir'}
            className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${open ? 'bg-marca-700 text-white' : 'text-slate-400 hover:bg-slate-100'}`}
          >
            <IconChevron size={14} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
          </button>
        </td>
        <td className={`${tdCls} max-w-72`}>
          <div className="truncate font-mono text-xs font-semibold text-carbon" title={r.resource_id}>
            {r.resource_id}
          </div>
          <div className="truncate text-[11px] text-slate-400">{r.resource_type}</div>
        </td>
        <td className={tdCls}>
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{r.service_code}</span>
        </td>
        <td className={tdCls}>
          <div>{accountName ?? r.account_id ?? '—'}</div>
          <div className="text-[11px] text-slate-400">{r.region}</div>
        </td>
        <td className={tdCls}>
          <StateBadge state={r.state} />
        </td>
        <td className={`${tdCls} max-w-64`}>
          {tags.length === 0 ? (
            <Badge tone="warn" title="Recurso sin etiquetas: no se puede asignar a un proyecto">
              Sin tags
            </Badge>
          ) : (
            <div className="flex flex-wrap gap-1">
              {tags.slice(0, 3).map(([k, v]) => (
                <span key={k} className="max-w-40 truncate rounded-md bg-marca-50 px-1.5 py-0.5 text-[11px] text-marca-800 ring-1 ring-marca-100 ring-inset" title={`${k}=${v}`}>
                  {k}={v}
                </span>
              ))}
              {tags.length > 3 && <span className="text-[11px] text-slate-400">+{tags.length - 3}</span>}
            </div>
          )}
        </td>
        <td className={tdCls} title={fmtDateTime(r.last_seen_at)}>
          {fmtRelative(r.last_seen_at)}
        </td>
      </tr>
      {open && (
        <tr className="bg-marca-50/40">
          <td className="border-b border-slate-100" />
          <td colSpan={6} className="border-b border-slate-100 px-4 py-4">
            <div className="mb-2 break-all font-mono text-[11px] text-slate-500">{r.resource_arn}</div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <JsonBlock title="Configuración" value={r.config} />
              <JsonBlock title="Tags" value={r.tags} />
              <JsonBlock title="Métricas de utilización" value={r.utilization_metrics} />
            </div>
            <div className="mt-2 text-[11px] text-slate-400">
              Visto por primera vez {fmtDateTime(r.first_seen_at)} · última vez {fmtDateTime(r.last_seen_at)}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  )
}

export default function InventoryPage() {
  const [params, setParams] = useSearchParams()
  const accountId = params.get('account') ?? ''
  const serviceCode = params.get('service') ?? ''
  const state = params.get('state') ?? ''
  const search = params.get('q') ?? ''
  const [searchInput, setSearchInput] = useState(search)

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }

  const accounts = useAsync(fetchAccounts, 'accounts')
  const facets = useAsync(fetchInventoryFacets, 'facets')
  const inventory = useAsync(
    () => fetchInventory({ accountId, serviceCode, state, search }),
    `inv:${accountId}:${serviceCode}:${state}:${search}`,
  )

  const accountNames = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.account_id, a.account_name])),
    [accounts.data],
  )
  const filtered = Boolean(accountId || serviceCode || state || search)
  const rows = inventory.data ?? []

  function onSearch(e: FormEvent) {
    e.preventDefault()
    update({ q: searchInput.trim() })
  }

  return (
    <>
      <PageHeader
        eyebrow="Recursos vivos"
        title="Inventario"
        subtitle="Recursos vivos detectados por Resource Explorer, EventBridge y las APIs Describe."
        actions={
          <RefreshButton
            loading={inventory.loading}
            onClick={() => {
              inventory.reload()
              facets.reload()
            }}
          />
        }
      />

      <FilterBar as="form" onSubmit={onSearch}>
        <div className="w-56">
          <label htmlFor="f-account" className={labelCls}>
            Cuenta
          </label>
          <select id="f-account" className={inputCls} value={accountId} onChange={(e) => update({ account: e.target.value })}>
            <option value="">Todas</option>
            {(accounts.data ?? []).map((a) => (
              <option key={a.account_id} value={a.account_id}>
                {a.account_name} ({a.account_id})
              </option>
            ))}
          </select>
        </div>
        <div className="w-48">
          <label htmlFor="f-service" className={labelCls}>
            Servicio
          </label>
          <select id="f-service" className={inputCls} value={serviceCode} onChange={(e) => update({ service: e.target.value })}>
            <option value="">Todos</option>
            {(facets.data?.services ?? []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            {serviceCode && !facets.data?.services.includes(serviceCode) && <option value={serviceCode}>{serviceCode}</option>}
          </select>
        </div>
        <div className="w-40">
          <label htmlFor="f-state" className={labelCls}>
            Estado
          </label>
          <select id="f-state" className={inputCls} value={state} onChange={(e) => update({ state: e.target.value })}>
            <option value="">Todos</option>
            {(facets.data?.states ?? []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            {state && !facets.data?.states.includes(state) && <option value={state}>{state}</option>}
          </select>
        </div>
        <div className="min-w-56 flex-1">
          <label htmlFor="f-search" className={labelCls}>
            ID de recurso contiene
          </label>
          <div className="relative">
            <IconSearch size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
            <input
              id="f-search"
              type="search"
              className={`${inputCls} pl-9`}
              placeholder="i-0abc…, db-…, vol-…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
        </div>
        <button type="submit" className={btnPrimary}>
          Buscar
        </button>
        {filtered && (
          <button
            type="button"
            className={`${btnGhost} min-h-10`}
            onClick={() => {
              setSearchInput('')
              setParams(new URLSearchParams(), { replace: true })
            }}
          >
            Limpiar filtros
          </button>
        )}
      </FilterBar>

      {inventory.error && (
        <div className="mb-4">
          <ErrorBanner error={inventory.error} onRetry={inventory.reload} />
        </div>
      )}

      <Card
        bodyClassName="p-0"
        title="Recursos"
        subtitle={
          inventory.data
            ? rows.length >= INVENTORY_LIMIT
              ? `Mostrando los ${INVENTORY_LIMIT} vistos más recientemente; refina los filtros para acotar.`
              : `${rows.length} recursos`
            : undefined
        }
      >
        {inventory.loading && !inventory.data ? (
          <div className="p-4">
            <SkeletonRows rows={6} />
          </div>
        ) : rows.length === 0 ? (
          filtered ? (
            <EmptyState compact title="Ningún recurso coincide con los filtros" />
          ) : (
            <EmptyState
              title="El inventario está vacío"
              description="El worker de inventario aún no ha registrado recursos. Aparecerán aquí con su estado, configuración, etiquetas y métricas de utilización."
            />
          )
        ) : (
          <div className={tableWrapCls}>
            <table className={tableCls}>
              <thead>
                <tr>
                  <th className={thCls} />
                  <th className={thCls}>Recurso</th>
                  <th className={thCls}>Servicio</th>
                  <th className={thCls}>Cuenta / región</th>
                  <th className={thCls}>Estado</th>
                  <th className={thCls}>Tags</th>
                  <th className={thCls}>Última vez visto</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <ResourceRow
                    key={r.id}
                    r={r}
                    zebra={i % 2 === 1}
                    accountName={r.account_id ? accountNames.get(r.account_id) : undefined}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
