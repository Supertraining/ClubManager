import { clubQuery } from '../../../core/dao/clubQuery.js';

export async function readContracts(ownerId, clubId = null) {
  const [row] = await clubQuery(clubId, ownerId, 'SELECT public.billing_read($1::uuid) AS contracts', [clubId]);
  return row.contracts;
}

export async function createDraft(ownerId, requestId, name, amount) {
  const [row] = await clubQuery(null, ownerId, 'SELECT public.billing_create_draft($1::uuid,$2::text,$3::integer) AS contract',
    [requestId, name, amount]);
  return row.contract;
}

export async function changeContract(ownerId, clubId, action, payment = null) {
  const [row] = await clubQuery(clubId, ownerId, 'SELECT public.billing_action($1::uuid,$2::text,$3::uuid) AS contract',
    [clubId, action, payment]);
  return row.contract;
}
