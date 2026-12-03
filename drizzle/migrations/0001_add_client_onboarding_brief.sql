ALTER TABLE public.clients
  ADD COLUMN communication_channel text NOT NULL DEFAULT '',
  ADD COLUMN target_90_days text NOT NULL DEFAULT '',
  ADD COLUMN approval_hours text NOT NULL DEFAULT '',
  ADD COLUMN not_approved_action text NOT NULL DEFAULT '',
  ADD COLUMN posting_method text NOT NULL DEFAULT '',
  ADD COLUMN inspired_creators text NOT NULL DEFAULT '',
  ADD COLUMN target_audience text NOT NULL DEFAULT '';