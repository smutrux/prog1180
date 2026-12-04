-- Re-inspection fields from the bottom of the client's NCR form (issue #90).
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- Form field                          -> column
-- Re-Inspected Acceptable? Yes/No     -> quality_final_acceptance_confirmed (already exists)
-- New NCR Number (if "No")            -> quality_new_ncr_number              (NEW)
-- Inspector's Name                    -> quality_reinspector_name            (NEW)
-- Date (beside Inspector's Name)      -> quality_reinspection_date           (NEW)
-- NCR Closed: Yes                     -> ncr.ncr_closed_at / ncr_status      (already exists)
-- Quality Department                  -> quality_closed_by                   (already exists)
-- Date (beside Quality Department)    -> quality_date_closed                 (already exists)
-- Operations Manager + Date           -> purchasing.operations_manager_id/_date (already exists)
-- Footer (Document Author, Approved By, Revision...) is fixed template text, not per-NCR data.

alter table public.ncr_quality_final_review
	add column if not exists quality_new_ncr_number text,
	add column if not exists quality_reinspector_name text not null default '',
	add column if not exists quality_reinspection_date date;

alter table public.ncr_quality_final_review
	drop constraint if exists quality_new_ncr_number_len,
	drop constraint if exists quality_reinspector_name_len,
	drop constraint if exists quality_new_ncr_only_if_rejected;

alter table public.ncr_quality_final_review
	add constraint quality_new_ncr_number_len
		check (char_length(quality_new_ncr_number) <= 50),
	add constraint quality_reinspector_name_len
		check (char_length(quality_reinspector_name) <= 100),
	-- A new NCR number only goes with "Re-Inspected Acceptable? No".
	add constraint quality_new_ncr_only_if_rejected
		check (
			nullif(btrim(quality_new_ncr_number), '') is null
			or quality_final_acceptance_confirmed is false
		);

-- Check: should list the three new columns.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'ncr_quality_final_review'
  and column_name in ('quality_new_ncr_number', 'quality_reinspector_name', 'quality_reinspection_date');
