-- Current results history (same as the public history_view). Only ever run by export-private.yml, which encrypts the output.
select public.history_view() as out;
