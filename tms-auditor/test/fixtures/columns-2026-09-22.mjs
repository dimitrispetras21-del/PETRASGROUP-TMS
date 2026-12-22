// Column catalog of the production tables the checks read — transcribed from ONE read-only
// information_schema.columns query (22/9/2026, Supabase MCP). Names + types only: no rows, no data.
// build-schema.mjs turns this into schema.sql for PGlite. Keeping the local schema = production schema is
// what makes "the check SQL runs locally" mean something (catalog query 2 proved 64/64 run in production).
// Views dl_v_rt_gap / pl_v_order_gate become TABLES locally (their definitions are not needed by the checks).
const R = (prefix, n, ty, suffix = '') => Array.from({ length: n }, (_, i) => [`${prefix}${i + 1}${suffix}`, ty]);
export const SNAPSHOT = '2026-09-22 information_schema.columns (public)';
export const TABLES = {
  app_errors: [['id', 'int8!'], ['actor', 'text'], ['message', 'text!'], ['stack', 'text'], ['page', 'text'], ['user_agent', 'text'], ['sw_version', 'text'], ['created_at', 'timestamptz!']],
  audit_log: [['id', 'int8!'], ['actor', 'text!'], ['role', 'text!'], ['action', 'text!'], ['table_name', 'text!'], ['record_id', 'text'], ['before_data', 'jsonb'], ['after_data', 'jsonb'], ['created_at', 'timestamptz!']],
  consolidated_loads: [['id', 'int8!'], ['legacy_id', 'text'], ['name', 'text'], ['load_date', 'date'], ['direction', 'text'], ['status', 'text'], ['total_pallets', 'numeric'], ['goods', 'text'], ['temperature_c', 'numeric'], ['loading_datetime', 'date'], ['delivery_datetime', 'date'], ['notes', 'text'], ['groupage_id', 'text'], ['matched_order_id', 'text'], ['is_groupage', 'bool'], ['partner_truck_plates', 'text'], ['partner_rate', 'numeric'],
    ...R('pallets_', 10, 'numeric'), ['client_id', 'int8'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['driver_id', 'int8'], ['partner_id', 'int8'],
    ...R('loading_location_', 10, 'int8', '_id'), ...R('delivery_location_', 10, 'int8', '_id'), ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz']],
  ct_cost_docs: [['id', 'int8!'], ['source', 'text!'], ['entity', 'text'], ['invoice_no', 'text'], ['period_from', 'date'], ['period_to', 'date'], ['total_gross', 'numeric'], ['status', 'text!'], ['file_url', 'text'], ['created_by', 'text!'], ['created_at', 'timestamptz!'], ['zip_sha256', 'text'], ['lines_total', 'int4'], ['lines_sure', 'int4'], ['lines_corrected', 'int4'], ['lines_unallocated', 'int4'], ['parser_version', 'text'], ['vat_refund', 'numeric'], ['lines_deleted', 'int4!']],
  ct_cost_lines: [['id', 'int8!'], ['doc_id', 'int8'], ['rt_id', 'int8'], ['category', 'text!'], ['toll_country', 'bpchar'], ['net', 'numeric!'], ['vat', 'numeric!'], ['line_date', 'date'], ['plate_raw', 'text'], ['truck_id', 'int8'], ['km_reading', 'int4'], ['liters', 'numeric'], ['station', 'text'], ['alloc_status', 'text!'], ['note', 'text'], ['created_by', 'text!'], ['created_at', 'timestamptz!'], ['import_key', 'text'], ['trailer_id', 'int8'], ['fuel_source', 'text'], ['pay_source', 'text!'], ['details', 'jsonb']],
  ct_round_trips: [['id', 'int8!'], ['code', 'text!'], ['scope', 'text!'], ['trip_type', 'text!'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['driver_id', 'int8'], ['partner_id', 'int8'], ['date_start', 'date!'], ['date_end', 'date'], ['status', 'text!'], ['closed_at', 'timestamptz'], ['total_km', 'int4'], ['source', 'text!'], ['created_by', 'text!'], ['created_at', 'timestamptz!'], ['updated_at', 'timestamptz!'], ['notes', 'text']],
  ct_rt_legs: [['id', 'int8!'], ['rt_id', 'int8!'], ['direction', 'text!'], ['order_id', 'int8'], ['nat_load_id', 'int8'], ['seq', 'int2']],
  dl_entries: [['id', 'int8!'], ['driver_id', 'int8!'], ['entry_type', 'text!'], ['entry_date', 'date!'], ['date_end', 'date'], ['route', 'text'], ['rt_id', 'int8'], ['trip_value', 'numeric'], ['advance', 'numeric'], ['expenses', 'numeric'], ['amount', 'numeric'], ['balance_delta', 'numeric'], ['source', 'text!'], ['import_batch', 'uuid'], ['needs_review', 'bool!'], ['review_note', 'text'], ['note', 'text'], ['deleted_at', 'timestamptz'], ['deleted_reason', 'text'], ['created_by', 'text!'], ['created_at', 'timestamptz!'], ['updated_at', 'timestamptz!'], ['expenses_auto', 'bool!'],
    ['local_move_id', 'int8']],   // + 060 (DRAFT, local relay)
  dl_v_rt_gap: [['rt_id', 'int8'], ['code', 'text'], ['driver_id', 'int8'], ['date_start', 'date']],
  drivers: [['id', 'int8!'], ['legacy_id', 'text'], ['full_name', 'text!'], ['phone', 'text'], ['type', 'text'], ['license_number', 'text'], ['license_expiry', 'date'], ['active', 'bool'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz']],
  facade_unknown_fields: [['id', 'int8!'], ['day', 'date!'], ['table_name', 'text!'], ['field_label', 'text!'], ['kind', 'text!'], ['method', 'text!'], ['role', 'text!'], ['actor', 'text!'], ['count', 'int8!'], ['first_seen', 'timestamptz!'], ['last_seen', 'timestamptz!'], ['sample_path', 'text']],
  groupage_lines: [['id', 'int8!'], ['legacy_id', 'text'], ['name', 'text'], ['reference', 'text'], ['pallets', 'numeric'], ['loading_date', 'date'], ['delivery_date', 'date'], ['direction', 'text'], ['status', 'text'], ['goods', 'text'], ['temperature_c', 'numeric'], ['notes', 'text'], ['loading_location_id', 'int8'], ['delivery_location_id', 'int8'], ['order_id', 'int8'], ['national_order_id', 'int8'], ['cons_load_id', 'int8'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz']],
  local_moves: [['id', 'int8!'], ['move_date', 'date!'], ['sequence', 'int2!'], ['driver_id', 'int8'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['partner_id', 'int8'], ['from_location_id', 'int8'], ['to_location_id', 'int8'], ['description', 'text'], ['pallets', 'numeric'], ['time_from', 'text'], ['time_to', 'text'], ['parent_nat_load_id', 'int8'], ['parent_order_id', 'int8'], ['status', 'text!'], ['notes', 'text'], ['created_at', 'timestamptz!'], ['updated_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['legacy_id', 'text'],
    ['move_kind', 'text!']],   // + 060 (DRAFT, local relay)
  locations: [['id', 'int8!'], ['legacy_id', 'text'], ['name', 'text!'], ['address', 'text'], ['city', 'text'], ['country', 'text'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['opening_hours', 'text'], ['delivery_days', 'text'], ['latitude', 'numeric'], ['longitude', 'numeric'], ['type', 'text'], ['state_province', 'text'], ['type_raw', 'text'], ['notes', 'text'], ['tags', '_text'], ['phone', 'text']],
  national_loads: [['id', 'int8!'], ['legacy_id', 'text'], ['name', 'text'], ['direction', 'text'], ['status', 'text'], ['goods', 'text'], ['client', 'text'], ['total_pallets', 'numeric'], ['temperature_c', 'numeric'], ['loading_datetime', 'timestamptz'], ['delivery_datetime', 'timestamptz'], ['actual_delivery_date', 'date'], ['reference', 'text'], ['matched_load', 'text'], ['is_partner_trip', 'bool'], ['partner_truck_plates', 'text'], ['partner_rate', 'numeric'], ['pallet_exchange', 'bool'], ['notes', 'text'], ['source_type', 'text'], ['source_order_id', 'int8'], ['source_cons_load_id', 'int8'], ['source_orders_raw', 'text'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['driver_id', 'int8'], ['partner_id', 'int8'],
    ...R('pickup_location_', 10, 'int8', '_id'), ...R('delivery_location_', 10, 'int8', '_id'), ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['loading_appointment', 'text'], ['delivery_appointment', 'text'], ['source_national_order_id', 'int8']],
  national_orders: [['id', 'int8!'], ['legacy_id', 'text'], ['direction', 'text'], ['status', 'text'], ['goods', 'text'], ['reference', 'text'], ['notes', 'text'], ['price', 'numeric'], ['partner_rate', 'numeric'], ['loading_datetime', 'date'], ['delivery_datetime', 'date'], ['actual_delivery_date', 'date'], ['veroia_switch', 'bool'], ['national_groupage', 'bool'], ['is_partner_trip', 'bool'], ['client_id', 'int8'], ['partner_id', 'int8'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['driver_id', 'int8'], ['source_order_id', 'int8'],
    ...R('pickup_location_', 10, 'int8', '_id'), ...R('delivery_location_', 10, 'int8', '_id'), ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['type', 'text'], ['pallets', 'numeric'], ['temperature_c', 'numeric'], ['pallet_exchange', 'bool'], ['invoiced', 'bool'], ['invoice_number', 'text'], ['invoice_date', 'date'], ['partner_truck_plates', 'text'], ['groupage_id', 'text'], ['matched_order_id', 'text'], ['ops_status', 'text'], ['delivery_performance', 'text'], ['ops_notes', 'text'], ['postponed_to', 'date'], ['eta', 'text'], ['assigned_at', 'timestamptz'], ['cmr_photo_received', 'bool'], ['client_notified', 'bool'], ['docs_ready', 'bool'], ['temp_ok', 'bool'], ['driver_notified', 'bool'], ['second_card', 'bool'], ['advance_paid', 'numeric'], ['self_delivery', 'bool!']],   // + 101 (executed 2/11/2026, self delivery)
  order_stops: [['id', 'int8!'], ['legacy_id', 'text'], ['stop_label', 'text'], ['stop_number', 'numeric'], ['stop_type', 'text'], ['datetime', 'date'], ['pallets', 'numeric'], ['temperature', 'numeric'], ['reference', 'text'], ['goods', 'text'], ['notes', 'text'], ['pallet_sheet_ok', 'bool'], ['pallets_loaded', 'numeric'], ['pallets_exchanged', 'numeric'], ['location_id', 'int8'], ['client_at_stop_id', 'int8'], ['order_id', 'int8'], ['national_order_id', 'int8'], ['national_load_id', 'int8'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['completed_at', 'timestamptz'], ['completed_by', 'text'], ['performance', 'text']],
  orders: [['id', 'int8!'], ['legacy_id', 'text'], ['brand', 'text'], ['order_type', 'text'], ['direction', 'text'], ['status', 'text'], ['ops_status', 'text'], ['invoice_status', 'text'], ['delivery_performance', 'text'], ['carrier_type', 'text'], ['refrigerator_mode', 'text'], ['pallet_type', 'text'], ['price', 'numeric'], ['partner_rate', 'numeric'], ['advance_paid', 'numeric'], ['goods', 'text'], ['gross_weight_kg', 'numeric'], ['temperature_c', 'numeric'], ['reference', 'text'], ['groupage_id', 'text'], ['matched_import_id', 'text'], ['partner_truck_plates', 'text'], ['eta', 'text'], ['invoice_number', 'text'], ['notes', 'text'], ['ops_notes', 'text'], ['high_risk_auto_flag', 'text'], ['loading_datetime', 'date'], ['delivery_datetime', 'date'], ['cross_dock_date', 'date'], ['postponed_to', 'date'], ['actual_delivery_date', 'date'], ['invoice_date', 'date'], ['assigned_at', 'timestamptz'],
    ['pallet_exchange', 'bool'], ['temp_check', 'bool'], ['docs_ready', 'bool'], ['pallet_exchange_confirmed', 'bool'], ['sms_to_driver', 'bool'], ['money_confirmed', 'bool'], ['client_updated', 'bool'], ['done', 'bool'], ['veroia_switch', 'bool'], ['high_risk_flag', 'bool'], ['national_order_created', 'bool'], ['invoiced', 'bool'], ['national_groupage', 'bool'], ['is_partner_trip', 'bool'], ['pallet_sheet_1_uploaded', 'bool'], ['pallet_sheet_2_uploaded', 'bool'], ['cmr_photo_received', 'bool'], ['client_notified', 'bool'], ['temp_ok', 'bool'], ['driver_notified', 'bool'], ['second_card', 'bool'],
    ['client_id', 'int8'], ['partner_id', 'int8'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['driver_id', 'int8'],
    ...R('loading_location_', 10, 'int8', '_id'), ...R('unloading_location_', 10, 'int8', '_id'), ['veroia_crossdock_id', 'int8'],
    ...R('loading_pallets_', 10, 'numeric'), ...R('unloading_pallets_', 10, 'numeric'),
    ...R('loading_datetime_', 10, 'date').slice(1), ...R('unloading_datetime_', 10, 'date'),
    ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['group_id', 'text'], ['rotation_id', 'text'], ['vs_cd_date', 'date'], ['plan_week_start', 'date'], ['parent_order_id', 'int8'], ['leg_no', 'int2'], ['self_delivery', 'bool!']],   // + 101 (executed 2/11/2026, self delivery)
  pl_movements: [['id', 'int8!'], ['code', 'text!'], ['movement_date', 'date!'], ['counterparty_type', 'text!'], ['client_id', 'int8'], ['partner_id', 'int8'], ['location_id', 'int8'], ['event_type', 'text!'], ['taken', 'int4!'], ['given', 'int4!'], ['order_stop_id', 'int8'], ['cons_load_id', 'int8'], ['sheet_url', 'text'], ['sheet_source', 'text'], ['status', 'text!'], ['reversal_of', 'int8'], ['reason', 'text'], ['notes', 'text'], ['created_by', 'text!'], ['created_at', 'timestamptz!'], ['confirmed_by', 'text'], ['confirmed_at', 'timestamptz'], ['order_id', 'int8']],
  pl_v_order_gate: [['order_rec', 'text'], ['order_id', 'int8'], ['loading_stops', 'int8'], ['covered_stops', 'int8'], ['sheets_ok', 'bool']],
  ramp: [['id', 'int8!'], ['legacy_id', 'text'], ['plan_date', 'date'], ['event_time', 'timestamptz'], ['type', 'text'], ['status', 'text'], ['pallets', 'int4'], ['goods', 'text'], ['supplier_client', 'text'], ['notes', 'text'], ['postponed_to', 'date'], ['ramp_category', 'text'], ['stock_status', 'text'], ['temperature', 'text'], ['loading_points', 'text'], ['delivery_points', 'text'], ['is_veroia_switch', 'bool'], ['temp_checked', 'bool'], ['pallets_counted', 'bool'], ['goods_staged', 'bool'], ['temp_set', 'bool'],
    ...[1, 2, 3, 4, 5].flatMap((i) => [[`stop_client_${i}`, 'text'], [`stop_location_${i}`, 'text'], [`stop_temp_${i}`, 'text'], [`stop_ref_${i}`, 'text'], [`stop_pallets_${i}`, 'int4']]),
    ['driver_id', 'int8'], ['truck_id', 'int8'], ['order_id', 'int8'], ['national_order_id', 'int8'], ['trip_id', 'int8'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['national_load_id', 'int8']],
  trailers: [['id', 'int8!'], ['legacy_id', 'text'], ['license_plate', 'text!'], ['active', 'bool'], ['kteo_expiry', 'date'], ['insurance_expiry', 'date'], ['frc_expiry', 'date'], ['notes', 'text'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['brand', 'text'], ['model', 'text'], ['year', 'int4'], ['trailer_type', 'text'], ['vin', 'text'], ['tare_weight_kg', 'int4'], ['country', 'text']],
  trucks: [['id', 'int8!'], ['legacy_id', 'text'], ['license_plate', 'text!'], ['brand', 'text'], ['model', 'text'], ['active', 'bool'], ['kteo_expiry', 'date'], ['kek_expiry', 'date'], ['insurance_expiry', 'date'], ['insurance_partner', 'text'], ['notes', 'text'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['euro_standard', 'text'], ['year', 'int4'], ['tare_weight_kg', 'int4'], ['vin', 'text'], ['tachograph_expiry', 'date'], ['next_maintenance', 'date'], ['country', 'text']],
};
// Synthetic, NOT from production: exists only so the role test can prove tms_reader cannot read it.
export const SYNTHETIC = { users: [['id', 'int8!'], ['username', 'text!'], ['password_hash', 'text!'], ['role', 'text!']] };
// SYNTHETIC from DRAFT 057 (worker/migrations/057_stock_lots.sql), until it runs: the stock-lot table, the two
// piece columns and the three views the S-checks (and B-15) read. Not in the 22/9 snapshot because they do not exist
// in production yet; without them those checks cannot run locally. Views become TABLES here, like dl_v_rt_gap above.
// Names/types are read from the 057 text (CREATE TABLE §1, ADD COLUMN §2, view select lists §4), not from a catalog.
// After 057 runs: re-snapshot them from information_schema into TABLES and delete this block (principle 8).
export const DRAFT_057 = {
  tables: {
    stock_lots: [['id', 'int8!'], ['legacy_id', 'text!'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['warehouse_charge', 'numeric'], ['closed_note', 'text'], ['closed_at', 'timestamptz'], ['created_at', 'timestamptz!'], ['deleted_at', 'timestamptz']],
    stock_v_pieces: [['lot_id', 'int8'], ['piece_kind', 'text'], ['piece_id', 'int8'], ['piece_rec', 'text'], ['client_id', 'int8'], ['pickup_location_id', 'int8'], ['pallets', 'numeric'], ['status', 'text'], ['loading_date', 'date'], ['delivered', 'bool'], ['delivered_on', 'date'], ['on_truck', 'bool'], ['created_at', 'timestamptz']],
    stock_v_lots: [['id', 'int8'], ['legacy_id', 'text'], ['deleted_at', 'timestamptz'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['lot_no', 'int8'], ['source_kind', 'text'],
      ['reference', 'text'], ['source_notes', 'text'], ['client_id', 'int8'], ['client_rec', 'text'], ['client_name', 'text'],
      ['warehouse_location_id', 'int8'], ['warehouse_rec', 'text'], ['warehouse_name', 'text'], ['warehouse_city', 'text'], ['warehouse_country', 'text'],
      ['intake_partner_id', 'int8'], ['intake_status', 'text'], ['intake_delivered', 'bool'], ['received_on', 'date'], ['ops_status', 'text'],
      ['stock_pallets', 'numeric'], ['drawn_pallets', 'numeric'], ['remaining_pallets', 'numeric'], ['delivered_pallets', 'numeric'], ['written_off_pallets', 'numeric'],
      ['pieces', 'int8'], ['pieces_delivered', 'int8'], ['pieces_without_truck', 'int8'], ['pieces_moving', 'int8'], ['last_piece_delivered', 'date'],
      ['closed_note', 'text'], ['closed_at', 'timestamptz'], ['complete', 'bool'], ['completed_on', 'date'], ['invoiced', 'bool']],
    stock_v_lot_money: [['lot_id', 'int8'], ['lot_rec', 'text'], ['source_kind', 'text'], ['source_id', 'int8'], ['source_rec', 'text'], ['price', 'numeric'], ['partner_cost', 'numeric'], ['has_assignment', 'bool'],
      ['warehouse_charge', 'numeric'], ['charge_total', 'numeric'], ['net', 'numeric'], ['total_pallets', 'numeric'], ['per_pallet', 'numeric'], ['drawn_pallets', 'numeric'], ['allocated_amount', 'numeric'], ['remaining_pallets', 'numeric'],
      ['in_stock_amount', 'numeric'], ['written_off_pallets', 'numeric'], ['written_off_amount', 'numeric'], ['closed_at', 'timestamptz'], ['allocation_status', 'text']],
  },
  columns: { orders: [['stock_lot_id', 'int8']], national_orders: [['stock_lot_id', 'int8']] },
};
// SYNTHETIC from 071 (executed 22/10, after the 22/9 snapshot), DRAFT 072b and DRAFT 073: the v5 tables, the 071
// columns, the vehicle segments of 072b and the views the F3 checks (B-78..B-93) read. Views become TABLES here, like
// DRAFT_057. Names/types from the 071, 072b and 073 texts; model stays nullable (the live NOT NULL DEFAULT 1 would
// refuse the inserts of tests that predate it). Written to schema-v5.sql, loaded by createDb unless { v5: false }
// (the 071/072/072b/073 harnesses apply 071 themselves). After the next snapshot of information_schema: move them into
// TABLES and delete this block (principle 8).
export const V5_073 = {
  tables: {
    shipments: [['id', 'int8!'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['order_stop_id', 'int8'], ['origin_location_id', 'int8'],
      ['dest_location_id', 'int8'], ['pallets', 'numeric'], ['load_from', 'timestamptz'], ['load_to', 'timestamptz'], ['deliver_from', 'timestamptz'],
      ['deliver_to', 'timestamptz'], ['created_at', 'timestamptz!'], ['created_by', 'text!'], ['deleted_at', 'timestamptz'], ['deleted_reason', 'text'], ['deleted_by', 'text']],
    shipment_pieces: [['id', 'int8!'], ['shipment_id', 'int8!'], ['parent_piece_id', 'int8'], ['pallets', 'numeric!'], ['leave_by', 'date'], ['split_at', 'timestamptz'],
      ['split_by', 'text'], ['created_at', 'timestamptz!'], ['created_by', 'text!'], ['deleted_at', 'timestamptz'], ['deleted_reason', 'text'], ['deleted_by', 'text']],
    rt_stops: [['id', 'int8!'], ['rt_id', 'int8!'], ['seq', 'int4'], ['location_id', 'int8!'], ['side', 'text!'], ['planned_from', 'timestamptz'], ['planned_to', 'timestamptz'],
      ['created_at', 'timestamptz!'], ['created_by', 'text!'], ['deleted_at', 'timestamptz'], ['deleted_reason', 'text'], ['deleted_by', 'text']],
    piece_legs: [['id', 'int8!'], ['piece_id', 'int8!'], ['leg_no', 'int4'], ['rt_id', 'int8!'], ['pickup_stop_id', 'int8!'], ['drop_stop_id', 'int8!'],
      ['created_at', 'timestamptz!'], ['created_by', 'text!'], ['deleted_at', 'timestamptz'], ['deleted_reason', 'text'], ['deleted_by', 'text']],
    plan_notices: [['id', 'int8!'], ['to_desk', 'text!'], ['kind', 'text!'], ['message', 'text!'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['rt_id', 'int8'],
      ['created_at', 'timestamptz!'], ['created_by', 'text!'], ['read_at', 'timestamptz'], ['read_by', 'text']],
    // 072b (DRAFT): the vehicle segments B-91..B-93 read (handover P3-6: 073b moves those checks into the catalog)
    rt_vehicle_segments: [['id', 'int8!'], ['rt_id', 'int8!'], ['from_at', 'timestamptz!'], ['to_at', 'timestamptz!'], ['trip_type', 'text!'], ['truck_id', 'int8'],
      ['trailer_id', 'int8'], ['driver_id', 'int8'], ['partner_id', 'int8'], ['partner_rate', 'numeric'], ['place_note', 'text'], ['reason', 'text'], ['reason_note', 'text'],
      ['rt_cancelled', 'bool!'], ['created_at', 'timestamptz!'], ['created_by', 'text!'], ['updated_at', 'timestamptz!'], ['deleted_at', 'timestamptz'], ['deleted_reason', 'text'], ['deleted_by', 'text']],
    v_shipments: [['shipment_id', 'int8'], ['kind', 'text'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['order_stop_id', 'int8'], ['client_id', 'int8'],
      ['reference', 'text'], ['origin_location_id', 'int8'], ['dest_location_id', 'int8'], ['nat_from_location_id', 'int8'], ['nat_to_location_id', 'int8'],
      ['pallets', 'numeric'], ['nat_ready_day', 'date'], ['nat_due_day', 'date'], ['load_from', 'timestamptz'], ['load_to', 'timestamptz'],
      ['deliver_from', 'timestamptz'], ['deliver_to', 'timestamptz'], ['temperature_c', 'numeric'], ['pallet_exchange', 'bool'], ['live', 'bool'],
      ['created_at', 'timestamptz'], ['created_by', 'text'], ['deleted_at', 'timestamptz']],
    v_piece_state: [['piece_id', 'int8'], ['shipment_id', 'int8'], ['kind', 'text'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['order_stop_id', 'int8'],
      ['parent_piece_id', 'int8'], ['pallets', 'numeric'], ['leave_by', 'date'], ['position_location_id', 'int8'], ['last_drop_stop_id', 'int8'], ['at_hub', 'bool'],
      ['waiting', 'bool'], ['end_stop_id', 'int8'], ['national_end_at', 'timestamptz'], ['end_day', 'date'], ['nat_ready_day', 'date'], ['nat_due_day', 'date'],
      ['executed', 'bool'], ['late', 'bool'], ['overdue', 'bool'], ['is_stock', 'bool']],
    v_rt_cycle: [['rt_id', 'int8'], ['code', 'text'], ['status', 'text'], ['trip_type', 'text'], ['truck_id', 'int8'], ['trailer_id', 'int8'], ['driver_id', 'int8'],
      ['partner_id', 'int8'], ['start_at', 'timestamptz'], ['end_at', 'timestamptz'], ['date_start', 'date'], ['date_end', 'date'], ['n_stops', 'int8'],
      ['n_legs', 'int8'], ['ended', 'bool']],
    ct_v_v5_revenue: [['kind', 'text'], ['order_id', 'int8'], ['nat_order_id', 'int8'], ['piece_id', 'int8'], ['leg_id', 'int8'], ['rt_id', 'int8'],
      ['pallets', 'numeric'], ['total', 'numeric'], ['amount', 'numeric']],
    // 074a / 074 (F5 day L): the one row of day L, read by B-95..B-98 (074b)
    plan_config: [['id', 'int2!'], ['cutover_day', 'date!'], ['opened_at', 'timestamptz!'], ['opened_by', 'text!']],
    // 073 (Q6-1, owner 26/10): the partner cost of a v5 cycle per partner of its segments, read by B-83
    ct_v_rt_partner_cost: [['rt_id', 'int8'], ['partner_id', 'int8'], ['planned', 'numeric'], ['invoiced', 'numeric'], ['cost', 'numeric'],
      ['unmatched', 'bool'], ['rate_missing', 'bool']],
    // 121 (executed 5/12): «this side of this trip is a load of the board», with «Τοπικό» - read by B-66 (127)
    plan_board_loads: [['rt_id', 'int8!'], ['side', 'text!'], ['local', 'bool!'], ['created_by', 'text!'], ['created_at', 'timestamptz!']],
  },
  columns: { ct_round_trips: [['model', 'int2'], ['start_at', 'timestamptz'], ['end_at', 'timestamptz'], ['partner_rate', 'numeric']],
             pl_movements: [['piece_leg_id', 'int8']],
             ct_cost_lines: [['partner_id', 'int8']],
             // 071 (executed): the hub per stop, written by 074's bridge and read by B-95 / B-99 (074b)
             order_stops: [['via_hub', 'bool!']] },
};
