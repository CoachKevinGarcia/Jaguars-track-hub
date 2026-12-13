-- Export the records docs (boys, girls, honors) as one JSON value. Only ever run by export-private.yml, which encrypts the output.
select jsonb_object_agg(id, data) as out from public.app_docs where collection = 'records';
