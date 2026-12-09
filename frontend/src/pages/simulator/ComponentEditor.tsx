import { IconTrash } from '../../components/icons'
import type { SimulatorService } from '../../lib/simulator'
import { btnDanger, inputCls, labelCls } from '../../lib/styles'
import type { ItemDraft } from './form'

/** Formulario de un componente, construido dinámicamente desde la definición del servicio. */
export function ComponentEditor({
  index,
  item,
  service,
  services,
  errors,
  onChange,
  onChangeService,
  onRemove,
}: {
  index: number
  item: ItemDraft
  service: SimulatorService | undefined
  services: SimulatorService[]
  errors?: Record<string, string>
  onChange: (item: ItemDraft) => void
  onChangeService: (serviceCode: string) => void
  onRemove: () => void
}) {
  const id = (name: string) => `${item.key}-${name}`

  return (
    <div className="rounded-md border border-slate-200 bg-white">
      <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-3 py-2.5">
        <span className="mb-1.5 flex h-5 w-5 items-center justify-center rounded bg-slate-900 text-[11px] font-semibold text-white">
          {index + 1}
        </span>
        <div className="w-60">
          <label htmlFor={id('service')} className={labelCls}>
            Servicio
          </label>
          <select id={id('service')} className={inputCls} value={item.service_code} onChange={(e) => onChangeService(e.target.value)}>
            {services.map((s) => (
              <option key={s.service_code} value={s.service_code}>
                {s.label}
              </option>
            ))}
            {!service && <option value={item.service_code}>{item.service_code} (no disponible)</option>}
          </select>
        </div>
        <div className="min-w-48 flex-1">
          <label htmlFor={id('name')} className={labelCls}>
            Nombre del componente
          </label>
          <input
            id={id('name')}
            className={inputCls}
            maxLength={128}
            placeholder={service?.label ?? 'Componente'}
            value={item.component_name}
            onChange={(e) => onChange({ ...item, component_name: e.target.value })}
          />
        </div>
        <button type="button" className={`${btnDanger} mb-0.5`} onClick={onRemove} title="Quitar componente">
          <IconTrash size={14} /> Quitar
        </button>
      </div>

      {service ? (
        <div className="px-3 py-3">
          {service.description && <p className="mb-2 text-xs text-slate-500">{service.description}</p>}
          <div className="grid grid-cols-1 gap-x-3 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {service.inputs.map((spec) => {
              const value = item.inputs[spec.name]
              const error = errors?.[spec.name]
              const setValue = (v: string | boolean) => onChange({ ...item, inputs: { ...item.inputs, [spec.name]: v } })
              const fieldId = id(spec.name)
              const describedBy = spec.help || error ? `${fieldId}-help` : undefined

              if (spec.type === 'boolean') {
                return (
                  <div key={spec.name} className="flex items-start gap-2 pt-5">
                    <input
                      id={fieldId}
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-slate-300"
                      checked={value === true}
                      onChange={(e) => setValue(e.target.checked)}
                      aria-describedby={describedBy}
                    />
                    <div>
                      <label htmlFor={fieldId} className="text-xs font-medium text-slate-700">
                        {spec.label}
                      </label>
                      {spec.help && (
                        <p id={describedBy} className="text-[11px] text-slate-400">
                          {spec.help}
                        </p>
                      )}
                    </div>
                  </div>
                )
              }

              return (
                <div key={spec.name}>
                  <label htmlFor={fieldId} className={labelCls}>
                    {spec.label}
                    {spec.unit && <span className="ml-1 font-normal text-slate-400">({spec.unit})</span>}
                  </label>
                  {spec.type === 'select' ? (
                    <select
                      id={fieldId}
                      className={inputCls}
                      value={typeof value === 'string' ? value : ''}
                      onChange={(e) => setValue(e.target.value)}
                      aria-describedby={describedBy}
                    >
                      {(spec.options ?? []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={fieldId}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={spec.min}
                      className={`${inputCls} tabular ${error ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20' : ''}`}
                      value={typeof value === 'string' ? value : ''}
                      onChange={(e) => setValue(e.target.value)}
                      aria-invalid={Boolean(error)}
                      aria-describedby={describedBy}
                    />
                  )}
                  {(error || spec.help) && (
                    <p id={describedBy} className={`mt-0.5 text-[11px] ${error ? 'text-red-600' : 'text-slate-400'}`}>
                      {error ?? spec.help}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
          {service.formula && (
            <p className="mt-3 truncate font-mono text-[11px] text-slate-400" title={service.formula}>
              {service.formula}
            </p>
          )}
        </div>
      ) : (
        <p className="px-3 py-3 text-xs text-amber-700">
          El servicio {item.service_code} no está disponible en la API del simulador. Cámbialo o quita el componente.
        </p>
      )}
    </div>
  )
}
