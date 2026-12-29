/**
 * Traducciones de los valores que AWS y los sincronizadores entregan en inglés.
 * Un valor sin traducción se muestra tal cual, para no ocultar datos.
 */
const from =
  (map: Record<string, string>) =>
  (value: string): string =>
    map[value.toLowerCase()] ?? value

export const stateEs = from({
  active: 'Activo',
  available: 'Disponible',
  'in-use': 'En uso',
  running: 'En ejecución',
  stopped: 'Detenido',
  stopping: 'Deteniéndose',
  starting: 'Iniciando',
  pending: 'Pendiente',
  creating: 'Creándose',
  modifying: 'Modificándose',
  'backing-up': 'Respaldándose',
  upgrading: 'Actualizándose',
  rebooting: 'Reiniciándose',
  deleting: 'Eliminándose',
  deleted: 'Eliminado',
  terminated: 'Terminado',
  'shutting-down': 'Apagándose',
  enabled: 'Habilitado',
  disabled: 'Deshabilitado',
  inactive: 'Inactivo',
  failed: 'Con fallo',
  error: 'Con error',
  provisioning: 'Aprovisionándose',
  active_impaired: 'Activo con problemas',
  unattached: 'Sin asociar',
})

export const resourceTypeEs = from({
  'lambda:function': 'Función Lambda',
  's3:bucket': 'Depósito S3',
  'rds:db': 'Base de datos RDS',
  'rds:cluster': 'Clúster RDS',
  'ec2:instance': 'Instancia EC2',
  'ec2:volume': 'Volumen EBS',
  'ec2:elastic-ip': 'Dirección IP elástica',
  'ec2:natgateway': 'Puerta de enlace NAT',
  'elb:application': 'Balanceador de aplicaciones',
  'elb:network': 'Balanceador de red',
  'elb:gateway': 'Balanceador de puerta de enlace',
})

export const environmentEs = from({
  prod: 'Producción',
  production: 'Producción',
  staging: 'Preproducción',
  qa: 'Calidad',
  dev: 'Desarrollo',
  development: 'Desarrollo',
  sandbox: 'Pruebas',
  unassigned: 'Sin asignar',
})

const EVENTS: Record<string, string> = {
  RunInstances: 'Instancia EC2 creada',
  StartInstances: 'Instancia EC2 iniciada',
  StopInstances: 'Instancia EC2 detenida',
  TerminateInstances: 'Instancia EC2 terminada',
  CreateNatGateway: 'Puerta de enlace NAT creada',
  DeleteNatGateway: 'Puerta de enlace NAT eliminada',
  CreateVolume: 'Volumen EBS creado',
  DeleteVolume: 'Volumen EBS eliminado',
  CreateDBInstance: 'Base de datos RDS creada',
  ModifyDBInstance: 'Base de datos RDS modificada',
  DeleteDBInstance: 'Base de datos RDS eliminada',
  ModifyDBCluster: 'Clúster RDS modificado',
}

export function eventEs(name: string): string {
  const change = /^EC2 Instance State-change Notification:(.*)$/i.exec(name)
  if (change) return change[1] ? `Cambio de estado de instancia EC2: ${stateEs(change[1]).toLowerCase()}` : 'Cambio de estado de instancia EC2'
  return EVENTS[name] ?? name
}

export const configKeyEs = from({
  allocated_storage_gb: 'almacenamiento asignado (GB)',
  architectures: 'arquitecturas',
  attached_to: 'asociado a',
  az: 'zona de disponibilidad',
  cluster: 'clúster',
  connectivity: 'conectividad',
  create_time: 'fecha de creación',
  creation_date: 'fecha de creación',
  dns_name: 'nombre DNS',
  encrypted: 'cifrado',
  engine: 'motor',
  engine_mode: 'modo del motor',
  engine_version: 'versión del motor',
  instance_class: 'clase de instancia',
  instance_id: 'ID de instancia',
  instance_type: 'tipo de instancia',
  iops: 'IOPS',
  last_modified: 'última modificación',
  launch_time: 'fecha de inicio',
  lifecycle: 'modalidad de compra',
  members: 'miembros',
  memory_mb: 'memoria (MB)',
  multi_az: 'varias zonas de disponibilidad',
  network_interface_id: 'ID de interfaz de red',
  orphan: 'huérfano',
  platform: 'plataforma',
  private_ip: 'IP privada',
  public_ip: 'IP pública',
  publicly_accessible: 'acceso público',
  runtime: 'entorno de ejecución',
  scheme: 'esquema',
  serverless_v2_max_acu: 'ACU máximas (Serverless v2)',
  serverless_v2_min_acu: 'ACU mínimas (Serverless v2)',
  size_gb: 'tamaño (GB)',
  storage_type: 'tipo de almacenamiento',
  subnet_id: 'ID de subred',
  throughput: 'rendimiento (MB/s)',
  timeout_s: 'tiempo límite (s)',
  volume_type: 'tipo de volumen',
  vpc_id: 'ID de VPC',
  cpu_avg_7d_pct: 'CPU promedio de 7 días (%)',
  cpu_max_7d_pct: 'CPU máxima de 7 días (%)',
})

const configWordEs = from({
  public: 'pública',
  private: 'privada',
  provisioned: 'aprovisionado',
  serverless: 'sin servidor',
  'on-demand': 'bajo demanda',
  spot: 'de excedente (Spot)',
  internal: 'interno',
  'internet-facing': 'expuesto a internet',
})

export function configValueEs(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'boolean') return value ? 'sí' : 'no'
  if (typeof value === 'string') return configWordEs(value)
  if (Array.isArray(value)) return value.length ? value.map(configValueEs).join(', ') : '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** Opciones de los campos del simulador (la API recibe el código original). */
export const optionEs = from({
  rds_provisioned: 'RDS aprovisionado',
  aurora_provisioned: 'Aurora aprovisionado',
  aurora_serverless_v2: 'Aurora Serverless v2',
})

/** Nombres de los datos de entrada del simulador en la traza del cálculo. */
export const inputKeyEs = from({
  requests_per_month: 'invocaciones por mes',
  avg_duration_ms: 'duración promedio (ms)',
  memory_mb: 'memoria (MB)',
  architecture: 'arquitectura',
  instance_type: 'tipo de instancia',
  instance_count: 'número de instancias',
  hours_per_month: 'horas por mes',
  ebs_volume_type: 'tipo de volumen EBS',
  ebs_gb_per_instance: 'EBS por instancia (GB)',
  ebs_iops_per_instance: 'IOPS por volumen',
  public_ipv4_count: 'IPv4 públicas',
  deployment: 'modalidad',
  instance_class: 'clase de instancia',
  node_count: 'nodos',
  acu_avg: 'ACU promedio',
  storage_gb: 'almacenamiento (GB)',
  io_millions_per_month: 'E/S (millones por mes)',
  backup_gb: 'respaldo (GB)',
  nat_gateway_count: 'puertas de enlace NAT',
  nat_hours_per_month: 'horas de NAT por mes',
  nat_processed_gb: 'datos procesados por NAT (GB)',
  internet_egress_gb: 'salida a internet (GB)',
  cross_az_gb: 'tráfico entre zonas (GB)',
  storage_standard_gb: 'almacenamiento S3 Standard (GB)',
  storage_standard_ia_gb: 'almacenamiento S3 Standard-IA (GB)',
  storage_glacier_ir_gb: 'almacenamiento Glacier Instant Retrieval (GB)',
  storage_deep_archive_gb: 'almacenamiento Glacier Deep Archive (GB)',
  put_requests: 'solicitudes PUT',
  get_requests: 'solicitudes GET',
})

export const unitEs = from({
  request: 'solicitud',
  requests: 'solicitudes',
  '1k requests': 'mil solicitudes',
  'gb-second': 'GB-segundo',
  'lambda-gb-second': 'GB-segundo',
  'gb-mo': 'GB-mes',
  'iops-mo': 'IOPS-mes',
  'acu-hr': 'ACU-hora',
  '1m ios': 'millón de E/S',
  ios: 'E/S',
  hrs: 'hora',
  hour: 'hora',
})

const PRICE_KEYS: Record<string, string> = {
  'lambda.request': 'Lambda: solicitud',
  'lambda.gb_second': 'Lambda: GB-segundo',
  'ec2.instance_hour': 'EC2: hora de instancia',
  'ec2.public_ipv4_hour': 'IPv4 pública: hora',
  'ebs.gb_month': 'EBS: GB-mes',
  'ebs.iops_month': 'EBS: IOPS-mes',
  'rds.instance_hour': 'RDS: hora de instancia',
  'rds.storage_gb_month': 'RDS: almacenamiento GB-mes',
  'rds.io_million': 'RDS: millón de E/S',
  'rds.backup_gb_month': 'RDS: respaldo GB-mes',
  'aurora.instance_hour': 'Aurora: hora de instancia',
  'aurora.acu_hour': 'Aurora: ACU-hora',
  'aurora.storage_gb_month': 'Aurora: almacenamiento GB-mes',
  'aurora.io_million': 'Aurora: millón de E/S',
  'aurora.backup_gb_month': 'Aurora: respaldo GB-mes',
  's3.storage_gb_month': 'S3: almacenamiento GB-mes',
  's3.put_per_1000': 'S3: mil solicitudes PUT',
  's3.get_per_1000': 'S3: mil solicitudes GET',
  'vpc.nat_hour': 'NAT: hora',
  'vpc.nat_gb': 'NAT: GB procesado',
  'transfer.cross_az_gb': 'Tráfico entre zonas: GB',
  'transfer.egress_tier': 'Salida a internet, tramo en GB',
}

/** "ec2.instance_hour:t4g.small" → "EC2: hora de instancia (t4g.small)". */
export function priceKeyEs(key: string): string {
  const [base = key, ...detail] = key.split(':')
  const label = PRICE_KEYS[base]
  if (!label) return key
  return detail.length ? `${label} (${detail.join(':').replace('-inf', ' o más')})` : label
}
