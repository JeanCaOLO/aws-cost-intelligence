/**
 * Tipos de la base de datos escritos a mano a partir de
 * supabase/migrations/20261209000000_initial_schema.sql (mismo formato que `supabase gen types`).
 *
 * Notas:
 *  - Las columnas NUMERIC/BIGINT llegan desde PostgREST como `number` o `string`
 *    (según precisión/configuración), por eso se tipan `number | string` y se normalizan con `num()`.
 *  - DATE y TIMESTAMPTZ llegan como string ISO.
 *  - El frontend nunca inserta/actualiza: los workers y la API del simulador escriben omitiendo RLS.
 *    Insert/Update se declaran solo para cumplir el contrato genérico de supabase-js.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Numeric = number | string

type CostDailyFactsInsert = {
  id?: number
  billing_period: string
  usage_date: string
  account_id: string
  region?: string | null
  service_code: string
  usage_type: string
  operation?: string | null
  resource_id?: string | null
  line_item_type: string
  usage_amount?: Numeric
  pricing_unit?: string | null
  unblended_cost?: Numeric
  net_amortized_cost?: Numeric
  allocation_method?: string
  assigned_project?: string | null
  tags?: Json
}

type PricingCatalogInsert = {
  sku: string
  rate_code: string
  service_code: string
  region: string
  product_family?: string | null
  usage_type?: string | null
  attributes: Json
  unit: string
  begin_range?: Numeric | null
  end_range?: Numeric | null
  price_per_unit_usd: Numeric
  effective_date: string
  synced_at?: string | null
}

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '12'
  }
  public: {
    Tables: {
      finops_members: {
        Row: {
          user_id: string
          role: 'viewer' | 'admin'
          created_at: string
          must_change_password: boolean
        }
        Insert: {
          user_id: string
          role?: 'viewer' | 'admin'
          created_at?: string
        }
        Update: {
          user_id?: string
          role?: 'viewer' | 'admin'
          created_at?: string
        }
        Relationships: []
      }
      aws_accounts: {
        Row: {
          account_id: string
          account_name: string
          email: string | null
          environment: string | null
          business_unit: string | null
          role_arn: string
          is_active: boolean | null
          last_synced_at: string | null
        }
        Insert: {
          account_id: string
          account_name: string
          email?: string | null
          environment?: string | null
          business_unit?: string | null
          role_arn: string
          is_active?: boolean | null
          last_synced_at?: string | null
        }
        Update: {
          account_id?: string
          account_name?: string
          email?: string | null
          environment?: string | null
          business_unit?: string | null
          role_arn?: string
          is_active?: boolean | null
          last_synced_at?: string | null
        }
        Relationships: []
      }
      resources_inventory: {
        Row: {
          id: number
          account_id: string | null
          region: string
          service_code: string
          resource_type: string
          resource_arn: string
          resource_id: string
          state: string | null
          config: Json
          tags: Json
          utilization_metrics: Json
          first_seen_at: string | null
          last_seen_at: string | null
        }
        Insert: {
          id?: number
          account_id?: string | null
          region: string
          service_code: string
          resource_type: string
          resource_arn: string
          resource_id: string
          state?: string | null
          config?: Json
          tags?: Json
          utilization_metrics?: Json
          first_seen_at?: string | null
          last_seen_at?: string | null
        }
        Update: {
          id?: number
          account_id?: string | null
          region?: string
          service_code?: string
          resource_type?: string
          resource_arn?: string
          resource_id?: string
          state?: string | null
          config?: Json
          tags?: Json
          utilization_metrics?: Json
          first_seen_at?: string | null
          last_seen_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'resources_inventory_account_id_fkey'
            columns: ['account_id']
            isOneToOne: false
            referencedRelation: 'aws_accounts'
            referencedColumns: ['account_id']
          },
        ]
      }
      cost_daily_facts: {
        Row: {
          id: number
          billing_period: string
          usage_date: string
          account_id: string
          region: string | null
          service_code: string
          usage_type: string
          operation: string | null
          resource_id: string | null
          line_item_type: string
          usage_amount: Numeric
          pricing_unit: string | null
          unblended_cost: Numeric
          net_amortized_cost: Numeric
          allocation_method: 'direct' | 'shared_rule' | 'unallocated' | string
          assigned_project: string | null
          tags: Json
        }
        Insert: CostDailyFactsInsert
        Update: Partial<CostDailyFactsInsert>
        Relationships: []
      }
      /** Cuentas que ve cada viewer; la escribe solo el administrador de la base. */
      finops_member_accounts: {
        Row: { user_id: string; account_id: string; created_at: string }
        Insert: { user_id: string; account_id: string; created_at?: string }
        Update: { user_id?: string; account_id?: string; created_at?: string }
        Relationships: []
      }
      bill_reconciliation: {
        Row: {
          billing_period: string
          cur_assembly_id: string
          cur_row_count: Numeric
          cur_total_unblended: Numeric
          db_total_unblended: Numeric
          /** Columna generada: cur_total_unblended - db_total_unblended */
          variance_amount: Numeric | null
          cur_total_net_amortized: Numeric
          status: 'reconciled' | 'mismatch'
          /** Cuentas incluidas en el CUR conciliado. */
          account_ids: string[]
          reconciled_at: string | null
        }
        Insert: {
          billing_period: string
          cur_assembly_id: string
          cur_row_count: Numeric
          cur_total_unblended: Numeric
          db_total_unblended: Numeric
          cur_total_net_amortized: Numeric
          status: 'reconciled' | 'mismatch'
          reconciled_at?: string | null
        }
        Update: {
          billing_period?: string
          cur_assembly_id?: string
          cur_row_count?: Numeric
          cur_total_unblended?: Numeric
          db_total_unblended?: Numeric
          cur_total_net_amortized?: Numeric
          status?: 'reconciled' | 'mismatch'
          reconciled_at?: string | null
        }
        Relationships: []
      }
      live_resource_events: {
        Row: {
          event_id: string
          event_time: string
          account_id: string
          region: string
          service_code: string
          event_name: string
          resource_id: string | null
          hourly_cost_delta_usd: Numeric
          monthly_impact_usd: Numeric
          raw_detail: Json
          processed_at: string | null
        }
        Insert: {
          event_id: string
          event_time: string
          account_id: string
          region: string
          service_code: string
          event_name: string
          resource_id?: string | null
          hourly_cost_delta_usd?: Numeric
          monthly_impact_usd?: Numeric
          raw_detail?: Json
          processed_at?: string | null
        }
        Update: {
          event_id?: string
          event_time?: string
          account_id?: string
          region?: string
          service_code?: string
          event_name?: string
          resource_id?: string | null
          hourly_cost_delta_usd?: Numeric
          monthly_impact_usd?: Numeric
          raw_detail?: Json
          processed_at?: string | null
        }
        Relationships: []
      }
      live_hourly_burn_rate: {
        Row: {
          snapshot_hour: string
          account_id: string
          service_code: string
          estimated_hourly_usd: Numeric
          status: 'estimated_live' | 'superseded_by_cur'
          alert_triggered: boolean
        }
        Insert: {
          snapshot_hour: string
          account_id: string
          service_code: string
          estimated_hourly_usd?: Numeric
          status?: 'estimated_live' | 'superseded_by_cur'
          alert_triggered?: boolean
        }
        Update: {
          snapshot_hour?: string
          account_id?: string
          service_code?: string
          estimated_hourly_usd?: Numeric
          status?: 'estimated_live' | 'superseded_by_cur'
          alert_triggered?: boolean
        }
        Relationships: []
      }
      pricing_catalog_cache: {
        Row: {
          sku: string
          rate_code: string
          service_code: string
          region: string
          product_family: string | null
          usage_type: string | null
          attributes: Json
          unit: string
          begin_range: Numeric | null
          end_range: Numeric | null
          price_per_unit_usd: Numeric
          effective_date: string
          synced_at: string | null
        }
        Insert: PricingCatalogInsert
        Update: Partial<PricingCatalogInsert>
        Relationships: []
      }
      simulation_scenarios: {
        Row: {
          id: string
          name: string
          description: string | null
          target_region: string
          business_drivers: Json
          discount_profile: Json
          total_monthly_usd: Numeric
          created_by: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          name: string
          description?: string | null
          target_region?: string
          business_drivers?: Json
          discount_profile?: Json
          total_monthly_usd?: Numeric
          created_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          name?: string
          description?: string | null
          target_region?: string
          business_drivers?: Json
          discount_profile?: Json
          total_monthly_usd?: Numeric
          created_by?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      simulation_items: {
        Row: {
          id: string
          scenario_id: string | null
          service_code: string
          component_name: string
          inputs: Json
          formula_trace: Json
          monthly_cost_usd: Numeric
        }
        Insert: {
          id?: string
          scenario_id?: string | null
          service_code: string
          component_name: string
          inputs: Json
          formula_trace: Json
          monthly_cost_usd: Numeric
        }
        Update: {
          id?: string
          scenario_id?: string | null
          service_code?: string
          component_name?: string
          inputs?: Json
          formula_trace?: Json
          monthly_cost_usd?: Numeric
        }
        Relationships: [
          {
            foreignKeyName: 'simulation_items_scenario_id_fkey'
            columns: ['scenario_id']
            isOneToOne: false
            referencedRelation: 'simulation_scenarios'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      is_finops_member: { Args: never; Returns: boolean }
      is_finops_admin: { Args: never; Returns: boolean }
      /** SETOF DATE, más reciente primero. */
      cost_periods: { Args: never; Returns: string[] }
      /** JSONB: ver CostSummary en lib/api.ts. */
      cost_summary: { Args: { p_period?: string; p_account_id?: string }; Returns: Json }
      cost_daily: {
        Args: { p_period?: string; p_account_id?: string }
        Returns: { usage_date: string; unblended_cost: Numeric; net_amortized_cost: Numeric }[]
      }
      /** Cruce servicio × proyecto del período (proyecto '(sin proyecto)' si no está asignado). */
      cost_service_project: {
        Args: { p_period?: string; p_account_id?: string }
        Returns: { service_code: string; project: string; unblended_cost: Numeric; net_amortized_cost: Numeric }[]
      }
      /** JSONB: ver BurnRate en lib/api.ts. */
      live_burn_rate: { Args: { p_hours?: number; p_account_id?: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database['public']

export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row']
