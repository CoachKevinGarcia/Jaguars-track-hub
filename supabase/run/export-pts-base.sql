-- Results history (same as the public history_view), the current history_view definition, and the dual meet points docs.
-- Only ever run by export-private.yml, which encrypts the output.
select jsonb_build_object(
  'hx', public.history_view(),
  'def', pg_get_functiondef('public.history_view()'::regprocedure),
  'points', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'data', data)) from public.app_docs where collection = 'points'), '[]'::jsonb),
  'h_points_exists', to_regclass('public.h_points') is not null
) as out;
